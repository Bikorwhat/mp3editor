import io
import wave
import numpy as np
import pytest
from backend import db
from backend.audio import read_wav
from backend.worker import run_job
from backend.tests.test_flow import client


def source(api, amplitude):
    buffer = io.BytesIO()
    samples = np.full((44100, 2), int(amplitude * 32767), dtype='<i2')
    with wave.open(buffer, 'wb') as output:
        output.setnchannels(2); output.setsampwidth(2); output.setframerate(44100)
        output.writeframes(samples.tobytes())
    job = api.post('/upload', files={'file': ('track.wav', buffer.getvalue(), 'audio/wav')}, data={'rights': 'true'}).json()
    run_job(job['id'])
    return api.get('/jobs/' + job['id']).json()


def test_merge_applies_per_track_edits_order_expiry_and_allows_export(client):
    api, folder = client
    first, second = source(api, .2), source(api, .6)
    tracks = [
        {'source': second['id'], 'operations': [{'type': 'trim', 'start': .25, 'end': .75}, {'type': 'volume', 'start': 0, 'end': .5, 'value': -6}]},
        {'source': first['id'], 'operations': []},
    ]
    response = api.post('/merge', json={'title': 'My joined song', 'tracks': tracks})
    assert response.status_code == 202, response.text
    job = response.json()
    assert job['expires_at'] == min(first['expires_at'], second['expires_at'])
    run_job(job['id'])
    ready = api.get('/jobs/' + job['id']).json()
    assert ready['status'] == 'ready' and ready['title'] == 'My joined song'
    assert ready['duration'] == pytest.approx(1.5)
    audio, rate = read_wav(folder / job['id'] / 'original.wav')
    assert len(audio) == int(1.5 * rate)
    assert np.mean(audio[:rate // 2]) == pytest.approx(.6 * 10 ** (-6 / 20), abs=.0001)
    assert np.mean(audio[rate // 2:]) == pytest.approx(.2, abs=.0001)
    peaks = api.get('/waveforms/' + job['id'])
    assert peaks.status_code == 200
    assert peaks.json()['duration'] == 1.5 and 1 <= len(peaks.json()['peaks'][0]) <= 600
    assert max(peaks.json()['peaks'][0]) <= 1
    exported = api.post('/render', json={'source': job['id'], 'quality': 'mp3-192'}).json()
    run_job(exported['id'])
    result = api.get('/jobs/' + exported['id']).json()
    assert result['status'] == 'ready'
    assert api.get(result['url']).status_code == 200


def test_merge_rejects_missing_track_and_invalid_track_count(client):
    api, _ = client
    track = source(api, .2)
    assert api.post('/merge', json={'tracks': [{'source': track['id']}]}).status_code == 422
    assert api.post('/merge', json={'tracks': [{'source': track['id']}, {'source': 'x' * 43}]}).status_code == 404
    db.update(track['id'], status='failed')
    assert api.get('/waveforms/' + track['id']).status_code == 404


def test_merge_accepts_link_tracks_and_rejects_overlong_result(client, monkeypatch):
    import backend.worker as worker
    api, _ = client
    first, second = source(api, .2), source(api, .4)
    db.update(second['id'], kind='link')
    monkeypatch.setattr(worker, 'MAX_SECONDS', 1)
    job = api.post('/merge', json={'tracks': [{'source': first['id']}, {'source': second['id']}]}).json()
    run_job(job['id'])
    result = api.get('/jobs/' + job['id']).json()
    assert result['status'] == 'failed' and 'exceeds' in result['error']


def test_together_mix_uses_longest_duration_balanced_gain_and_mute(client):
    api, folder = client
    first, second = source(api, .2), source(api, .6)
    tracks = [
        {'source': first['id'], 'operations': [{'type': 'trim', 'start': 0, 'end': .5}]},
        {'source': second['id'], 'operations': []},
    ]
    for muted, expected_start, expected_end in [(False, .4, .3), (True, .6, .6)]:
        tracks[0]['muted'] = muted
        job = api.post('/merge', json={'mode': 'together', 'tracks': tracks}).json()
        run_job(job['id'])
        ready = api.get('/jobs/' + job['id']).json()
        assert ready['status'] == 'ready' and ready['duration'] == 1
        audio, rate = read_wav(folder / job['id'] / 'original.wav')
        assert np.mean(audio[:rate // 2]) == pytest.approx(expected_start, abs=.0001)
        assert np.mean(audio[rate // 2:]) == pytest.approx(expected_end, abs=.0001)
        assert not (folder / job['id'] / 'mix.pcm').exists()


def test_muted_sequence_keeps_its_timing_as_silence(client):
    api, folder = client
    first, second = source(api, .2), source(api, .6)
    job = api.post('/merge', json={'tracks': [{'source': first['id'], 'muted': True}, {'source': second['id']}]}).json()
    run_job(job['id'])
    audio, rate = read_wav(folder / job['id'] / 'original.wav')
    assert len(audio) == 2 * rate
    assert np.max(np.abs(audio[:rate])) == 0
    assert np.mean(audio[rate:]) == pytest.approx(.6, abs=.0001)
