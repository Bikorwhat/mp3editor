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

Open Tools > MP3 Merger (`/mp3-merger`). Add up to 10 public links and/or local audio/video files, then open Edit tracks. Each clip has a start time on a shared seconds timeline. Drag a clip by its title to position it, or enter its exact start time in seconds. Snap aligns either clip edge to the playhead, other clip boundaries, and whole seconds; hold Alt while dragging to bypass it. Timeline zoom and horizontal scrolling make longer arrangements easier to edit. Undo clip move and Redo clip move restore placement changes. Moving a row up or down changes its visual order without changing its timing.

One Play/Pause, Stop and project playhead control the whole song. Space controls project playback. Overlapping clips play together, and gaps remain silent. M toggles the selected clip's mute. There is no sequential/together mode switch or individual-track playback control. Each visited clip keeps its mounted waveform, selections, effects and audio-edit undo/redo store. Selection alone does not interrupt project playback. Moving, editing, muting or removing clips stops playback so it cannot play outdated audio. Add tracks opens an import dialog inside the editor with progress, cancel and retry support.

Split at playhead divides the selected clip into two independently editable clips without modifying its source file. Place the project playhead inside the clip before splitting. Duplicate creates a copy immediately after the selected clip, which can then be dragged elsewhere. Split parts and duplicates count toward the 10-clip limit. Source expiry remains unchanged.

The download follows the same timeline positions, edits and mute states. Both preview and export reserve headroom based on the maximum number of audible clips overlapping at any point. Muted clips keep their timeline extent but do not reduce the mix volume. The arrangement is limited to 15 minutes, including gaps, and uses the usual MP3, M4A or WAV download options. The merge inherits the earliest source expiry. Tracks, placements and edits live in the browser session and are not saved as a persistent project.

The frontend sends `POST /merge` with `mode: "timeline"`, a title, and clips shaped as `{ source, operations, start, muted }`; `start` is a nonnegative position in seconds. The API retains `sequence` and `together` compatibility for existing clients. `GET /waveforms/{id}` supplies bounded, cached peaks for unopened clips. Export mixes into a temporary disk-backed buffer removed on success or failure. Browser tests use an isolated real API and worker; external-platform imports are mocked.

Import requests keep their 12/minute limit. Rendering has a separate 30/minute budget, and merging has a separate 6/minute budget, so a batch of track edits does not exhaust the import allowance.


## Feedback and support

The header Feedback link and footer Help shape Wavecut link open `/contact`. Visitors can send suggestions, bug reports or help requests, select the relevant tool, and optionally provide a reply email. Successful submissions receive a reference number. Drafts stay intact after a failed submission.

Feedback is stored in the local SQLite database; no email delivery service is required. Review it from the same backend environment and data directory:

```powershell
.\.venv\Scripts\python.exe -m backend.feedback
.\.venv\Scripts\python.exe -m backend.feedback --show REFERENCE
```

There is no public feedback listing endpoint. Messages are removed after 30 days by the running cleanup task. `CONTACT_EMAIL` optionally enables a direct email link on the contact page. The API accepts `POST /feedback` and rate-limits submissions separately from audio processing. Configure an actual reply address if you intend to follow up by email.
