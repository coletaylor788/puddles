#!/bin/bash
# One-time installer (run as cole, sudo required):
# - Copies brew-autoupdate.sh to /usr/local/bin
# - Installs the LaunchDaemon to /Library/LaunchDaemons (runs system-wide as cole)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SH_SRC="$SCRIPT_DIR/brew-autoupdate.sh"
SH_DEST="/usr/local/bin/brew-autoupdate.sh"
PLIST_SRC="$SCRIPT_DIR/com.cole.brew-autoupdate.plist"
PLIST_DEST="/Library/LaunchDaemons/com.cole.brew-autoupdate.plist"

[ -f "$SH_SRC" ]    || { echo "!! $SH_SRC not found"; exit 1; }
[ -f "$PLIST_SRC" ] || { echo "!! $PLIST_SRC not found"; exit 1; }

if [[ "$#" != 0 && ( "$#" != 2 || "${1:-}" != --publish-node ) ]]; then
  echo "Usage: $0 [--publish-node SERVICE_USER]" >&2
  exit 2
fi
echo "→ Installing $SH_DEST..."
sudo install -m 0755 "$SH_SRC" "$SH_DEST"

echo "→ Installing LaunchDaemon at $PLIST_DEST..."
sudo install -m 0644 -o root -g wheel "$PLIST_SRC" "$PLIST_DEST"

if [[ "${1:-}" == --publish-node ]]; then
  brew_owner=$(/usr/bin/stat -f '%Su' /opt/homebrew/Cellar)
  sudo -H -u "$brew_owner" /bin/mkdir -p /opt/homebrew/var/puddles-node
  sudo /usr/bin/install -d -m 0755 -o "$2" /opt/homebrew/var/puddles-node/acknowledged
  sudo /usr/libexec/PlistBuddy -c 'Add :ProgramArguments:1 string --publish-node' "$PLIST_DEST"
fi

echo "→ Bootstrap LaunchDaemon..."
sudo launchctl bootout system "$PLIST_DEST" 2>/dev/null || true
sudo launchctl bootstrap system "$PLIST_DEST"

echo "→ Verifying..."
sudo launchctl list | grep com.cole.brew-autoupdate || { echo "!! daemon not loaded"; exit 1; }
echo "✅ Installed. Next run: Sunday 03:00 local. Logs at /Users/cole/Library/Logs/brew-autoupdate*.log"
