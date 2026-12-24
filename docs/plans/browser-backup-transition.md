# Browser profiles during backup rotation

## Human section

A release added a browser profile after the last backup. The next capture
stopped because one host setting described both live and saved profiles.
The native launcher also changed from one shutdown path to an ordered list.

### Status

Production approved for release tooling maintenance under the development-loop-manager
skill. On December 24 the requester handed the Friends regression back to the
rollout owner. Preserve the single recovery copy, application behavior and
all release checks. The next application release belongs to its own owner.

### Capture and recovery

```text
Live configuration -> check current roster -> stop and recheck -> capture -> verify
Saved manifest -> match pinned predecessor or current roster -> verify files -> restore
```

Before replacing the backup, validate every live controller and its shutdown
order against the current host binding. Keep the stopped check authoritative.
Accept the old single shutdown path for one secondary only. Secondary
controllers cannot specify more shutdown paths.

The host can pin one prior native manifest by its exact SHA-256 and the
previous ordered prefix of the current roster. Only that snapshot can use
the previous roster. Verify every saved path and content hash as usual.
A new capture must match the current roster. Remove the pin between tickets
after the first replacement verifies. Keep the old verifier and bindings
available for rollback until then.

## Agent section

Use the independent release suite and local synthetic snapshots. Exercise
both layouts, restore, a failed capture before invalidation, reordered or
conflicting shutdown paths and changed manifest bytes. Review the paired
host transition. Install the merged release tool between closed tickets.
Verify the saved snapshot and live bindings read-only. Never rotate the
production backup as a test. Return the retry to the waiting release owner.
