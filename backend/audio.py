import subprocess
import sys
import wave
from functools import lru_cache
from pathlib import Path
import numpy as np
from .settings import RATE, CHANNELS, MAX_SECONDS, QUALITIES, VOICE_ENABLED, ffmpeg

class AudioError(Exception):
    pass


@lru_cache(maxsize=64)
def waveform_peaks(path, modified):
    """Small real waveform previews, without downloading/decoding every track in the browser."""
    with wave.open(str(path), 'rb') as reader:
        frames, rate = reader.getnframes(), reader.getframerate()
        step = max(1, (frames + 599) // 600)
        peaks = []
        for _ in range(0, frames, step):
            samples = np.frombuffer(reader.readframes(step), dtype='<i2').astype(np.float32)
            peaks.append(round(float(np.max(np.abs(samples))) / 32768, 4) if samples.size else 0)
    return {'peaks': [peaks], 'duration': frames / rate}

def command(args, timeout=600):
    try:
        result = subprocess.run(args, capture_output=True, timeout=timeout, check=False, shell=False)
    except (FileNotFoundError, subprocess.TimeoutExpired) as exc:
        raise AudioError('The audio processor is unavailable or timed out. Please retry.') from exc
    if result.returncode:
        raise AudioError('We could not read or process that audio. Try another file.')
    return result

def read_wav(path):
    with wave.open(str(path), 'rb') as reader:
        rate = reader.getframerate()
        if reader.getsampwidth() != 2:
            raise AudioError('Unsupported audio format.')
        data = np.frombuffer(reader.readframes(reader.getnframes()), dtype='<i2').reshape(-1, reader.getnchannels()).astype(np.float32) / 32768
    return data, rate

def write_wav(path, data, rate):
    with wave.open(str(path), 'wb') as writer:
        writer.setnchannels(data.shape[1]); writer.setsampwidth(2); writer.setframerate(rate)
        writer.writeframes(np.rint(np.clip(data, -1, 1) * 32767).astype('<i2').tobytes())

def decode(source, output, progress=lambda p: None):
    # Decode one second beyond the limit so an overlong file is rejected, never silently truncated.
    args = [ffmpeg(), '-nostdin', '-v', 'error', '-y', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mp3,wav,mov,matroska,webm,ogg,flac,aac,aiff', '-i', str(source), '-t', str(MAX_SECONDS + 1), '-vn', '-ac', str(CHANNELS), '-ar', str(RATE), '-c:a', 'pcm_s16le', '-progress', 'pipe:1', str(output)]
    run_progress(args, MAX_SECONDS, progress)
    with wave.open(str(output), 'rb') as reader:
        duration = reader.getnframes() / reader.getframerate()
    if duration > MAX_SECONDS:
        raise AudioError('That audio is too long. Choose a clip of 15 minutes or less.')
    if duration <= 0:
        raise AudioError('That file does not contain a playable audio track.')
    return duration

def run_progress(args, duration, progress):
    import tempfile
    import threading
    with tempfile.TemporaryFile() as stderr:
        try:
            proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=stderr, text=True, shell=False)
        except FileNotFoundError as exc:
            raise AudioError('FFmpeg is not installed. Please check the service setup.') from exc
        timer = threading.Timer(600, proc.kill)
        timer.start()
        try:
            for line in proc.stdout:
                if line.startswith('out_time_us='):
                    try:
                        progress(min(99, float(line.partition('=')[2]) / 1e6 / max(.01, duration) * 100))
                    except ValueError:
                        pass
            if proc.wait():
                raise AudioError('Conversion failed. Try uploading another audio or video file.')
        finally:
            timer.cancel()
            proc.stdout.close()

def apply_operations(data, rate, operations, folder=None, progress=lambda p: None):
    data = data.copy()
    for index, op in enumerate(operations):
        start = max(0, min(len(data), int(op['start'] * rate)))
        end = max(start, min(len(data), int(op['end'] * rate)))
        if end <= start:
            raise AudioError('An edit falls outside this audio. Undo it and select a valid region.')
        kind, value = op['type'], op.get('value', 0)
        if kind == 'trim':
            data = data[start:end].copy()
        elif kind == 'cut':
            if end - start == len(data):
                raise AudioError('Cut would remove all audio. Select a smaller region.')
            data = np.concatenate([data[:start], data[end:]])
            n = min(int(rate * .005), start, len(data) - start)
            if n:
                data[start-n:start] *= (1 - np.arange(n, dtype=np.float32) / n)[:, None]
                data[start:start+n] *= (np.arange(n, dtype=np.float32) / n)[:, None]
        elif kind == 'volume':
            data[start:end] = np.clip(data[start:end] * 10 ** (value / 20), -1, 1)
        elif kind == 'fade':
            n = end - start
            gain = np.ones(n, dtype=np.float32)
            fade_in, fade_out = min(n, int(value * rate)), min(n, int(op.get('fadeOut', 0) * rate))
            if fade_in:
                gain *= np.minimum(1, np.arange(n, dtype=np.float32) / fade_in)
            if fade_out:
                gain *= np.minimum(1, np.arange(n - 1, -1, -1, dtype=np.float32) / fade_out)
            data[start:end] = np.clip(data[start:end] * gain[:, None], -1, 1)
        elif kind in ('noise', 'voice'):
            if not value:
                continue
            if not folder:
                raise AudioError('This effect requires a server render.')
            source, output = Path(folder) / 'effect-in.wav', Path(folder) / 'effect-out.wav'
            write_wav(source, data[start:end], rate)
            if kind == 'noise':
                strength = {1: 6, 2: 12, 3: 20}[int(value)]
                command([ffmpeg(), '-nostdin', '-v', 'error', '-y', '-i', str(source), '-af', f'afftdn=nr={strength}:nf=-35:tn=1', '-c:a', 'pcm_s16le', str(output)])
                processed, _ = read_wav(output)
            else:
                if not VOICE_ENABLED:
                    raise AudioError('Voice level needs the optional voice model. Other editing tools are ready to use.')
                command([sys.executable, '-m', 'demucs', '--two-stems', 'vocals', '-n', 'htdemucs', '-o', str(Path(folder) / 'stems'), str(source)], timeout=1200)
                vocals, _ = read_wav(Path(folder) / 'stems' / 'htdemucs' / 'effect-in' / 'vocals.wav')
                music, _ = read_wav(Path(folder) / 'stems' / 'htdemucs' / 'effect-in' / 'no_vocals.wav')
                processed = np.clip(music + vocals * 10 ** (value / 20), -1, 1)
            n = min(end - start, len(processed))
            data[start:start+n] = processed[:n]
            # Effect files and model stems are job-local and expire with the job.
        progress((index + 1) / max(1, len(operations)) * 100)
    return data

def encode(source, output, quality, duration, progress):
    command_args = [ffmpeg(), '-nostdin', '-v', 'error', '-y', '-i', str(source), '-vn', *QUALITIES[quality][1], '-progress', 'pipe:1', str(output)]
    run_progress(command_args, duration, progress)
