# Fixed HTTPS tunnel for Zoom OAuth local testing (domain never changes).
# Prerequisites:
#   1. NGROK_DOMAIN set in backendphase2/.env (reserved ngrok domain)
#   2. backendphase2 running on :5001
#   3. Zoom Marketplace OAuth redirect + allow list =
#      https://<NGROK_DOMAIN>/api/v1/auth/zoom/callback
#   4. ZOOM_REDIRECT_URI in .env matches that URL
#
# Start:  pwsh scripts/start-zoom-ngrok.ps1
# Note:   Same fixed domain as Razorpay — only one ngrok tunnel can use it at a time.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root 'backendphase2\.env'

function Read-EnvValue([string]$path, [string]$key) {
  if (-not (Test-Path -LiteralPath $path)) { return '' }
  $line = Get-Content -LiteralPath $path | Where-Object { $_ -match "^\s*$key\s*=" } | Select-Object -First 1
  if (-not $line) { return '' }
  return ($line -replace "^\s*$key\s*=\s*", '').Trim().Trim('"').Trim("'")
}

if (-not (Get-Command ngrok -ErrorAction SilentlyContinue)) {
  Write-Host 'ngrok not found on PATH. Install ngrok, then re-open this terminal.'
  exit 1
}

$domain = Read-EnvValue $envFile 'NGROK_DOMAIN'
if (-not $domain) {
  Write-Host 'NGROK_DOMAIN is not set in backendphase2\.env'
  Write-Host 'Add: NGROK_DOMAIN=tangentially-nonconceptual-rhett.ngrok-free.dev'
  exit 1
}

$domain = $domain -replace '^https?://', '' -replace '/$', ''
$backendPort = Read-EnvValue $envFile 'PORT'
if (-not $backendPort) { $backendPort = '5001' }

$zoomRedirect = "https://$domain/api/v1/auth/zoom/callback"
$envZoom = Read-EnvValue $envFile 'ZOOM_REDIRECT_URI'

Write-Host ''
Write-Host 'Zoom local OAuth tunnel (fixed domain — URL does not change)'
Write-Host ("  Domain:   https://{0}" -f $domain)
Write-Host ("  Upstream: http://127.0.0.1:{0}" -f $backendPort)
Write-Host ("  Callback: {0}" -f $zoomRedirect)
Write-Host ''
if ($envZoom -and ($envZoom -ne $zoomRedirect)) {
  Write-Host 'WARNING: ZOOM_REDIRECT_URI in .env does not match this tunnel:'
  Write-Host ("  .env has: {0}" -f $envZoom)
  Write-Host ("  Expected: {0}" -f $zoomRedirect)
  Write-Host 'Update ZOOM_REDIRECT_URI, restart backend, then retry Connect.'
  Write-Host ''
}
Write-Host 'In Zoom Marketplace set OAuth redirect URL + allow list to the Callback above.'
Write-Host 'Then: Settings → Communication → Zoom → Connect'
Write-Host 'Ctrl+C stops the tunnel.'
Write-Host ''

& ngrok http --domain=$domain $backendPort
