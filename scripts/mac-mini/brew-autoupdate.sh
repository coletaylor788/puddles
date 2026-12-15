#!/bin/bash
# Weekly job run by the Homebrew owner's system LaunchDaemon.

set -eu -o pipefail
exec >> "$HOME/Library/Logs/brew-autoupdate.log" 2>&1
trap 'rc=$?; echo "!! failed (exit $rc): $BASH_COMMAND" >&2; exit "$rc"' ERR

echo
echo "=== brew-autoupdate run @ $(date -Iseconds) ==="

case "${1:-}" in
  "") ;;
  --publish-node) ;;
  *) echo "Unknown weekly upgrade option" >&2; exit 2 ;;
esac

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
# Keep the previous kegs until the host service check passes.
export HOMEBREW_NO_INSTALL_CLEANUP=1

echo "Installed versions before upgrade"
brew list --versions
brew update
brew upgrade
echo "Installed versions after upgrade"
brew list --versions

# The service owner watches this receipt from its own launchd domain. Publish
# after a successful upgrade, including on retries after an interrupted run.
if [[ "${1:-}" == --publish-node ]]; then
  prefix=$(brew --prefix)
  node_prefix=$(brew --prefix node)
  keg=$(cd "$node_prefix" && pwd -P)
  node_version=$("$keg/bin/node" --version)
  receipt="$prefix/var/puddles-node/installed"
  temp=$(mktemp "$receipt.XXXXXX")
  trap 'rm -f "$temp"' EXIT
  printf '%s\n%s\n' "$keg" "$node_version" > "$temp"
  chmod 0644 "$temp"
  mv -f "$temp" "$receipt"
fi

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

if [[ "${1:-}" == --publish-node ]]; then
  # The consumer only acknowledges after its services map the installed keg.
  # Keep old kegs if launchd is unavailable or the handoff is still in flight.
  for ((attempt=0; attempt<12; attempt++)); do
    if /usr/bin/cmp -s "$receipt" "$prefix/var/puddles-node/acknowledged/installed"; then break; fi
    sleep 5
  done
  if ! /usr/bin/cmp -s "$receipt" "$prefix/var/puddles-node/acknowledged/installed"; then
    echo "!! Node adoption pending. Keeping previous kegs." >&2
    exit 1
  fi
fi
brew cleanup --prune=all
echo "=== done @ $(date -Iseconds) ==="
