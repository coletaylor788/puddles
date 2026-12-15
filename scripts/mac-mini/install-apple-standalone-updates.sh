#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")"
label=com.puddles.apple-standalone-updates
plist="/Library/LaunchDaemons/$label.plist"
/usr/bin/plutil -lint "$label.plist"
/usr/bin/install -o root -g wheel -m 0644 apple-standalone-updates.py /usr/local/bin/apple-standalone-updates.py
/usr/bin/install -o root -g wheel -m 0644 "$label.plist" "$plist"
if /bin/launchctl print "system/$label" >/dev/null 2>&1; then
  /bin/launchctl bootout "system/$label"
fi
/bin/launchctl bootstrap system "$plist"
