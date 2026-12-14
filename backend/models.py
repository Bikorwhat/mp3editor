import re
from urllib.parse import urlsplit, parse_qs
from typing import Literal
from pydantic import BaseModel, Field, model_validator, field_validator

def youtube_url(value):
    try:
        url = urlsplit(value)
        if url.scheme not in ('https', 'http') or url.username or url.password or url.port not in (None, 80, 443):
            raise ValueError()
        host = (url.hostname or '').lower()
        if host == 'youtu.be':
            video = url.path.strip('/')
        elif host in ('youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'):
            if url.path == '/watch':
                video = parse_qs(url.query).get('v', [''])[0]
            elif re.fullmatch(r'/(shorts|embed|live)/[^/]+/?', url.path):
                video = url.path.strip('/').split('/')[1]
            else:
                raise ValueError()
        else:
            raise ValueError()
        if not re.fullmatch(r'[A-Za-z0-9_-]{11}', video):
            raise ValueError()
        return f'https://www.youtube.com/watch?v={video}'
    except (ValueError, TypeError):
        raise ValueError('That link is not a valid YouTube video. Paste a video link or upload a file.')

class ConvertInput(BaseModel):
    url: str = Field(max_length=2048)
    rights: bool


def media_url(value):
    """Accept known media platforms, never arbitrary server or file URLs."""
    try:
        url = urlsplit(value.strip())
        if url.scheme not in ('http', 'https') or url.username or url.password or url.port not in (None, 80, 443):
            raise ValueError()
        host = (url.hostname or '').lower()
        if host in ('youtu.be', 'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'):
            return youtube_url(value)
        domains = ('tiktok.com', 'instagram.com', 'facebook.com', 'fb.watch', 'vimeo.com', 'twitter.com', 'x.com', 'soundcloud.com', 'reddit.com', 'redd.it', 'dailymotion.com', 'dai.ly')
        if not any(host == domain or host.endswith('.' + domain) for domain in domains) or url.path in ('', '/'):
            raise ValueError()
        return url._replace(scheme='https', netloc=host, fragment='').geturl()
    except (ValueError, TypeError, AttributeError):
        raise ValueError('Paste a public video or audio link from YouTube, TikTok, Instagram, Facebook, Vimeo, X, SoundCloud, Reddit or Dailymotion.')

class Operation(BaseModel):
    type: Literal['trim', 'cut', 'volume', 'fade', 'noise', 'voice']
    start: float = Field(ge=0, le=900, allow_inf_nan=False)
    end: float = Field(gt=0, le=900, allow_inf_nan=False)
    value: float = Field(default=0, ge=-30, le=30, allow_inf_nan=False)
    fadeOut: float = Field(default=0, ge=0, le=900, allow_inf_nan=False)

    @model_validator(mode='after')
    def validate_range(self):
        if self.end <= self.start:
            raise ValueError('Choose an end time after the start time.')
        if self.type in ('volume', 'voice') and self.value > 12:
            raise ValueError('Volume must be between -30 dB and +12 dB.')
        if self.type == 'noise' and self.value not in (0, 1, 2, 3):
            raise ValueError('Choose Off, Light, Medium or Strong noise reduction.')
        if self.type == 'fade' and self.value < 0:
            raise ValueError('Fade duration must be positive.')
        return self

class RenderInput(BaseModel):
    source: str = Field(pattern=r'^[A-Za-z0-9_-]{43}$')
    operations: list[Operation] = Field(default_factory=list, max_length=100)
    quality: Literal['mp3-128', 'mp3-192', 'mp3-320', 'm4a-256', 'wav'] = 'mp3-192'
    preview: bool = False
    preview_window: tuple[float, float] | None = None

    @model_validator(mode='after')
    def validate_window(self):
        if self.preview_window is not None:
            start, end = self.preview_window
            if not self.preview or not (0 <= start < end <= 900) or end - start > 10:
                raise ValueError('Preview a region of up to 10 seconds.')
        return self


class MergeTrack(BaseModel):
    start: float = Field(default=0, ge=0, le=900, allow_inf_nan=False)
    muted: bool = False
    source: str = Field(pattern=r'^[A-Za-z0-9_-]{43}$')
    operations: list[Operation] = Field(default_factory=list, max_length=100)


class MergeInput(BaseModel):
    mode: Literal['sequence', 'together', 'timeline'] = 'sequence'
    tracks: list[MergeTrack] = Field(min_length=2, max_length=10)
    title: str = Field(default='My merged song', min_length=1, max_length=120)


class FeedbackInput(BaseModel):
    category: Literal['suggestion', 'bug', 'help']
    tool: Literal['general', 'converter', 'merger', 'studio'] = 'general'
    subject: str = Field(min_length=3, max_length=120)
    message: str = Field(min_length=20, max_length=5000)
    email: str = Field(default='', max_length=254)
    website: str = Field(default='', max_length=200)

    @field_validator('subject', 'message', 'email', mode='before')
    @classmethod
    def trim_text(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator('email')
    @classmethod
    def valid_email(cls, value):
        if value and not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', value):
            raise ValueError('Enter a valid reply email.')
        return value
