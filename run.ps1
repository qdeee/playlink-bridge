# Starts the bridge for one of the games (Windows; run.sh does the same on macOS and Linux).
#   .\run.ps1 thatsyou|kip|frantics [<PS4 IP> [extra player IP ...]]
#   .\run.ps1 demo     thatsyou|kip|frantics   every screen with sample data, no PS4 needed
# Without an IP the bridge finds the console on the local network. Without extra player IPs
# it takes every address added to the adapter (see scripts\add-player-ips.ps1).
# Build the phone page first: python -m pipeline.build_page
# Set $env:VERBOSE = "1" to log every message, $env:RECORD = "1" to record the session
# into work\sessions (see docs/testing.md), $env:PAGE_LANG = "ru" to show the page in
# that language on every phone (default: each phone's own), $env:JOIN_KEY = "<secret>" to
# keep the phones' keys the same after a restart (see README).
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
function Usage {
  Write-Error "usage: .\run.ps1 thatsyou|kip|frantics [<PS4 IP> [extra player IP ...]]   or   .\run.ps1 demo thatsyou|kip|frantics"
  exit 1
}
if ($args.Count -lt 1) { Usage }
$game = $args[0]; $console = $args[1]
$extra = @($args | Select-Object -Skip 2)
$demo = $false
if ($game -eq 'demo') { $demo = $true; $game = $console; $console = '' }
if ($game -notin @('thatsyou', 'kip', 'frantics')) { Usage }

$page = Join-Path $here 'work\web-dist'
if (-not (Test-Path (Join-Path $page 'index.html'))) {
  Write-Error "the phone page is not built yet: run  python -m pipeline.build_page  in $here"; exit 1
}
$cloudflared = Get-ChildItem (Join-Path $here 'work\tools') -Filter 'cloudflared.exe' -Recurse -ErrorAction SilentlyContinue |
  Sort-Object FullName | Select-Object -Last 1 -ExpandProperty FullName
if (-not $cloudflared) { $cloudflared = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source }
if (-not $cloudflared) { Write-Error "cloudflared not found: run  python -m pipeline.build_page  in $here"; exit 1 }

$bin = Join-Path $here 'bin\playlink-bridge.exe'
Push-Location (Join-Path $here 'bridge')
try { go build -o $bin . ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } } finally { Pop-Location }

$lang = @()
if ($env:PAGE_LANG) { $lang = @('-lang', $env:PAGE_LANG) }
if ($demo) {
  & $bin -demo -game $game -page $page -cloudflared $cloudflared @lang
} else {
  $flags = @('-game', $game, '-page', $page, '-cloudflared', $cloudflared)
  if ($console) { $flags += @('-console', $console) }
  if ($extra) { $flags += @('-player-ips', ($extra -join ',')) }
  if ($env:VERBOSE) { $flags += '-verbose' }
  if ($env:RECORD) { $flags += @('-record', (Join-Path $here 'work\sessions')) }
  & $bin @flags @lang
}
exit $LASTEXITCODE
