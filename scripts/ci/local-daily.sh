#!/usr/bin/env bash
# Daily refresh for the dev site: the sources that refuse GitHub's IPs (macOS/bash port of
# local-daily.ps1). Runs in its own clone so it never touches the working checkout.
#
# Bazaraki: new ads only, in one small batch (paused and capped by scripts/lib/bazaraki-gate.mjs).

export PATH=/opt/homebrew/bin:$PATH
set -u

repo="${CHL_DAILY_DIR:-$HOME/cyprus-house-listings-daily}"
log="$HOME/Library/Logs/cyprus-house-listings-daily.log"
mkdir -p "$(dirname "$log")"
Log() { printf '%s  %s\n' "$(date +%Y-%m-%dT%H:%M:%S%z)" "$1" >> "$log"; }
# Run a command, logging each output line; returns the command's exit code.
Run() {
  "$@" 2>&1 | while IFS= read -r l; do Log "  $l"; done
  return "${PIPESTATUS[0]}"
}

Log '=== start ==='
if [ ! -d "$repo/.git" ]; then
  Run git clone --branch dev https://github.com/Mylonas/cyprus-house-listings.git "$repo"
fi
cd "$repo" || exit 1
Run git fetch origin dev
Run git checkout -B dev origin/dev
Run git reset --hard origin/dev
Run npm install --no-audit --no-fund || { Log 'npm install failed'; exit 1; }

Run node scripts/refresh-bazaraki.mjs
bazaraki=$?
Log "Bazaraki exit $bazaraki (0 = done or paused, 3 = refused)"

ONLY='Giovani Homes' Run npm run scrape
ONLY='Danos' Run npm run scrape:plots
ONLY='Giovani Homes,Danos' Run npm run scrape:flats

# New ads only: swap a drawing or map shown first for a real photo of the same ad.
audit="$HOME/.house-photo-audit.jsonl"
Run node scripts/audit-photos.mjs "$audit"
Run node scripts/replace-drawings.mjs "$audit"
# Auction files the user saved in ~/Documents/Auction photo drop (AUCTION_DROP overrides).
Run node scripts/auction-drop.mjs

Run npm run build:homes || { Log 'build failed, nothing pushed'; exit 1; }
Run npm run build:plots
Run git add src/data
[ -d public/ad-photos ] && Run git add public/ad-photos
if git diff --cached --quiet; then Log 'No change.'; exit 0; fi
Run git commit -m 'chore: daily laptop refresh (dev)'
Run git push origin HEAD:dev
push=$?
Log "push exit $push"
exit "$push"
