#!/bin/bash
# Weekly job run by the Homebrew owner's system LaunchDaemon.

set -eu -o pipefail
exec >> "$HOME/Library/Logs/brew-autoupdate.log" 2>&1
trap 'rc=$?; echo "!! failed (exit $rc): $BASH_COMMAND" >&2; exit "$rc"' ERR

echo
echo "=== brew-autoupdate run @ $(date -Iseconds) ==="

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
# Keep the previous kegs until the host service check passes.
export HOMEBREW_NO_INSTALL_CLEANUP=1

echo "Installed versions before upgrade"
brew list --versions
brew update
brew upgrade
echo "Installed versions after upgrade"
brew list --versions

status=$(tailscale status --json)
state=$(/usr/bin/plutil -extract BackendState raw - <<< "$status")
if [[ "$state" != Running ]]; then
  echo "!! Tailscale backend state: $state" >&2
  exit 1
fi

running=$(/usr/bin/plutil -extract Version raw - <<< "$status")
installed=$(tailscale version --json | /usr/bin/plutil -extract long raw -)
if [[ "$running" != "$installed" ]]; then
  echo "!! Tailscale is running $running. Restart its service on $installed before cleanup." >&2
  exit 1
fi

brew cleanup --prune=all
echo "=== done @ $(date -Iseconds) ==="
