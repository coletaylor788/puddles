# Preserve the Gateway binding in voice consultations

Status: Production approved, qualification resuming after provider limit reset
Issue: [#424](https://github.com/coletaylor788/puddles/issues/424)
Last updated: 2026-12-17

## Human section

### Design

Voice reaches the configured agent, but its calls to start or contact a child
agent fail because the admitted run has operator authority without the Gateway
binding that issued it. Normal Gateway agent requests attach both. Add only the
missing binding to voice admission, using the existing helper and captured
Gateway resolver.

```mermaid
flowchart LR
  V[Authenticated voice request] --> C[Agent command admission]
  C --> B[Bind the captured Gateway to the admitted run]
  B --> T[Existing agent tools and child delegation]
  T --> R[Existing result delivery to voice]
```

The new `talk-gateway-binding` source patch changes the admission callback in
`src/gateway/talk/client-agent-runtime.ts`. It does not change permissions,
delegation policy, credentials, model selection, call ownership, or cancellation.
The exact captured Gateway remains subject to existing lifetime checks.

Stock 2026.12.2 reproduces the failure. Its normal Gateway agent path retains
the binding and passes the comparison. Stock 2026.12.14 still omits the binding;
the adapter differs only in a comment. Configuration and plugin hooks cannot
attach this internal admitted-run binding at the missing callback. The repair
therefore needs this narrowly scoped source patch. The separate upgrade and
automation-account work stay outside this feature.

### Status

**Approval:** Production approved. **Approval reference:** The requester approved
the preceding diagnosis and exact repair on 2026-12-17: "K. Approved. Keep patch
narrow and scoped to just that. Ship it." Scope includes the missing voice
Gateway binding, its regression coverage, review, release and cleanup.

The two-line runtime repair and durable regressions are implemented. Focused
voice checks and a packaged voice delegation test pass with local model replies.
Independent review is clear for the complete paired change. DEV qualification
stopped at a required provider CLI connection check with HTTP 429 before
deployment. The requester approved one additional minimal connection attempt after
12:30 PM Pacific. Full qualification and deployed acceptance remain.

## Agent section

### State

The feature uses branch `codex/voice-gateway-binding` in an isolated paired
workspace. The current OpenClaw pin remains 2026.12.2. The upgrade owner has the
diagnosis and will retain the patch unless a later upstream equivalent replaces it.

### Scope and acceptance criteria

- Voice admission binds the exact captured Gateway to its admitted run.
- Child creation and follow-up can use that binding under existing authority.
- Revoked authority and a retired or replaced Gateway continue to refuse calls.
- Normal Gateway agent behavior and voice result delivery remain unchanged.
- The regression runs in the cumulative application suite.
- No cron, credential, provider, model, or OpenClaw version changes.

### Architecture and decisions

Use `bindGatewayContextResolver` as the ordinary Gateway agent execution path
does. Do not recover a global or replacement Gateway and do not weaken either
operator guard. No security architecture deviation is proposed.

Upstream evidence: [2026.12.14 voice adapter](https://github.com/openclaw/openclaw/blob/v2026.12.14/src/gateway/talk/client-agent-runtime.ts)
and [ordinary Gateway admission](https://github.com/openclaw/openclaw/blob/v2026.12.14/src/gateway/agent-turn/agent-run-execution-phase.ts).
The 2026.12.2 synthetic comparison passed two diagnostics in 15.82 seconds.
Voice reproduced both production authority errors; ordinary agent admission
retained the binding. Model execution was replaced with a local fixture.

### Implementation

Add the runtime hunk and focused Gateway regression as one maintained public
patch. Register its targets in the cumulative manifest and visible application
order. Refresh the companion's public manifest compatibility metadata and add
an installed regression using its existing local inference fixture.

### Validation

The regression failed at the missing-binding assertion before the repair. With
the repair, all 22 voice command tests pass in 41.30 seconds. All 16 voice scope
tests pass in 20.02 seconds. The five patch registration tests also pass. The
packaged voice test delegates to a child agent and receives its result through
three local inference responses. It passes in 42.62 seconds. Repository checks
pass. Full application qualification and deployed DEV, TEST and PROD checks remain.
DEV qualification stopped during preflight at the required provider CLI connection
check. Its single forwarded request received HTTP 429. The local guard blocked
a second CLI attempt. No transfer or deployment ran. The submission is closed
and transfer cleanup is confirmed. The failed attempt record is preserved. The requester authorized one additional
minimal connection attempt on 2026-12-17: "Limit resets at 12:30 so just resume
after that". Resume after 12:30 PM Pacific with the unchanged runtime. Do not
waive the check or change credentials or models.

Tests use local model responses and recorded external effects. Only the two
existing approved CLI connection checks may make live model requests.

### Rollout and rollback

Use the installed build, `ci-dev`, and `ci-prod` entrypoints. CI owns TEST,
backup, PROD acceptance, exact source merge and cleanup. Roll back through its
normal transaction if activation or acceptance fails. Do not edit installed code.

### Review log

The retained independent reviewer found no material runtime or metadata issues.
Its release-validation finding requested an installed voice delegation test.
That test is implemented and passes. The same reviewer checked the complete
current diff and cleared candidate freeze with no material findings.

### Checklist

- [x] Diagnose stock behavior and check later stable source.
- [x] Record specific patch approval and scope.
- [x] Implement and register the narrow patch and regression.
- [x] Pass focused checks and independent review.
- [ ] Pass full qualification and deployed DEV checks.
- [ ] Pass TEST and PROD checks, merge and clean eligible feature artifacts.
