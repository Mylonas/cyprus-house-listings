# Daily laptop refresh for the dev site: the sources that refuse GitHub's IPs.
# Runs in its own clone so it never touches the working checkout. ASCII only
# (Windows PowerShell 5.1 misreads BOM-less UTF-8).
#
# Bazaraki: new ads only, in one small batch (paused and capped by
# scripts/lib/bazaraki-gate.mjs).
$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\mikmy\cyprus-house-listings-daily'
$log = Join-Path $env:LOCALAPPDATA 'cyprus-house-listings-daily.log'
function Log($m) { Add-Content -Path $log -Value "$(Get-Date -Format o)  $m" -Encoding UTF8 }
function Run([scriptblock]$b) { & $b 2>&1 | ForEach-Object { Log "  $_" } ; return }

Log '=== start ==='
if (-not (Test-Path "$repo\.git")) {
  Run { git clone --branch dev https://github.com/Mylonas/cyprus-house-listings.git $repo }
}
Set-Location $repo
Run { git fetch origin dev }
Run { git checkout -B dev origin/dev }
Run { git reset --hard origin/dev }
Run { npm install --no-audit --no-fund }
if ($LASTEXITCODE -ne 0) { Log 'npm install failed'; exit 1 }

Run { node scripts/refresh-bazaraki.mjs }
$bazaraki = $LASTEXITCODE
Log "Bazaraki exit $bazaraki (0 = done or paused, 3 = refused)"

$env:ONLY = 'Giovani Homes'
Run { npm run scrape }
$env:ONLY = 'Danos'
Run { npm run scrape:plots }
$env:ONLY = 'Giovani Homes,Danos'
Run { npm run scrape:flats }
Remove-Item Env:ONLY

# New ads only: swap a drawing or map shown first for a real photo of the same ad.
$audit = Join-Path $env:USERPROFILE '.house-photo-audit.jsonl'
Run { node scripts/audit-photos.mjs $audit }
Run { node scripts/replace-drawings.mjs $audit }
# Auction files the user saved in Documents\Auction photo drop.
Run { node scripts/auction-drop.mjs }

Run { npm run build:homes }
if ($LASTEXITCODE -ne 0) { Log 'build failed, nothing pushed'; exit 1 }
Run { npm run build:plots }
Run { git add src/data }
if (Test-Path public/ad-photos) { Run { git add public/ad-photos } }
git diff --cached --quiet
if ($LASTEXITCODE -eq 0) { Log 'No change.'; exit 0 }
Run { git commit -m 'chore: daily laptop refresh (dev)' }
Run { git push origin HEAD:dev }
$push = $LASTEXITCODE
Log "push exit $push"
exit $push
