import pytest
from backend.models import media_url
from backend import sources


@pytest.mark.parametrize('url', [
    'https://www.tiktok.com/@creator/video/1234567890123456789',
    'https://vm.tiktok.com/abc123/',
    'https://www.instagram.com/reel/ABC123/',
    'https://www.facebook.com/reel/123456789/',
    'https://fb.watch/abc123/',
    'https://vimeo.com/123456789',
    'https://x.com/creator/status/123456789',
    'https://soundcloud.com/artist/track',
    'https://www.reddit.com/r/videos/comments/abc123/title/',
    'https://www.dailymotion.com/video/x123456',
])
def test_public_platform_links(url):
    assert media_url(url) == url


@pytest.mark.parametrize('url', [
    'http://127.0.0.1/private', 'http://169.254.169.254/latest/meta-data/',
    'file:///etc/passwd', 'https://tiktok.com.evil.test/video/1',
    'https://instagram.com@localhost/reel/abc', 'https://facebook.com:9000/reel/1',
    'https://example.com/file.mp4', 'https://tiktok.com/',
])
def test_untrusted_links_rejected(url):
    with pytest.raises(ValueError):
        media_url(url)


def test_non_youtube_import_keeps_title_thumbnail_and_progress(monkeypatch, tmp_path):
    import yt_dlp
    options, reports = {}, []
    path = tmp_path / 'source.mp4'
    path.write_bytes(b'fixture')
    class Downloader:
        def __init__(self, opts): options.update(opts)
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def extract_info(self, url, download):
            options['progress_hooks'][0]({'status': 'finished', 'downloaded_bytes': 10, 'total_bytes': 10})
            return {'id': '123', 'title': 'My reel', 'thumbnail': 'https://example.com/thumb.jpg'}
        def prepare_filename(self, info): return str(path)
    monkeypatch.setattr(sources, 'youtube_runtime', lambda: {'deno': None, 'yt-dlp': 'installed', 'yt-dlp-ejs': None})
    monkeypatch.setattr(yt_dlp, 'YoutubeDL', Downloader)
    result = sources.import_media('https://www.instagram.com/reel/ABC/', tmp_path, lambda *args: reports.append(args))
    assert result == (path, 'My reel', 'https://example.com/thumb.jpg')
    assert reports == [(5, 'Connecting to instagram.com'), (65, 'Fetching audio from instagram.com')]
    assert 'generic' not in options['allowed_extractors']
    assert options['noplaylist'] and options['playlist_items'] == '1'


def test_short_link_redirect_cannot_fetch_a_private_host(monkeypatch):
    import urllib.request
    from backend.audio import AudioError
    calls = []
    class Response:
        code = 302
        headers = {'Location': 'http://127.0.0.1/private'}
        def __enter__(self): return self
        def __exit__(self, *args): pass
    class Opener:
        def open(self, request, timeout):
            calls.append(request.full_url)
            return Response()
    monkeypatch.setattr(urllib.request, 'build_opener', lambda *args: Opener())
    with pytest.raises(AudioError, match='outside the supported platforms'):
        sources.resolve_short_link('https://fb.watch/abc123/')
    assert calls == ['https://fb.watch/abc123/']


def test_tiktok_shared_links_have_a_specific_extractor():
    from yt_dlp import YoutubeDL
    with YoutubeDL({'quiet': True, 'allowed_extractors': ['tiktok.*', 'vm.tiktok']}) as downloader:
        assert any(ie.suitable('https://vm.tiktok.com/abc123/') for ie in downloader._ies.values())
