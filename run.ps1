# Starts the bridge for one of the games (Windows; run.sh does the same on macOS and Linux).
#   .\run.ps1 thatsyou <PS4 IP> [extra player IP ...]
#   .\run.ps1 kip      <PS4 IP> [extra player IP ...]
#   .\run.ps1 frantics <PS4 IP> [extra player IP ...]
#   .\run.ps1 demo     thatsyou|kip|frantics   every screen with sample data, no PS4 needed
# Extra player IPs must already exist on this computer (see scripts\add-player-ips.ps1).
# Build the phone page first: python -m pipeline.build_page
# Set $env:VERBOSE = "1" to log every message.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
function Usage {
  Write-Error "usage: .\run.ps1 thatsyou|kip|frantics <PS4 IP> [extra player IP ...]   or   .\run.ps1 demo thatsyou|kip|frantics"
  exit 1
}
if ($args.Count -lt 2) { Usage }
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

if ($demo) {
  & $bin -demo -game $game -page $page -cloudflared $cloudflared
} else {
  $flags = @('-game', $game, '-console', $console, '-page', $page, '-cloudflared', $cloudflared, '-player-ips', ($extra -join ','))
  if ($env:VERBOSE) { $flags += '-verbose' }
  & $bin @flags
}
exit $LASTEXITCODE
