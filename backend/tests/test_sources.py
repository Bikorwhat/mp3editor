import logging
import pytest
from backend import sources
from backend.audio import AudioError

@pytest.mark.parametrize('detail,expected', [
    ('Read timed out', 'could not connect'),
    ('HTTP Error 403: Forbidden', 'refused the audio download'),
    ('Sign in to confirm you’re not a bot', 'automated request'),
    ('Private video', 'private or restricted'),
    ('No supported JavaScript runtime', 'component update'),
    ('certificate_verify_failed', 'secure connection'),
    ('Requested format is not available', 'downloadable audio format'),
    ('Unexpected extractor error', 'import failed'),
])
def test_failures_are_not_all_reported_as_source_blocks(detail, expected):
    assert expected in sources.download_error(detail)

def test_logs_redact_signed_urls():
    output=sources.safe_diagnostic('HTTP 403 from https://media.example/audio?signature=secret&token=private end')
    assert 'secret' not in output and 'private' not in output and '[URL]' in output

def test_missing_solver_is_an_actionable_setup_error(monkeypatch,tmp_path,caplog):
    monkeypatch.setattr(sources,'youtube_runtime',lambda: {'deno':'deno','yt-dlp':'old','yt-dlp-ejs':None})
    with caplog.at_level(logging.ERROR), pytest.raises(AudioError,match='not configured'):
        sources.import_youtube('https://www.youtube.com/watch?v=abcdefghijk',tmp_path,lambda *_:None)
    assert 'project .venv' in caplog.text

def test_downloader_failure_is_logged_and_classified(monkeypatch,tmp_path,caplog):
    import yt_dlp
    options={}
    class Downloader:
        def __init__(self,opts): options.update(opts)
        def __enter__(self): return self
        def __exit__(self,*args): pass
        def extract_info(self,*args,**kwargs): raise yt_dlp.utils.DownloadError('Read timed out')
    monkeypatch.setattr(sources,'youtube_runtime',lambda: {'deno':'deno','yt-dlp':'current','yt-dlp-ejs':'current'})
    monkeypatch.setattr(yt_dlp,'YoutubeDL',Downloader)
    with caplog.at_level(logging.ERROR), pytest.raises(AudioError,match='could not connect'):
        sources.import_youtube('https://www.youtube.com/watch?v=abcdefghijk',tmp_path,lambda *_:None)
    assert 'Read timed out' in caplog.text
    assert options['extractor_retries']==2 and options['js_runtimes']['deno']['path']=='deno'
