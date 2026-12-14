import time
import os
import logging
import re
import shutil
from importlib import metadata
from pathlib import Path
from .settings import MAX_BYTES, MAX_SECONDS
from .audio import AudioError

log = logging.getLogger('wavecut.youtube')


def resolve_short_link(url):
    """Resolve short links without following redirects to unapproved hosts."""
    from urllib.parse import urlsplit, urljoin
    from urllib.request import build_opener, HTTPRedirectHandler, Request
    from urllib.error import HTTPError, URLError
    from .models import media_url
    if (urlsplit(url).hostname or '').removeprefix('www.') not in ('fb.watch', 'redd.it'):
        return url
    class NoRedirect(HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs): return None
    opener = build_opener(NoRedirect())
    for _ in range(5):
        try:
            response = opener.open(Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=15)
        except HTTPError as exc:
            response = exc
        except (URLError, TimeoutError) as exc:
            raise AudioError('The short link could not be resolved. Paste the full video link or upload a file.') from exc
        with response:
            if response.code not in (301, 302, 303, 307, 308):
                return url
            location = response.headers.get('Location')
        try:
            if not location:
                raise ValueError()
            url = media_url(urljoin(url, location))
        except ValueError as exc:
            raise AudioError('This short link redirects outside the supported platforms. Paste the full video link.') from exc
    raise AudioError('This link redirects too many times. Paste the full video link.')

def safe_diagnostic(message):
    """Keep signed media URLs out of worker logs."""
    return re.sub(r'https?://[^\s]+', '[URL]', re.sub(r'\x1b\[[0-9;]*m', '', str(message)))[:3000]

def youtube_runtime():
    local = Path(__file__).resolve().parent.parent / 'tools' / 'runtime' / 'node_modules' / '@deno' / 'win32-x64' / 'deno.exe'
    deno = os.getenv('DENO_BINARY') or (str(local) if local.is_file() else shutil.which('deno'))
    versions = {}
    for package in ('yt-dlp', 'yt-dlp-ejs'):
        try:
            versions[package] = metadata.version(package)
        except metadata.PackageNotFoundError:
            versions[package] = None
    return {**versions, 'deno': deno}

def download_error(message):
    text = str(message).lower()
    if 'private' in text or 'members-only' in text:
        return 'That video is private or restricted. Upload a file you have permission to use.'
    if 'too long' in text or '15 minutes' in text:
        return 'That video is too long. Choose one under 15 minutes.'
    if 'too large' in text or 'max-filesize' in text:
        return 'That audio is too large. Choose a file under 200 MB.'
    if any(s in text for s in ('certificate verify failed', 'certificate_verify_failed')):
        return 'The server could not verify its secure connection to YouTube. Please contact the operator or upload a file.'
    if any(s in text for s in ('timed out', 'timeout', 'connection reset', 'connection refused', 'name resolution', 'getaddrinfo', 'network is unreachable', 'permission denied', 'winerror 10013')):
        return 'The server could not connect to YouTube. Please retry in a moment or upload a file.'
    if any(s in text for s in ('javascript runtime', 'challenge solving failed', 'signature solving failed', 'yt-dlp-ejs')):
        return 'YouTube import needs a server component update. Please contact the operator or upload a file.'
    if any(s in text for s in ('not a bot', 'bot detection', 'http error 429', 'too many requests')):
        return 'YouTube refused this server’s automated request. Try again later or upload your own file.'
    if 'http error 403' in text or 'forbidden' in text:
        return 'YouTube refused the audio download from this server. Please retry or upload your own file.'
    if any(s in text for s in ('video unavailable', 'video has been removed', 'video is not available', 'does not exist')):
        return 'That video is unavailable to this server. Check the link or upload your own file.'
    if 'requested format is not available' in text:
        return 'YouTube did not return a downloadable audio format. Please retry or upload your own file.'
    return 'The YouTube import failed. Please retry or upload your own file.'

def import_media(url, folder, update):
    url = resolve_short_link(url)
    from urllib.parse import urlsplit
    host = urlsplit(url).hostname or ''
    provider = 'YouTube' if host in ('www.youtube.com', 'youtube.com', 'youtu.be') else host.removeprefix('www.')
    runtime = youtube_runtime()
    if not runtime['yt-dlp'] or (provider == 'YouTube' and (not runtime['deno'] or not runtime['yt-dlp-ejs'])):
        log.error('YouTube runtime incomplete: %s. Start the worker with the project .venv and install backend/requirements.txt.', runtime)
        raise AudioError('YouTube import is not configured on this server. Please contact the operator or upload a file.')
    import yt_dlp
    update(5, f'Connecting to {provider}')
    started = time.monotonic()
    last_report = 0
    def progress(info):
        nonlocal last_report
        downloaded = info.get('downloaded_bytes', 0)
        if downloaded > MAX_BYTES or time.monotonic() - started > 300:
            raise AudioError('The source is too large or taking too long. Upload your own file instead.')
        total = info.get('total_bytes') or info.get('total_bytes_estimate')
        now = time.monotonic()
        if info.get('status') == 'finished' or now - last_report >= .25:
            update(65 if info.get('status') == 'finished' else min(64, 5 + downloaded / total * 59) if total else 5, f'Fetching audio from {provider}')
            last_report = now
    def match(info, *, incomplete=False):
        if info.get('is_live'):
            return 'Live streams are not supported. Upload a recording instead.'
        if info.get('duration', 0) and info['duration'] > MAX_SECONDS:
            return 'That video is too long. Choose one under 15 minutes.'
    class Logger:
        def debug(self, message): pass
        def warning(self, message): log.warning('%s', safe_diagnostic(message))
        def error(self, message): log.error('%s', safe_diagnostic(message))
    options = dict(format='bestaudio/best', outtmpl=str(Path(folder) / 'source.%(ext)s'), noplaylist=True, playlist_items='1',
                   allowed_extractors=['youtube.*', 'tiktok.*', 'vm.tiktok', 'instagram.*', 'facebook.*', 'vimeo.*', 'twitter.*', 'soundcloud.*', 'reddit.*', 'dailymotion.*'],
                   max_filesize=MAX_BYTES, socket_timeout=30, retries=2, extractor_retries=2, fragment_retries=2,
                   progress_hooks=[progress], match_filter=match, logger=Logger(), quiet=True,
                   js_runtimes={'deno': {'path': runtime['deno']}} if runtime['deno'] else {}, remote_components=set(), restrictfilenames=True)
    try:
        with yt_dlp.YoutubeDL(options) as downloader:
            info = downloader.extract_info(url, download=True)
            if info and info.get('_type') in ('playlist', 'multi_video'):
                raise AudioError('Paste a link to one video or audio post, rather than a profile or playlist.')
            if not info:
                raise AudioError('That video is live or too long. Upload a recording under 15 minutes.')
            path = Path(downloader.prepare_filename(info))
            if not path.exists():
                raise AudioError('The source did not provide a downloadable file. Upload your own copy instead.')
            return path, (info.get('title') or 'Your audio')[:200], info.get('thumbnail')
    except yt_dlp.utils.DownloadError as exc:
        log.error('YouTube import failed: %s', safe_diagnostic(exc))
        message = download_error(exc).replace('YouTube', provider)
        if 'not a bot' not in str(exc).lower() and any(term in str(exc).lower() for term in ('login', 'log in', 'cookies', 'sign in', 'login_required')):
            message = 'This post needs a login or is restricted. Use a public post or upload your own file.'
        raise AudioError(message) from exc


def import_youtube(url, folder, update):
    return import_media(url, folder, update)
