FROM denoland/deno:bin-2.9.9 AS deno
FROM python:3.11-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libsndfile1 && rm -rf /var/lib/apt/lists/*
COPY --from=deno /deno /usr/local/bin/deno
WORKDIR /app
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend ./backend
RUN useradd --create-home wavecut && mkdir /app/data && chown wavecut:wavecut /app/data
USER wavecut
ENV WAVECUT_DATA=/app/data PYTHONUNBUFFERED=1
EXPOSE 8000
CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000"]

FROM base AS voice
USER root
COPY backend/requirements-voice.txt ./backend/requirements-voice.txt
RUN pip install --no-cache-dir -r backend/requirements-voice.txt
USER wavecut
ENV ENABLE_VOICE_MODEL=1
# Cache the model during image build so requests never download model weights.
RUN python -c "from demucs.pretrained import get_model; get_model('htdemucs')"
