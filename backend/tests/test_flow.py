import io
import time
import wave
import numpy as np
import pytest
from fastapi.testclient import TestClient
from backend import db
from backend.main import app
from backend.worker import run_job
from backend.audio import read_wav, apply_operations
from backend.settings import DATA

@pytest.fixture
def client(tmp_path, monkeypatch):
    # Isolated databases and output directories for every test.
    import backend.settings as settings
    import backend.main as main
    import backend.worker as worker
    import backend.storage as storage
    for module in (settings,db,main,worker,storage): monkeypatch.setattr(module,'DATA',tmp_path)
    monkeypatch.setattr(db,'REDIS_URL','')
    monkeypatch.delenv('S3_BUCKET',raising=False)
    with TestClient(app) as client: yield client, tmp_path

def audio_fixture():
    buffer = io.BytesIO()
    with wave.open(buffer,'wb') as writer:
        writer.setnchannels(2); writer.setsampwidth(2); writer.setframerate(44100)
        signal = (.3*np.sin(np.arange(8*44100)*2*np.pi*440/44100)*32767).astype('<i2')
        writer.writeframes(np.repeat(signal[:,None],2,axis=1).tobytes())
    return buffer.getvalue()

def upload(client):
    res = client.post('/upload', files={'file':('test.wav',audio_fixture(),'audio/wav')}, data={'rights':'true'})
    assert res.status_code == 202, res.text
    run_job(res.json()['id'])
    ready = client.get('/jobs/'+res.json()['id']).json()
    assert ready['status'] == 'ready', ready
    return ready


def test_public_reel_import_edit_and_export(client, monkeypatch):
    import backend.worker as worker
    api, folder = client
    def import_fixture(url, destination, update):
        assert url == 'https://www.instagram.com/reel/ABC123/'
        path = destination / 'source.wav'
        path.write_bytes(audio_fixture())
        update(65, 'Fetching audio from instagram.com')
        return path, 'A public reel', None
    monkeypatch.setattr(worker, 'import_media', import_fixture)
    response = api.post('/convert', json={'url': 'https://www.instagram.com/reel/ABC123/', 'rights': True})
    assert response.status_code == 202
    source = response.json()
    assert source['kind'] == 'link'
    run_job(source['id'])
    ready = api.get('/jobs/' + source['id']).json()
    assert ready['status'] == 'ready' and ready['title'] == 'A public reel'
    response = api.post('/render', json={'source': source['id'], 'operations': [{'type': 'volume', 'start': 0, 'end': 2, 'value': -6}], 'quality': 'mp3-192'})
    assert response.status_code == 202
    run_job(response.json()['id'])
    exported = api.get('/jobs/' + response.json()['id']).json()
    assert exported['status'] == 'ready' and exported['title'] == 'A public reel'
    assert api.get(exported['url']).status_code == 200

def test_full_upload_edit_preview_download_and_expiry(client):
    api, folder = client
    source = upload(api)
    ops = [{'type':'volume','start':2,'end':5,'value':-6}, {'type':'fade','start':2,'end':5,'value':.15,'fadeOut':.2}]
    job = api.post('/render', json={'source':source['id'],'operations':ops,'quality':'wav','preview':True}).json()
    run_job(job['id'])
    result = api.get('/jobs/'+job['id']).json()
    assert result['status'] == 'ready', result
    response = api.get(result['url']+'?download=true')
    assert response.status_code == 200 and 'attachment' in response.headers['content-disposition']
    assert response.content[:4] == b'RIFF'
    original, rate = read_wav(folder/source['id']/'original.wav')
    actual, _ = read_wav(folder/job['id']/'wavecut.wav')
    expected = apply_operations(original,rate,ops)
    np.testing.assert_allclose(actual,expected,atol=2/32768)
    np.testing.assert_allclose(actual[:2*rate],original[:2*rate],atol=2/32768)
    np.testing.assert_allclose(actual[5*rate:],original[5*rate:],atol=2/32768)
    assert source['expires_at'] == result['expires_at']
    db.update(job['id'],expires_at=time.time()-1)
    with db.connection() as con: con.execute('UPDATE jobs SET expires=? WHERE id=?',(time.time()-1,job['id']))
    assert api.get(result['url']).status_code == 404
    db.cleanup(); assert not (folder/job['id']).exists()

