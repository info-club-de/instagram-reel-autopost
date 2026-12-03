#!/usr/bin/env bash
# Schedule a job on macOS with launchd. The agent fires LEAD minutes before the job's publishAt (default
# 20, enough for upload and processing), publish-reel.mjs then waits until the exact time. The agent
# removes itself after it ran, and it never publishes twice (it skips when <job>.published.json exists).
#   scripts/schedule-macos.sh jobs/my-reel.json            # arm
#   scripts/schedule-macos.sh jobs/my-reel.json --cancel   # disarm before it fires
# The Mac must be awake at that time (System Settings > Battery, or `pmset` for a desktop server).
set -euo pipefail

[ $# -ge 1 ] || { echo "usage: $0 <job.json> [--cancel]" >&2; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
JOB="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
NAME="$(basename "$JOB" .json | tr -c 'A-Za-z0-9-' '-' | sed 's/-*$//')"
LABEL="local.ig-reel.$NAME"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LEAD="${LEAD:-20}"

if [ "${2:-}" = "--cancel" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "cancelled $LABEL"
  exit 0
fi

[ -f "$JOB" ] || { echo "job not found: $JOB" >&2; exit 1; }
# Fire time in local time: publishAt minus LEAD minutes.
read -r MONTH DAY HOUR MINUTE < <(node -e '
  const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  if (!j.publishAt) { console.error("job has no publishAt"); process.exit(1); }
  const t = new Date(new Date(j.publishAt).getTime() - Number(process.argv[2]) * 60000);
  if (t.getTime() < Date.now()) { console.error("fire time is in the past: run publish-reel.mjs directly"); process.exit(1); }
  console.log(t.getMonth() + 1, t.getDate(), t.getHours(), t.getMinutes());
' "$JOB" "$LEAD")

DONE="${JOB%.json}.published.json"
LOG="${JOB%.json}.log"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string><string>-c</string>
    <string>[ -f "$DONE" ] || "$HERE/run.sh" publish-reel.mjs "$JOB"; rm -f "$PLIST"; launchctl bootout gui/\$(id -u)/$LABEL</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>StartCalendarInterval</key>
  <dict><key>Month</key><integer>$MONTH</integer><key>Day</key><integer>$DAY</integer><key>Hour</key><integer>$HOUR</integer><key>Minute</key><integer>$MINUTE</integer></dict>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
EOF
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
printf 'armed %s: fires %02d.%02d. %02d:%02d, log %s\n' "$LABEL" "$DAY" "$MONTH" "$HOUR" "$MINUTE" "$LOG"
