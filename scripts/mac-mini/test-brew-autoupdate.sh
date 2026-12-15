#!/bin/bash
# Exercise the scheduled script with fake commands. Never invoke a live upgrade.
set -eu
script=$(cd "$(dirname "$0")" && pwd)/brew-autoupdate.sh
export HOME
HOME=$(mktemp -d)
trap 'rm -rf "$HOME"' EXIT
mkdir -p "$HOME/Library/Logs"
log="$HOME/Library/Logs/brew-autoupdate.log"

brew() {
  [[ "$HOMEBREW_NO_INSTALL_CLEANUP" == 1 ]] || return 18
  echo "$*" >> "$HOME/calls"
  [[ "$*" != "$failure" ]] || return 17
  if [[ "$1" == list ]]; then echo "example 1"; fi
}
tailscale() {
  if [[ "$*" == 'version --json' ]]; then echo '{"long":"new"}'; return; fi
  [[ "$*" == 'status --json' ]] || return 19
  [[ "$failure" != tailscale ]] || return 17
  echo "{\"BackendState\":\"$state\",\"Version\":\"$version\"}"
}
export -f brew tailscale
export failure state version
for failure in none update upgrade tailscale disconnected stale 'cleanup --prune=all'; do
  : > "$log"
  : > "$HOME/calls"
  version=new
  if [[ "$failure" == stale ]]; then version=old; fi
  state=Running
  if [[ "$failure" == disconnected ]]; then state=Stopped; fi
  rc=0
  /bin/bash "$script" || rc=$?
  if [[ "$failure" == none ]]; then
    [[ "$rc" == 0 ]]
    grep -q '^=== done' "$log"
    [[ "$(grep -c '^example 1$' "$log")" == 2 ]]
    grep -qx 'cleanup --prune=all' "$HOME/calls"
  else
    [[ "$rc" != 0 ]]
    if grep -q '^=== done' "$log"; then exit 1; fi
    if [[ "$failure" != 'cleanup --prune=all' ]] && grep -qx 'cleanup --prune=all' "$HOME/calls"; then exit 1; fi
    if [[ "$failure" == update || "$failure" == upgrade || "$failure" == 'cleanup --prune=all' ]]; then
      [[ "$rc" == 17 ]]
    fi
  fi
done