@pytest.mark.parametrize('quality,magic',[('mp3-128',None),('mp3-192',None),('mp3-320',None),('m4a-256',b'ftyp'),('wav',b'RIFF')])
def test_all_export_formats(client,quality,magic):
    api,_ = client; source=upload(api)
    job=api.post('/render',json={'source':source['id'],'operations':[],'quality':quality}).json()
    run_job(job['id']); result=api.get('/jobs/'+job['id']).json()
    assert result['status']=='ready',result
    content=api.get(result['url']).content
    assert len(content)>100
    if magic: assert magic in content[:12]

def test_noise_reduction_preserves_unselected_audio(client):
    api,folder=client; source=upload(api)
    job=api.post('/render',json={'source':source['id'],'operations':[{'type':'noise','start':2,'end':5,'value':2}],'quality':'wav'}).json()
    run_job(job['id']); result=api.get('/jobs/'+job['id']).json(); assert result['status']=='ready',result
    original,rate=read_wav(folder/source['id']/'original.wav'); edited,_=read_wav(folder/job['id']/'wavecut.wav')
    np.testing.assert_allclose(edited[:2*rate],original[:2*rate],atol=2/32768)
    np.testing.assert_allclose(edited[5*rate:],original[5*rate:],atol=2/32768)

def test_short_effect_preview(client):
    api,_=client;source=upload(api)
    response=api.post('/render',json={'source':source['id'],'operations':[{'type':'noise','start':2,'end':5,'value':1}],'quality':'wav','preview':True,'preview_window':[2,5]})
    assert response.status_code==202,response.text
    job=response.json();run_job(job['id']);ready=api.get('/jobs/'+job['id']).json()
    assert ready['status']=='ready' and ready['duration']==3
    assert api.post('/render',json={'source':source['id'],'preview':True,'preview_window':[0,11]}).status_code==422

def test_errors_are_actionable(client):
    api,_=client
    assert api.post('/convert',json={'url':'http://127.0.0.1','rights':True}).status_code==400
    assert api.post('/convert',json={'url':'https://youtu.be/abcdefghijk','rights':False}).status_code==400
    assert api.post('/upload',files={'file':('test.exe',b'123')},data={'rights':'true'}).status_code==400
    res=api.post('/upload',files={'file':('broken.mp3',b'not audio')},data={'rights':'true'})
    run_job(res.json()['id']); job=api.get('/jobs/'+res.json()['id']).json()
    assert job['status']=='failed' and 'upload' in job['error'].lower()

@pytest.mark.parametrize('extension,codec',[('mp3','libmp3lame'),('m4a','aac'),('webm','libopus'),('mp4','aac')])
def test_compressed_audio_and_video_imports(client,extension,codec):
    from backend.audio import command
    from backend.settings import ffmpeg
    api,folder=client
    input_path=folder/'fixture.wav'; input_path.write_bytes(audio_fixture())
    output_path=folder/f'fixture.{extension}'
    args=[ffmpeg(),'-nostdin','-v','error','-y','-i',str(input_path)]
    if extension=='mp4':
        args += ['-f','lavfi','-i','color=c=black:s=128x72:r=1','-c:v','libx264','-shortest']
    args += ['-c:a',codec,str(output_path)]
    command(args)
    res=api.post('/upload',files={'file':(output_path.name,output_path.read_bytes())},data={'rights':'true'})
    assert res.status_code==202,res.text
    run_job(res.json()['id']);job=api.get('/jobs/'+res.json()['id']).json()
    assert job['status']=='ready',job
    assert 7.9 < job['duration'] < 8.2
