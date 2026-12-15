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

# A successful opt-in run publishes the exact keg for consumers in another account.
unset -f brew
brew() {
  case "$*" in
    '--prefix') echo "$HOME/brew" ;;
    '--prefix node') echo "$HOME/brew/opt/node" ;;
    upgrade) return "$upgrade_status" ;;
  esac
  return 0
}
export -f brew
sleep() { :; }
export -f sleep
export upgrade_status=0
failure=none
state=Running
version=new
mkdir -p "$HOME/brew/Cellar/node/26/bin" "$HOME/brew/opt" "$HOME/brew/var/puddles-node"
ln -s ../Cellar/node/26 "$HOME/brew/opt/node"
printf '#!/bin/sh\necho v26.0.0\n' > "$HOME/brew/Cellar/node/26/bin/node"
chmod 0755 "$HOME/brew/Cellar/node/26/bin/node"
rc=0
/bin/bash "$script" --publish-node || rc=$?
[[ "$rc" == 1 ]]
mkdir "$HOME/brew/var/puddles-node/acknowledged"
cp "$HOME/brew/var/puddles-node/installed" "$HOME/brew/var/puddles-node/acknowledged/installed"
/bin/bash "$script" --publish-node
receipt="$HOME/brew/var/puddles-node/installed"
[[ "$(head -1 "$receipt")" == "$(cd "$HOME/brew/Cellar/node/26" && pwd -P)" ]]
[[ "$(tail -1 "$receipt")" == v26.0.0 ]]
echo previous > "$receipt"
upgrade_status=17
rc=0
/bin/bash "$script" --publish-node || rc=$?
[[ "$rc" == 17 && "$(cat "$receipt")" == previous ]]
