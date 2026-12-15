# Reboot-free Apple software updates

**Status** In progress

**Issue** [Standalone Apple updates](https://github.com/coletaylor788/puddles/issues/414)

**Last updated** 2026-12-14

## Human section

### Design

Safari and the standalone developer tools can fall behind while a Mini waits for a planned macOS restart. Let a daily launchd job install eligible standalone updates from Apple. Keep macOS installation and all machine restarts under the owner's control.

Each morning the job asks Software Update for its offers. It recognizes the complete English metadata for recommended, reboot-free Safari and developer tools packages. It selects the newest eligible offer for each family and submits its exact label. Unknown labels, metadata or actions are skipped. Before each install it checks for active native CI builds, CI workers or compiler processes. This check can defer a run but does not prevent new work from starting.

### Status

**Approval:** Production approved. **Approval reference:** On December 14 the requester selected “Also automate reboot-free Safari and Command Line Tools updates.” The broader Apple Software Update policy remains pending.

Installation needs a Mini administrator. Loading the daemon schedules the next run.

## Agent section

### State

The implementation has a read-only preview and a system LaunchDaemon.

### Scope and acceptance criteria

Only exact recognized standalone offers are eligible. Never pass an all-products or reboot flag. Preserve the existing OS update preferences.

### Architecture and decisions

Apple's softwareupdate command owns update discovery, applicability and installation. The root daemon uses the system Python in isolated mode and absolute executable paths. The scheduled job runs at 04:15 local time. Each label is a single argument.

### Implementation

The script, plist, installer and fixture tests live in scripts/mac-mini. The Mini setup guide describes preview, installation and the log.

### Validation

The preview against Apple's live catalog selected Safari 27.3 and Command Line Tools 26.6. Fixture tests cover filtering, version selection, preview, busy workers and installation errors. Preview and fixtures perform no updates.

### Rollout and rollback

Install the job with the supplied administrator installer. Check its launchd registration. To stop the schedule, boot out the service and remove the installed plist. Restore a prior script revision before enabling an older schedule.

### Review log

Independent review covers the complete behavior diff.

### Checklist

- [x] Exercise the filter with fixtures and the live read-only catalog.
- [ ] Verify reviewed source on main and the installed host schedule.
