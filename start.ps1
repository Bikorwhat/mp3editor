$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$pythonExe = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $pythonExe)) { throw 'Run python -m venv .venv, then .\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt first.' }
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'node_modules'))) { throw 'Run npm ci first.' }
$apiProcess = Start-Process -FilePath $pythonExe -ArgumentList '-m','uvicorn','backend.main:app','--host','127.0.0.1','--port','8000' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
$workerProcess = Start-Process -FilePath $pythonExe -ArgumentList '-m','backend.worker' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
try { npm run dev } finally { $apiProcess | Stop-Process -ErrorAction SilentlyContinue; $workerProcess | Stop-Process -ErrorAction SilentlyContinue }
