# Deploy AI Job Finder (Windows PowerShell)
$ErrorActionPreference = "Stop"
if (-not (Test-Path ".env")) { Copy-Item ".env.example" ".env" }
docker compose up --build -d
Write-Host "Waiting for backend..."
for ($i = 0; $i -lt 40; $i++) {
  try {
    Invoke-WebRequest -Uri "http://localhost:8000/health" -UseBasicParsing | Out-Null
    Write-Host "Backend healthy. Frontend: http://localhost:3000"
    exit 0
  } catch {
    Start-Sleep -Seconds 3
  }
}
Write-Error "Backend health check timed out"
