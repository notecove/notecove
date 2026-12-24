#!/usr/bin/env bash
#
# install-nightly-schedule.sh — Schedule scripts/nightly.sh via launchd (default 02:00)
#
# Usage:
#   ./scripts/install-nightly-schedule.sh [HH:MM]
#   ./scripts/install-nightly-schedule.sh --uninstall
#
# If the Mac is asleep at the scheduled time, launchd runs the job on wake.
# It must be a per-user LaunchAgent (not a daemon) so the signing identity in
# your login keychain is available.

set -euo pipefail

LABEL="com.notecove.nightly"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ "${1:-}" == "--uninstall" ]]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Removed $LABEL"
  exit 0
fi

TIME="${1:-02:00}"
HOUR="$((10#${TIME%%:*}))"
MINUTE="$((10#${TIME##*:}))"

mkdir -p "$HOME/NoteCoveNightly/logs"
# Capture the current PATH so launchd finds node/pnpm/git (nvm, homebrew, etc.)
cat >"$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$REPO_ROOT/scripts/nightly.sh</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$PATH</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key><integer>$HOUR</integer>
    <key>Minute</key><integer>$MINUTE</integer>
  </dict>
  <key>StandardOutPath</key><string>$HOME/NoteCoveNightly/logs/launchd.out</string>
  <key>StandardErrorPath</key><string>$HOME/NoteCoveNightly/logs/launchd.err</string>
</dict>
</plist>
PLIST

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Scheduled $LABEL daily at $(printf '%02d:%02d' "$HOUR" "$MINUTE")"
echo "Run now: launchctl kickstart gui/$(id -u)/$LABEL"
