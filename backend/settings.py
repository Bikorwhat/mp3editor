import os
from dotenv import load_dotenv
load_dotenv()
from pathlib import Path

DATA = Path(os.getenv('WAVECUT_DATA', './data')).resolve()
DATA.mkdir(parents=True, exist_ok=True)
MAX_SECONDS = 900
MAX_BYTES = 200 * 1024 * 1024
TTL = 3600
RATE = 44100
CHANNELS = 2
EXTENSIONS = {'.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.mp4', '.mov', '.webm', '.aiff'}
QUALITIES = {
    'mp3-128': ('mp3', ['-c:a', 'libmp3lame', '-b:a', '128k']),
    'mp3-192': ('mp3', ['-c:a', 'libmp3lame', '-b:a', '192k']),
    'mp3-320': ('mp3', ['-c:a', 'libmp3lame', '-b:a', '320k']),
    'm4a-256': ('m4a', ['-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart']),
    'wav': ('wav', ['-c:a', 'pcm_s16le']),
}
REDIS_URL = os.getenv('REDIS_URL', '')
import importlib.util
VOICE_ENABLED = os.getenv('ENABLE_VOICE_MODEL', '0') == '1' and importlib.util.find_spec('demucs') is not None

def ffmpeg():
    import shutil
    value = os.getenv('FFMPEG_BINARY')
    if value:
        return value
    found = shutil.which('ffmpeg')
    if found:
        return found
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()
