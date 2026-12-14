import asyncio
import hashlib
import os
import time
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Request
from fastapi.responses import FileResponse, RedirectResponse, JSONResponse
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from . import db
from .settings import DATA, MAX_BYTES, MAX_SECONDS, EXTENSIONS, VOICE_ENABLED
from .models import ConvertInput, RenderInput, MergeInput, FeedbackInput, media_url
from .storage import remote_file
from .limits import UploadLimit

async def janitor():
    while True:
        try:
            await asyncio.to_thread(db.cleanup)
        except Exception:
            import logging
            logging.exception('File cleanup failed; will retry')
        await asyncio.sleep(15)

@asynccontextmanager
async def lifespan(app):
    db.init()
    task = asyncio.create_task(janitor())
    yield
    task.cancel()

app = FastAPI(title='Wavecut audio API', lifespan=lifespan)
app.add_middleware(UploadLimit)
app.add_middleware(CORSMiddleware, allow_origins=os.getenv('ALLOWED_ORIGINS', 'http://localhost:3000,http://127.0.0.1:3000').split(','), allow_methods=['GET', 'POST'], allow_headers=['Content-Type'], expose_headers=['Content-Disposition'])

@app.exception_handler(RequestValidationError)
async def invalid_input(request, exc):
    if request.url.path == '/feedback':
        return JSONResponse(status_code=422, content={'detail': 'Add a subject, a message of at least 20 characters, and a valid reply email if provided.'})
    return JSONResponse(status_code=422, content={'detail': 'Please check your link, selection times, and audio settings, then retry.'})

def public(job):
    keys = ('id', 'status', 'progress', 'stage', 'error', 'title', 'duration', 'url', 'thumbnail', 'expires_at', 'kind')
    return {key: job[key] for key in keys if key in job}

def limited(request, bucket='import', maximum=12):
    # Do not trust client supplied forwarding headers. Configure a trusted proxy at deployment.
    host = request.client.host if request.client else 'unknown'
    key = bucket + ':' + hashlib.sha256(host.encode()).hexdigest()
    if not db.rate_limit(key, maximum=maximum):
        raise HTTPException(429, 'A few too many requests. Wait a minute, then retry.')

def enqueue(job):
    try:
        db.enqueue(job['id'])
    except Exception:
        db.update(job['id'], status='failed', error='The audio worker is unavailable. Please retry shortly.')
        raise HTTPException(503, 'The audio worker is unavailable. Please retry shortly.')
    return public(job)

@app.get('/health')
def health():
    return {'ok': True, 'max_seconds': MAX_SECONDS, 'max_bytes': MAX_BYTES, 'voice_model': VOICE_ENABLED, 'contact_email': os.getenv('CONTACT_EMAIL', '')}


@app.post('/feedback', status_code=201)
def feedback(payload: FeedbackInput, request: Request):
    limited(request, 'feedback', 5)
    if payload.website:
        raise HTTPException(400, 'The message could not be submitted. Please try again.')
    reference = secrets.token_hex(6).upper()
    with db.connection() as con:
        con.execute('INSERT INTO feedback VALUES (?,?,?,?,?,?,?)', (reference, time.time(), payload.category, payload.tool, payload.subject, payload.message, payload.email))
    return {'reference': reference, 'status': 'saved'}

@app.post('/upload', status_code=202)
async def upload(request: Request, file: UploadFile = File(...), rights: bool = Form(...)):
    limited(request)
    if not rights:
        raise HTTPException(400, 'Please confirm that you have the right to use this audio.')
    ext = Path(file.filename or '').suffix.lower()
    if ext not in EXTENSIONS:
        raise HTTPException(400, 'Choose an audio or video file, such as MP3, WAV, M4A or MP4.')
    job = db.create('upload', title=Path(file.filename or 'Your audio').stem[:200], input_name=f'input{ext}')
    path = DATA / job['id'] / job['input_name']
    size = 0
    try:
        with path.open('wb') as output:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_BYTES:
                    raise HTTPException(413, 'That file is too large. Choose one under 200 MB.')
                output.write(chunk)
        if size == 0:
            raise HTTPException(400, 'That file is empty. Choose another audio or video file.')
    except Exception:
        path.unlink(missing_ok=True)
        db.update(job['id'], status='failed', error='Upload was not completed.')
        raise
    finally:
        await file.close()
    return enqueue(job)

