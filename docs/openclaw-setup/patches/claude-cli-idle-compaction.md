# Native CLI idle compaction

OpenClaw 2026.12.22 supports native CLI manual and size-based compaction. Its
built-in idle compaction belongs to the embedded runner. Stable 2026.12.23
retains that split and has no configurable native CLI idle threshold.

This integration adds an opt-in per agent. A settled session can schedule its
existing native CLI compaction after a quiet period. The session keys are exact
matches. An example policy is:

```json
{
  "cliIdleCompaction": {
    "afterMinutes": 30,
    "minInputTokens": 128000,
    "sessionKeys": ["agent:example:main"]
  }
}
```

The timer uses persisted activity and the latest measured native request input,
including cached input. It does not sum token usage across model calls. Startup
recovers eligible timers. At expiry, the existing maintenance coordinator admits
a fresh, preemptible operation. Foreground input cancels it. Running turns,
pending input, delivery, unsettled children, changed routes and stale session
facts prevent dispatch.

Compaction uses the existing native control operation and checkpoint settlement.
It preserves canonical history. A receipt prevents retries against the same
measured history after an uncertain result or restart. Manual native compaction
invalidates the older input measurement until a subsequent native turn supplies
fresh usage. Disabling the policy cancels outstanding timers at the next read.

The cumulative suite includes deterministic timer and restart tests, pure policy
boundary tests, and SQLite tests for native checkpoint settlement, foreground
cancellation and uncertain failure. No model request is needed for those tests.
Retire this patch when upstream provides equivalent configurable native CLI idle
compaction with the same admission and restart behavior.
