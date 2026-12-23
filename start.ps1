# BuildMind launcher (Windows PowerShell)
param(
  [switch]$Build
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

# 1. Check PostgreSQL
$pg = Get-Service *postgres* -ErrorAction SilentlyContinue | Select-Object -First 1
if ($pg -and $pg.Status -ne "Running") {
  Write-Host "PostgreSQL service '$($pg.Name)' is stopped. Trying to start..." -ForegroundColor Yellow
  try {
    Start-Service $pg.Name
  } catch {
    Write-Host "Please run PowerShell as Administrator and run: Start-Service $($pg.Name)" -ForegroundColor Red
    exit 1
  }
}

# 2. Optionally rebuild frontend
if ($Build -or -not (Test-Path (Join-Path $Root "frontend\.next\BUILD_ID"))) {
  Write-Host "Building Next.js production bundle..." -ForegroundColor Cyan
  Push-Location (Join-Path $Root "frontend")
  if (Test-Path ".next") { Remove-Item -Recurse -Force ".next" }
  npm run build
  Pop-Location
}

# 3. Start backend API (port 8010)
Write-Host "Starting BuildMind backend on http://127.0.0.1:8010 ..." -ForegroundColor Cyan
Start-Process -FilePath (Join-Path $Root "backend\.venv\Scripts\python.exe") `
  -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8010" `
  -WorkingDirectory (Join-Path $Root "backend")

# 4. Start frontend production server (port 3000)
Write-Host "Starting BuildMind frontend on http://localhost:3000 ..." -ForegroundColor Cyan
Start-Process -FilePath "npm.cmd" `
  -ArgumentList "start" `
  -WorkingDirectory (Join-Path $Root "frontend")

Write-Host "Done! Open http://localhost:3000" -ForegroundColor Green
