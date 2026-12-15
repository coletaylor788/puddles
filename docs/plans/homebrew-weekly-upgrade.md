# Weekly Homebrew upgrade results

**Status** In progress
**Issue** [Weekly Homebrew upgrades](https://github.com/coletaylor788/puddles/issues/412)
**Last updated** 2026-12-14

## Human section

### Design

The Sunday job can report success when an upgrade fails. Log installed versions before and after the upgrade. Preserve the failing command's status. Defer cleanup until the local Tailscale daemon reports that it is running the installed version.

### Status

**Approval:** Production approved. **Approval reference:** The requester approved item 1, the existing weekly Homebrew job repair, on December 14. The scheduled job keeps its existing install time. Other updates are proposals.

The script and regression are ready for host installation.

## Agent section

### State

The installed daemon invokes a root-owned copy of the script.

### Scope and acceptance criteria

A failed command returns nonzero to launchd. Cleanup follows successful upgrades and a healthy, matching Tailscale backend. Only a successful run logs completion.

### Architecture and decisions

Disable Homebrew's implicit install cleanup during the upgrade. Use the local Tailscale control socket for the daemon state and version. Keep service restarts under the administrator's control.

### Implementation

Update the existing shell script and the Mini setup guide. The launchd schedule needs no change.

### Validation

Run bash scripts/mac-mini/test-brew-autoupdate.sh with a temporary home. The fixture covers the normal path, failed commands, a stopped backend, a stale backend and failed cleanup.

### Rollout and rollback

Install the reviewed script over the existing launchd executable with mode 0755 as an administrator. Verify the installed bytes. The next Sunday run uses that copy. To roll back, reinstall the previous revision.

### Review log

Independent review identified an old running daemon as a possible false positive. The script now checks the reported version.

### Checklist

- [x] Add focused executable coverage.
- [ ] Verify reviewed source on main and the installed host copy.
