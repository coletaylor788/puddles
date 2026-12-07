# Restore sandboxed Skill Workshop access

## Human section

### Design

The December upgrade removed direct skill authoring from ordinary sandboxed chats. The main agent can draft instructions but cannot save them as a learned skill. Restore the explicit sandbox grant for the agent's own library.

The Gateway builds the tool catalog for each chat turn. Use the host's sandbox policy and agent identity when deciding whether to expose the native Workshop. Explicit denies still apply. The native tool owns file validation, version history and undo. Preserve restrictions on delegated turns and personal authoring.

### Status

**Production approved.** On December 7, 2026 the requester approved porting the sandbox Workshop patch to 2026.12.2 and testing direct creation and readback through the CLI bridge. This covers that patch and its regression.

## Agent section

### State

The pinned version is 2026.12.2. The installed plugin returns no tool for every sandboxed run. The ordinary tool list and the sandbox list already grant Workshop in the affected installation.

### Scope and acceptance criteria

A granted sandboxed chat discovers Workshop, saves a fixture skill and reads its content through the native CLI MCP bridge. An ungranted agent cannot discover or call it. Cover denied access and keep the existing completion and personal-authority checks.

### Architecture and decisions

The bundled plugin owns construction. Its unconditional sandbox check precedes the normal grant. The [2026.12.4 release notes](https://github.com/openclaw/openclaw/releases/tag/v2026.12.4) list no Workshop change. The [2026.12.4 source](https://github.com/openclaw/openclaw/blob/v2026.12.4/extensions/skill-workshop/src/tool-availability.ts) retains this check. The supported owner CLI can manage skills outside chat. Neither configuration nor that CLI supplies the requested in-chat operation. Port the agent-scoped behavior of the [earlier fix](https://github.com/coletaylor788/puddles/pull/388) to the current plugin.

### Implementation

Update the native Workshop construction decision and its policy diagnostic. Register the bridge regression in the cumulative suite. Refresh companion compatibility metadata.

### Validation

Use isolated agent state. Exercise the real bridge catalog and call handlers, run the focused permission tests, then the full application suite and installed checks.

### Rollout and rollback

Use the installed CI build and DEV submission followed by TEST rehearsal and production promotion. CI owns rollback.

### Review log

Independent review found two gaps. A previously used personal library could hide the agent library on the next chat turn. A sandbox group grant could also be mistaken for an explicit Workshop grant. The revised patch covers both. The reviewer cleared the complete revision. Both focused files passed all 28 cases. The public suite registration passed five checks.

### Checklist

- [x] Port and validate the patch.
- [ ] Complete independent review and DEV qualification.
- [ ] Confirm production acceptance, merge and eligible cleanup.
