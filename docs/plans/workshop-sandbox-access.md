# Restore sandboxed Skill Workshop access

## Human section

### Design

OpenClaw 2026.11.5 checks whether a sandboxed run has personal library authority before constructing Workshop. A normal channel turn has no such authority. During the upgrade we retired our previous fix when this check moved out of the factory. As a result, a sandboxed agent explicitly granted Workshop cannot discover or call it.

Honor the configured sandbox tool policy for the agent's own learned skills. Keep ordinary tool filtering and deny rules in effect. The native Workshop owns agent selection, versioned saves, undo, and review guards. Personal library operations continue to use their existing human-run authority.

### Status

**Approval:** Production approved. The requester approved reworking and shipping the existing sandbox Workshop patch on December 1, 2026. Scope is the agent's native Workshop on authorized sandboxed runs. The production release gate is pending.

## Agent section

### State

The patch runs on the pinned 2026.11.5 source. The native CLI bridge regression passed for an ordinary DM, including when a previous turn used personal authoring on the same session.

### Scope and acceptance criteria

An allowlisted sandboxed channel run can discover Workshop, create a synthetic skill and read it back. A sandbox without the grant cannot call the tool. Existing restricted and personal-library runs keep their authority checks.

### Architecture and decisions

Change the shared Workshop construction check on the pinned 2026.11.5 source. Tool policy remains the authorization boundary. The native config lacks an equivalent opt-in. The latest stable 2026.11.13 still blocks sandboxed runs in its bundled plugin. See [upstream request 91676](https://github.com/openclaw/openclaw/issues/91676) and the [stable implementation](https://github.com/openclaw/openclaw/blob/v2026.11.13/extensions/skill-workshop/src/tool-availability.ts).

### Implementation

Port the maintained skill-workshop-sandbox-fix patch. Register the bridge regression in the public suite and refresh companion compatibility pins.

### Validation

Use isolated synthetic agent state and the actual CLI MCP catalog and call handlers. Run focused tests, independent review, full CI, and installed acceptance.

### Rollout and rollback

Use the installed build, DEV and PROD submission commands. CI rehearses TEST and owns the production backup, acceptance and rollback.

### Review log

Independent review found a cached personal tool shape that blocked the next ordinary DM. The revised patch resolves that case and retains the expired capability check for internal turns. The reviewer cleared the complete revision. All 12 native bridge tests passed.

### Checklist

- [x] Port and validate the patch.
- [ ] Close independent review and DEV qualification.
- [ ] Confirm production acceptance, merge and eligible cleanup.
