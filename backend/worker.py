"""Run separately: python -m backend.worker. No work happens in API request handlers."""
import logging
import time
from . import db
from .settings import DATA, RATE, CHANNELS, MAX_SECONDS, QUALITIES
from .audio import AudioError, decode, read_wav, write_wav, apply_operations, encode
from .sources import import_media, youtube_runtime
from .storage import publish

log = logging.getLogger('wavecut.worker')

def run_job(job_id):
    job = db.get(job_id)
    if not job:
        return
    folder = DATA / job_id
    def update(progress, stage):
        db.update(job_id, status='working', progress=progress, stage=stage)
    try:
        update(1, 'Preparing audio')
        if job['kind'] == 'merge':
            import wave
            import numpy as np
            output = folder / 'original.wav'
            frames = 0
            together = job.get('mode', 'sequence') == 'together'
            timeline = job.get('mode') == 'timeline'
            mixing = together or timeline
            boundaries = []
            mix_path = folder / 'mix.pcm'
            mix = np.memmap(mix_path, dtype=np.float32, mode='w+', shape=(MAX_SECONDS * RATE, CHANNELS)) if mixing else None
            audible = max(1, sum(not track.get('muted', False) for track in job['tracks']))
            try:
                with wave.open(str(output), 'wb') as writer:
                    writer.setnchannels(CHANNELS); writer.setsampwidth(2); writer.setframerate(RATE)
                    for index, track in enumerate(job['tracks']):
                        parent = db.get(track['source'])
                        if not parent or parent['status'] != 'ready' or parent['kind'] not in ('upload', 'youtube', 'link', 'merge'):
                            raise AudioError('A track expired. Import it again before merging.')
                        update(5 + index / len(job['tracks']) * 85, f'Preparing track {index + 1} of {len(job["tracks"])}')
                        data, rate = read_wav(DATA / parent['id'] / 'original.wav')
                        data = apply_operations(data, rate, track['operations'], folder)
                        if rate != RATE or data.shape[1] != CHANNELS:
                            raise AudioError('A track has an incompatible audio format. Import it again.')
                        offset = round(track.get('start', 0) * RATE) if timeline else 0
                        frames = max(frames, offset + len(data)) if mixing else frames + len(data)
                        if frames > MAX_SECONDS * RATE:
                            raise AudioError('The merged song exceeds 15 minutes. Trim your tracks before merging.')
                        if mixing:
                            if not track.get('muted', False):
                                mix[offset:offset + len(data)] += data
                                if len(data):
                                    boundaries.extend(((offset, 1), (offset + len(data), -1)))
                        else:
                            if track.get('muted', False):
                                data = np.zeros_like(data)
                            writer.writeframes(np.rint(np.clip(data, -1, 1) * 32767).astype('<i2').tobytes())
                    if mixing:
                        divisor = audible
                        if timeline:
                            active, divisor = 0, 1
                            for _, change in sorted(boundaries):
                                active += change
                                divisor = max(divisor, active)
                        for start in range(0, frames, 65536):
                            writer.writeframes(np.rint(np.clip(mix[start:min(frames, start + 65536)] / divisor, -1, 1) * 32767).astype('<i2').tobytes())
            finally:
                if mix is not None:
                    mix._mmap.close()
                    del mix
                    mix_path.unlink(missing_ok=True)
            if not frames:
                raise AudioError('The tracks contain no audio after editing.')
            update(95, 'Finalizing your merged song')
            url = publish(job_id, output.name)
            db.update(job_id, status='ready', progress=100, stage='Ready', duration=frames / RATE, url=url)
        elif job['kind'] in ('upload', 'youtube', 'link'):
            title, thumbnail = job.get('title', 'Your audio'), None
            if job['kind'] in ('youtube', 'link'):
                path, title, thumbnail = import_media(job['input_url'], folder, update)
            else:
                path = folder / job['input_name']
            output = folder / 'original.wav'
            update(65, 'Converting to editable audio')
            duration = decode(path, output, lambda p: update(65 + p * .3, 'Converting to editable audio'))
            url = publish(job_id, output.name)
            db.update(job_id, status='ready', progress=100, stage='Ready', duration=duration, title=title, thumbnail=thumbnail, url=url)
        else:
            parent = db.get(job['source'])
            if not parent or parent['status'] != 'ready' or parent['kind'] not in ('upload', 'youtube', 'link', 'merge'):
                raise AudioError('This file expired. Convert it again to continue.')
            data, rate = read_wav(DATA / parent['id'] / 'original.wav')
            data = apply_operations(data, rate, job['operations'], folder, lambda p: update(5 + p * .65, 'Rendering your edits'))
            if job.get('preview_window'):
                start, end = job['preview_window']
                data = data[int(start * rate):int(end * rate)]
                if not len(data):
                    raise AudioError('That preview region is outside the audio. Choose another part.')
            canonical = folder / 'render.wav'
            write_wav(canonical, data, rate)
            duration = len(data) / rate
            extension = QUALITIES[job['quality']][0]
            output = folder / f'wavecut.{extension}'
            update(72, 'Preparing your audio')
            encode(canonical, output, job['quality'], duration, lambda p: update(72 + p * .25, 'Preparing your audio'))
            url = publish(job_id, output.name)
            db.update(job_id, status='ready', progress=100, stage='Ready', title=parent['title'], duration=duration, url=url)
    except Exception as exc:
        if not isinstance(exc, AudioError):
            log.exception('Job failed: %s', job_id)
        db.update(job_id, status='failed', stage='Something needs attention', error=str(exc) if isinstance(exc, AudioError) else 'Conversion failed. Please retry or upload another file.')

def main():
    logging.basicConfig(level=logging.INFO)
    import sys
    log.info('Worker Python: %s; YouTube runtime: %s', sys.executable, youtube_runtime())
    db.init()
    last_cleanup = 0
    while True:
        if time.monotonic() - last_cleanup > 15:
            db.cleanup(); last_cleanup = time.monotonic()
        try:
            job_id = db.take()
            if job_id:
                run_job(job_id)
            else:
                time.sleep(.5)
        except KeyboardInterrupt:
            break
        except Exception:
            log.exception('Worker queue error'); time.sleep(2)

if __name__ == '__main__':
    main()
