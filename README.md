# Wavecut

A Next.js 16 / TypeScript audio converter and region editor. The UI uses Sora, Inter, the specified navy/aqua/coral palette, a responsive home screen and a lazily loaded wavesurfer.js Studio. No account required.

## Run on Windows

Dependencies have been installed in this workspace. Start all three processes with:

```powershell
Copy-Item .env.example .env # first run only; edit values as needed
.\start.ps1
```

Open http://localhost:3000. Closing the command stops the API and worker that it started. Alternatively, use three terminals from the repository root:

```powershell
npm run dev
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
.\.venv\Scripts\python.exe -m backend.worker
```

Fresh installation: Node 22+, Python 3.11–3.13, `npm ci`, `python -m venv .venv`, then `.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt`. FFmpeg is found on PATH or supplied by imageio-ffmpeg; `FFMPEG_BINARY` can override it. This workspace includes Deno 2.9.9 under `tools/runtime`; fresh Windows installs can run `npm install --prefix tools/runtime @deno/win32-x64@2.9.9 --ignore-scripts`, or install Deno on PATH for YouTube imports. The Docker image includes FFmpeg and Deno.

## Working features

- Rights confirmation, validated public links from YouTube, TikTok, Instagram, Facebook, Vimeo, X, SoundCloud, Reddit and Dailymotion and audio/video upload (200 MB / 15 minutes).
- Separate persistent background worker, real job stages and FFmpeg progress, clear errors with retry/upload alternatives.
- Canonical 44.1 kHz stereo WAV source, player, result card, all five export qualities with estimated sizes, and a download success state without navigation.
- A Studio that fits the viewport, with Save and Apply always visible. Drag the coral start/end markers immediately, or drag across the waveform to select a new part; no separate marking button. A separate white playhead can be dragged to seek before or during playback, including while zoomed. Markers support Tab and arrow keys. Each region has a cancel button and supports double-click/double-tap removal without cutting audio. Click selects one region; Shift-click toggles a group, and the Multi toggle provides the same interaction on touch screens. Selected regions have a light red tint. Exact time inputs, multiple regions, trim, cut with a 5 ms join envelope, volume with sample limiting, fades, server noise reduction, loop, zoom/pinch, a time ruler and keyboard shortcuts are included.
- Immutable edit operations, undo/redo/reset, original/edited comparison, save/preview and edit-again with edits preserved.
- One-hour capability file links and cleanup, rate limits, no shell interpolation, server-rendered supporting pages, metadata, sitemap, robots and structured data. Fonts are served locally.

Volume/fade/noise/voice apply only to the selected red regions; dim regions stay unchanged. With no regions they apply to the whole track. If regions exist but none are selected, Apply is disabled. Trim keeps one marked region; cut can remove several disjoint regions. Operations use the current timeline after preceding edits. Overlapping regions are rejected so effects are not applied twice accidentally. Small edits preview locally with the Web Audio API. Noise and voice tools offer an 8-second server preview before applying. Applied effects render the current operation list on the server; only affected regions are processed, while the complete track remains available for auditioning. At the 15-minute maximum, decoding and previewing require substantial browser memory; use a shorter clip on memory-constrained phones.

## Voice separation

Voice level is implemented with the optional **Demucs htdemucs** two-stem model, not a volume/EQ substitute. It is disabled by default because PyTorch and model weights are large. For a model-enabled Docker worker:

```powershell
$env:WORKER_TARGET='voice'
$env:ENABLE_VOICE_MODEL='1'
docker compose up --build
```

The voice image uses Python 3.11 with matching torch/torchaudio versions and caches the model at image build time. CPU inference can take minutes; a GPU worker is preferable for public use. Base conversion, editing, noise reduction and all downloads run without the model. The model-enabled image has not been built or inference-tested in this workspace.

## Docker and deployment

`docker compose up --build` runs the website, FastAPI, a separate worker and Redis. Audio and SQLite job metadata share a named volume; Redis persists its queue. Use one worker and shared local storage for this baseline. Set S3-compatible credentials and `S3_BUCKET` to additionally store outputs privately; configure a bucket lifecycle policy as a deletion backstop and allow your frontend origin in the bucket CORS policy for signed downloads. Both API and worker run expiry cleanup every 15 seconds while available. Downloads are denied at the exact expiry; physical deletion may occur up to 15 seconds later, or after recovery from downtime. In-progress jobs are not automatically retried after a worker crash; retry from the UI. Deployment to multiple hosts needs a shared metadata store and job leases before scaling horizontally.

For the requested Vercel + container deployment: deploy the frontend to Vercel and the API/worker/Redis to a container host. Set `NEXT_PUBLIC_API_URL=https://your-api.example.com` in the frontend build, `ALLOWED_ORIGINS=https://your-site.example.com` on the API, and `NEXT_PUBLIC_SITE_URL` to the canonical website URL. Upload directly to the API, avoiding Vercel function body-size limits. `API_ORIGIN` controls the same-origin development/Docker rewrite. No external hosting accounts were configured or deployed by this build. The Sites Worker runtime cannot execute this app's Python, FFmpeg and Deno services, so this is a local full-stack project rather than a partial hosted substitute.

Before opening it publicly, set `CONTACT_EMAIL` for the contact/copyright pages, review the supplied policy text for your operator and jurisdiction, and configure TLS, trusted proxy IP forwarding, resource limits, request body limits, queue supervision and storage lifecycle policies. Never enable proxy/cookie workarounds for blocked YouTube sources. No external conversion endpoint or paid service is required. YouTube imports depend on source availability and are not guaranteed.

