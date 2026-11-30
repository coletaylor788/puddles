# Session workspaces on a shared development host

## Human section

### Design

Run builds, application qualification and DEV on one development host. A local chat uses its existing workspace. A remote chat runs commands over SSH in its own workspace on that host. Keep shared TEST and PROD separate.

~~~mermaid
flowchart LR
  Chat[Local or remote chat] --> Workspace[Session source and build workspace]
  Workspace --> CI[Build and full qualification]
  CI --> DEV[Session DEV]
  DEV --> TEST[Shared TEST]
  TEST --> PROD[Shared PROD]
~~~

#### Session development

An immutable candidate input identifies its session, canonical workspace and four distinct ports. The host registers that binding before admission. The controller resolves only explicit path and port placeholders into the session's DEV runtime and service commands. Recovery uses the retained candidate binding. Registration remains required for new requests.

#### Qualification and recovery

The DEV gate includes the resolved target, cleanup command and session binding. A different workspace, service command or engine binding invalidates that gate. Shared TEST, PROD, backup and controller state cannot overlap session DEV. Existing controllers without session development configuration keep their original gate identity.

### Status

Production approved for the shared-host CI migration in the requester conversation on 2026-11-29. The requester approved fresh CI and complete requalification of paused features. Feature releases remain paused. No application upgrade or core patch is included.

## Agent section

### Implementation

Add typed development binding validation and target resolution to the standalone release controller. Host adapters own workspace registration, service templates, local transfer, Docker engines and storage bindings.

### Validation

Complete standalone release tests passed: 183 Node tests and 384 Vitest tests. Focused regressions cover two independent sessions, owner and registration mismatches, path and port rejection, recovery without registration, unchanged legacy gate identity, and direct CLI preflight after a host binding change. Installed synthetic acceptance passed through registered session DEV, local artifact transfer, explicit development Docker access and cleanup, with terminal status passed, phase complete and no child. Companion adapter validation and operational evidence are recorded in its private migration plan. Application features start fresh qualification when their owners resume.

### Rollout and rollback

Install reviewed tooling while release queues are idle. Start fresh host queues and rebuild preserved source. Historical receipts do not authorize new candidates. Retain the truthful installed-production baseline and verified recovery backup. Do not resume paused features automatically.
