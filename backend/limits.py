"""Limit multipart request bodies before FastAPI spools them to disk."""
from starlette.responses import JSONResponse
from .settings import MAX_BYTES

class UploadLimit:
    def __init__(self, app): self.app = app
    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or scope['method'] != 'POST':
            return await self.app(scope, receive, send)
        limit = MAX_BYTES + 1024 * 1024 if scope['path'] == '/upload' else 128 * 1024
        headers = dict(scope['headers'])
        try: size = int(headers.get(b'content-length', b'0'))
        except ValueError: size = limit + 1
        if size > limit:
            return await JSONResponse({'detail':'That request is too large. Upload a file under 200 MB.'},status_code=413)(scope,receive,send)
        received = 0
        class TooLarge(Exception): pass
        async def limited_receive():
            nonlocal received
            message = await receive()
            received += len(message.get('body', b''))
            if received > limit: raise TooLarge()
            return message
        try:
            await self.app(scope,limited_receive,send)
        except TooLarge:
            await JSONResponse({'detail':'That request is too large. Upload a file under 200 MB.'},status_code=413)(scope,receive,send)