## Verification results

The production build and TypeScript check passed. All 33 Python/FFmpeg tests, four editor tests, and three Chrome tests passed, including full flows at 1280 px and 390 px plus the 320 px home layout. The npm dependency audit reported zero vulnerabilities. Screenshots are in `test-results/`. A real YouTube import and FFmpeg conversion of a roughly 153-second video were verified during troubleshooting. This does not guarantee availability of every video or source connection. Voice-model inference remains unverified.

## Checks

```powershell
npm run typecheck
npm test
npm run build
.\.venv\Scripts\python.exe -m pytest backend/tests -q
# With website, API, worker running and Chrome installed:
npm run test:e2e
```

Backend tests synthesize audio and run real FFmpeg conversions, all five exports, region-only processing, rendered-preview matching, expiry and error paths. Browser tests upload a WAV, select 2–5 seconds, apply volume, save, download, and reopen preserved edits, plus a 320 px layout check. No real YouTube content is needed for the tests. Source network blocking, live Demucs inference, S3, Redis/Docker deployment and production mobile performance targets require environment-specific validation.

Configuration: `src/config.ts` contains browser limits and quality labels; `backend/settings.py` contains the corresponding enforced service limits and encoder settings. `backend/models.py` validates all operations. Features live under `src/features/{import,convert,studio,export}`; new source adapters belong in `backend/sources.py` and new render operations in `backend/audio.py` with matching browser previews when applicable.


## Troubleshooting YouTube imports

Restart the worker after changing Python code; it does not auto-reload:

```powershell
.\.venv\Scripts\python.exe -m backend.worker
```

Use the project virtual environment. The worker startup log lists its Python executable, yt-dlp, yt-dlp-ejs, and Deno configuration. Missing runtime components are reported as server setup errors. Downloader warnings and errors are retained in the worker terminal with signed URLs redacted. Connection timeouts, source restrictions, refused downloads, unavailable formats and runtime failures have separate messages; a generic failure no longer claims YouTube blocked the request. Transient requests use two retries and a 30-second socket timeout. Source blocking is still respected; no cookies or proxy workarounds are used.

Public link imports use platform-specific yt-dlp extractors. Private/login-required posts and unsupported URLs return an actionable error; platform availability can change. Link and upload fields reset after successful conversion, on a new conversion, and on page refresh. Undo/Redo show the action name, including grouped region edits.


## MP3 Merger

Open Tools > MP3 Merger (`/mp3-merger`). Add up to 10 public links and/or local audio/video files, then open Edit tracks. Each visited track keeps its own mounted waveform, markers, playhead, effects and undo/redo store. Selecting another row does not destroy or reload a visited track. A track is decoded when first opened; only the selected track exposes the shared editing controls. The narrow track strip includes mute (M), solo (S), move and remove controls. Add tracks opens a link/file import dialog inside the editor, including progress, cancel and retry support.

Project playback has two arrangements: In order schedules tracks end to end, and Together schedules all tracks from the same start. One Web Audio clock schedules the project; pause, stop and the project playhead control the whole arrangement. Space controls project playback; the separately labeled Selected control auditions only the selected track. Keyboard M/S toggle the selected track's mute/solo. Switching selection does not interrupt project playback. Editing, reordering or changing mute/solo stops project playback so it cannot keep playing outdated audio.

The download uses the selected arrangement and the same mute/solo state. Muted tracks retain their duration as silence in In order mode. Together averages the audible tracks for headroom, with duration equal to the longest track. The project is limited to 15 minutes and can be downloaded through the usual MP3, M4A or WAV quality options with an editable name. The merge inherits the earliest source expiry; rendering and exporting never extend it. Tracks and edits live in the current browser session and are not saved as a persistent project.

The API accepts `POST /merge` with `mode` (`sequence` or `together`, default `sequence`), an ordered list of `{ source, operations, muted }` tracks and a title. `GET /waveforms/{id}` supplies bounded, cached peaks for unopened tracks. Together export accumulates into a temporary disk-backed buffer rather than keeping every original in memory at once; the temporary buffer is removed on success or failure. Browser tests use an isolated real API/worker for uploads, edits, global playback, persistent row switching, adding/removing tracks and download. External platform imports are mocked.

Import requests keep their 12/minute limit. Rendering has a separate 30/minute budget, and merging has a separate 6/minute budget, so a batch of track edits does not exhaust the import allowance.


## Feedback and support

The header Feedback link and footer Help shape Wavecut link open `/contact`. Visitors can send suggestions, bug reports or help requests, select the relevant tool, and optionally provide a reply email. Successful submissions receive a reference number. Drafts stay intact after a failed submission.

Feedback is stored in the local SQLite database; no email delivery service is required. Review it from the same backend environment and data directory:

```powershell
.\.venv\Scripts\python.exe -m backend.feedback
.\.venv\Scripts\python.exe -m backend.feedback --show REFERENCE
```

There is no public feedback listing endpoint. Messages are removed after 30 days by the running cleanup task. `CONTACT_EMAIL` optionally enables a direct email link on the contact page. The API accepts `POST /feedback` and rate-limits submissions separately from audio processing. Configure an actual reply address if you intend to follow up by email.