@app.post('/convert', status_code=202)
def convert(payload: ConvertInput, request: Request):
    limited(request)
    if not payload.rights:
        raise HTTPException(400, 'Please confirm that you have the right to use this audio.')
    try:
        url = media_url(payload.url)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return enqueue(db.create('link', input_url=url))

@app.get('/jobs/{job_id}')
def get_job(job_id: str):
    job = db.get(job_id)
    if not job:
        raise HTTPException(404, 'This file expired or could not be found. Convert it again to continue.')
    return public(job)

@app.post('/render', status_code=202)
def render(payload: RenderInput, request: Request):
    limited(request, 'render', 30)
    parent = db.get(payload.source)
    if not parent or parent['status'] != 'ready' or parent['kind'] not in ('upload', 'youtube', 'link', 'merge'):
        raise HTTPException(404, 'This file expired. Convert it again to continue.')
    if any(op.type == 'voice' and op.value for op in payload.operations) and not VOICE_ENABLED:
        raise HTTPException(503, 'Voice level needs the optional voice model. Other tools are ready to use.')
    job = db.create('preview' if payload.preview else 'export', source=payload.source, operations=[op.model_dump() for op in payload.operations], quality='wav' if payload.preview else payload.quality, preview_window=payload.preview_window)
    # Derived files never extend the lifetime of the imported source.
    db.update(job['id'], expires_at=parent['expires_at'])
    with db.connection() as con:
        con.execute('UPDATE jobs SET expires=? WHERE id=?', (parent['expires_at'], job['id']))
    job['expires_at'] = parent['expires_at']
    return enqueue(job)

@app.post('/merge', status_code=202)
def merge(payload: MergeInput, request: Request):
    limited(request, 'merge', 6)
    parents = [db.get(track.source) for track in payload.tracks]
    if any(not parent or parent['status'] != 'ready' or parent['kind'] not in ('upload', 'youtube', 'link', 'merge') for parent in parents):
        raise HTTPException(404, 'A track expired or is not ready. Import it again before merging.')
    if not VOICE_ENABLED and any(op.type == 'voice' and op.value for track in payload.tracks for op in track.operations):
        raise HTTPException(503, 'Voice level needs the optional voice model.')
    job = db.create('merge', mode=payload.mode, title=payload.title.strip() or 'My merged song', tracks=[track.model_dump() for track in payload.tracks])
    expiry = min(parent['expires_at'] for parent in parents)
    db.update(job['id'], expires_at=expiry)
    with db.connection() as con:
        con.execute('UPDATE jobs SET expires=? WHERE id=?', (expiry, job['id']))
    job['expires_at'] = expiry
    return enqueue(job)


@app.get('/waveforms/{job_id}')
def waveform(job_id: str):
    from .audio import waveform_peaks
    job = db.get(job_id)
    if not job or job['status'] != 'ready':
        raise HTTPException(404, 'This track expired or is not ready.')
    path = DATA / job['id'] / ('original.wav' if job['kind'] in ('upload', 'youtube', 'link', 'merge') else 'render.wav')
    if not path.is_file():
        raise HTTPException(404, 'The track waveform is unavailable.')
    return waveform_peaks(str(path), path.stat().st_mtime_ns)

@app.get('/files/{job_id}/{name}')
def file(job_id: str, name: str, download: bool = False):
    job = db.get(job_id)
    if not job or job['status'] != 'ready' or job.get('url') != f'/files/{job_id}/{name}':
        raise HTTPException(404, 'This file expired or could not be found. Convert it again to continue.')
    remote = remote_file(job_id, name, job['expires_at'] - time.time())
    headers = {'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer'}
    if remote:
        return RedirectResponse(remote, headers=headers)
    path = DATA / job_id / name
    if not path.is_file():
        raise HTTPException(404, 'This file is unavailable. Please convert it again.')
    return FileResponse(path, filename=f'wavecut{path.suffix}' if download else None, content_disposition_type='attachment' if download else 'inline', headers=headers)
