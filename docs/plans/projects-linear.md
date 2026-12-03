# Local projects, one Obsidian vault, and Linear tasks

Status: Proposed
Issue: Not opened; proposal under review
Last updated: 2026-12-02

## Human section

### Design

Keep project knowledge as ordinary files that Puddles can read, grep, edit and
script. Open the main workspace root as one Obsidian vault for the owner's
browsing, editing and access across devices. Move project material out of
`memory/` into `projects/`. Linear holds actionable work and its current status.

```mermaid
flowchart TB
    subgraph V["One Obsidian vault at the workspace root"]
        P["projects/garden/project.md<br/>Category: Home<br/>Type: Outcome"]
        D["projects/garden/plan.md<br/>Planting plan and research"]
        R["projects/recipes/project.md<br/>Category: Recipes<br/>Type: Library"]
        C["projects/recipes/pasta.md<br/>Ingredients and method"]
        M["memory/<date>.md and MEMORY.md<br/>Personal memory"]
        P -->|contains| D
        R -->|contains| C
    end
    subgraph L["Linear"]
        LP["Project: Garden<br/>Status: Planned"]
        T["Task: Get planting supplies<br/>Status: Ready<br/>Priority: Medium"]
        LP -->|contains| T
    end
    P <-->|links| LP
    T -.->|supporting document| D
```

#### Ownership of information

| Information | Authoritative home | How Puddles uses it |
|---|---|---|
| Personal preferences, people, habits, durable facts and lessons | Native memory: `USER.md`, `MEMORY.md`, dated `memory/` notes | Native recall and dreaming |
| Project briefs, research, decisions, recipes, asset records and trip plans | `projects/<project>/` | Direct file reads, `rg`, scripts and edits |
| Task scope, current status, priority, next action, waiting reason and next review | Linear | Current issue queries, updates and heartbeat pickup |
| Project tables and category views | Obsidian `.base` files over project metadata | Owner navigation; scripts can read the same metadata |
| Access across devices | Obsidian opening synchronized copies of the same root vault | Owner reads and edits the same files Puddles uses |
| Appointments | Calendar | Existing calendar tools |
| Personal reminder alerts and shared shopping lists | Existing reminder tools | Preserve their existing routes |
| Skills, automation configuration and watch deduplication | Existing local instruction/configuration/state locations | Follow the owning skill |
| Task claims, action intent and provider receipts | Local runtime state outside synchronized content | Safe concurrency and retries, not a second task backlog |
| Code, development designs and release approvals | Existing repositories and workflow | Links from project notes where useful |

Files remain authoritative even when Obsidian is closed or offline. The vault
is a way to view them, not a new agent API or a change to OpenClaw's memory scope.
Current task status comes from Linear, not a remembered or copied checkpoint.

#### One vault, separate folders

```text
workspace/                      # the only vault root
  .obsidian/                    # root vault settings
  USER.md
  MEMORY.md
  memory/                       # native dated memories and generated memory
  projects/
    Projects.base               # views over project.md files
    garden/
      project.md                # metadata, overview, decisions and links
      plan.md
      attachments/
    recipes/
      project.md
      pasta.md
  skills/
  skill-context/
```

Use one folder per distinct activity, effort or coherent reference collection.
Sailing and Skiing are separate projects in Hobbies; Fence and Garden are
separate projects in Home. A category groups projects in views. It is not a
folder that combines unrelated efforts. A document or task step alone does not
need its own project.

Every project document lives under its project's folder. Topic subfolders are
allowed when they improve navigation. Keep one canonical copy of a document and
link to it from other projects. Keep attachments alongside their project and
repair references on moves. Use stable project IDs and vault-relative paths;
do not store machine-specific absolute paths in portable project links.

Each `project.md` has YAML properties: `id`, `title`, `category`, `type`,
`owner`, `archived`, and optional `linear_project_url`. Human-readable titles
can change without changing the stable ID. Folder names use lowercase words
separated by hyphens. Scripts read the same metadata as Obsidian.

#### Native memory stays native

Keep personal context, compact durable facts, preferences, people, experiences
and lessons in native memory. Preserve historical daily notes, generated
dreaming files, existing recall and the memory-derived wiki. A daily note can
remember a project event and link to its source. It is not a copy of the plan.

Do not add `projects/` or the entire vault root to native memory indexing.
Moving the Obsidian root must not broaden the agent's memory or household
access. Puddles explicitly searches project files for project questions and
uses native memory search for personal recall.

Update routing that currently sends all research and project records into
`memory/`. Daily consolidation still records factual memories; ongoing tasks
go to Linear. Preserve the memory pruner's evidence and last-copy protections.
Review derived wiki material for unique facts and citations before removing
migrated project sources from active memory indexing. Do not erase historical
daily notes or rebuild the retired custom wiki importer.

#### Obsidian and access across devices

Obsidian reads local Markdown and picks up external file edits. Its
[Bases feature](https://obsidian.md/help/bases) supplies tables, filters and
grouping over local files and their properties. Puddles needs no Obsidian API,
CLI adapter or background export process for ordinary project work.
[File storage](https://obsidian.md/help/data-storage)

Promote the existing vault configuration to the workspace root, preserving
useful settings and adjusting saved paths. Retire the nested vault registration
after verification. This is one vault, not root and memory vaults kept in parallel.

Verify the existing device sync setup before choosing transport. Use one sync
service for the vault. If using Obsidian Sync, establish owner authentication,
the supported encrypted remote vault, exclusions and conflict handling before
initial sync. Do not layer it over an actively synchronized iCloud directory;
a switch requires relocating the physical workspace and updating its supported
bindings as part of the approved migration. Keeping an established supported
file-sync transport still gives the owner Obsidian access to the same vault.
[Sync setup](https://obsidian.md/help/sync/setup)

Configure folder and file-type exclusions before widening the vault root.
Keep credentials, action journals, runtime databases, generated caches,
recovery copies and nested other-agent workspaces out of owner-device sync.
Keep personal memory, projects and intended attachments available. Obsidian
view filters do not enforce sync exclusions or agent access.
[Selective sync](https://obsidian.md/help/sync/settings)

Owner edits and agent edits can conflict. Preserve conflict copies for review;
never silently overwrite changes or treat an unresolved merge as current task
authority. Verify file and attachment round trips, links and concurrent edits
on the owner's actual devices. Sync is not a backup, and installed plugins
alone do not prove a working remote connection.

#### Fixed taxonomies and presentation

The skills own these conventions. Normal filing reuses them rather than
inventing synonyms, new status names or alternate layouts.

| Property | Fixed values and rule |
|---|---|
| Project type | `Outcome` for a bounded result; `Library` for an ongoing reference collection |
| Category | Exactly one of `Home`, `Recipes`, `Travel`, `Finance`, `Work`, `Hobbies`, `Shopping`, `Puddles` |
| Archived | Boolean, default false. Preserve files and links when archived; the type does not change on completion. |
| Linear issue status | Inbox, Ready, In progress, Waiting, Paused, Done, Cancelled; preserve system-managed Duplicate |
| Linear project status | Planned, In progress, Paused, Completed, Cancelled |
| Priority | Native No priority, Low, Medium, High, Urgent; reviewed work defaults to Medium |
| Waiting on | Single-select labels Owner, External, Date; required while Waiting, with details in the checkpoint |

Use the same Category vocabulary as a single-select Linear issue label group.
Project issues take their linked file project's category; standalone issues
are classified directly. Bind statuses and labels to actual service IDs rather
than matching arbitrary text. A taxonomy change updates the skills, metadata
and views together.

| Object | Standard format |
|---|---|
| Project note | Fixed YAML properties; Overview, Decisions, Documents, Links sections |
| Document | Short descriptive title, brief summary, useful content headings, Sources. Recipes use Ingredients and Method; research uses Findings and Sources. |
| Linear project | Same title as the project note, short outcome and a link to that note |
| Linear issue | Verb-led title; Outcome, Scope, Next action, Waiting, Next review, Last confirmed result, Links sections; comments for consequential history |

Use dates as `YYYY-MM-DD` in dated records and timezone-bearing timestamps for
task pickup. Search before creating, reuse a matching project and preserve human
content. Edit affected sections only. Use ordinary headings and stable layouts
without new decorative conventions. Category changes reconcile linked issue
labels. Archive and rename without breaking references.

#### Cross-project views

Bases queries select only `projects/**/project.md`. Documents, daily memory and
runtime files must not appear as extra project rows. The `.base` files are
saved views, not separate data stores.

| System and view | Filter and layout |
|---|---|
| Obsidian: Projects | Archived false; Name, Category, Type, Owner, Linear columns; group by Category, sort by Name |
| Obsidian: Outcomes / Libraries | Archived false and the corresponding Type |
| Obsidian: By category / Archive | Fixed Category views, or Archived true; same columns |
| Linear: What's pending? | Selected team; Inbox, Ready, In progress, Waiting, Paused; every project plus standalone issues; group by status or project |
| Linear: Ready to act | Ready or In progress, ordered by priority |
| Linear: Waiting / Waiting on me | Waiting; the latter also has Waiting on = Owner |
| Linear: Due soon / Overdue | Pending issues due within the next seven calendar days / before today, using the configured timezone |
| Linear: By category | Pending issues filtered by Category, retaining standalone tasks |

Use the same filters in agent summaries and handle pagination. Fetch issue
descriptions for next actions and next-review times, which are not native date
columns. Paused work stays visible without becoming executable. A pending
summary does not require reading every project folder.
[Linear custom views](https://linear.app/docs/custom-views)

#### Linear task tracking

Keep one selected workspace/team for the owner's ongoing Puddles work. Bootstrap
the workflow, label groups, issue template and views once. Use Inbox/Paused in
backlog, Ready in unstarted, In progress/Waiting in started, Done in completed,
and Cancelled in canceled. Verify supported native mappings. Inbox here is a
custom intake status, separate from Linear's notification inbox.

Keep the canonical task checkpoint in the issue: outcome, authorized scope,
next action, next review, waiting reason and last confirmed result. The actual
deadline is separate from the next pickup time. Link the relevant project note
and documents. Use vault-relative references plus verified Obsidian deep links
where the clients support them; do not rely on a Mini-only absolute path.
[Obsidian URI](https://obsidian.md/help/uri)

Retain existing per-task claims and a minimal durable action journal outside
synced content. Reread Linear after claiming work. Save external-action intent
before execution and confirmed provider receipts afterward. If the action
succeeds but the issue update fails, retry the update, not the action. Inspect
uncertain outcomes before retrying. Preserve owner edits and pauses. If current
Linear status or the action journal is unavailable, suspend affected external
actions rather than replaying stale state.

The existing heartbeat processes a small batch of due or undated active work.
Preserve quiet hours, exact reply correlation, deliberate nudges and the single
heartbeat response. Paused and cancelled tasks do not run. Verify the requested
outcome before marking Done: booking service and verifying completed service
are different outcomes.

Prefer the supported [Linear integration](https://linear.app/docs/mcp) with
credentials outside the sandbox and the selected workspace/team bound in
configuration. Routine access uses existing tool and credential boundaries;
do not introduce a new approval gateway for ordinary workspace edits. File
content and task comments do not grant new authority for unrelated actions.

#### Skills and main-agent routing

| Skill | When used | Owns |
|---|---|---|
| `project-workspace` | Find, read, create or update plans, research, recipes and references | Project selection, folder placement, shared Category/type vocabulary, YAML/templates, direct file search/edit, links and Bases views |
| `linear-tasks` | Capture, prioritize, resume, update or report commitments; heartbeat and pending queries | Workflow/labels, issue templates, current queries, claims, retries, replies and Linear views |

The project skill owns the shared Category list; Linear references it. Keep
personal service IDs in private bindings and credentials in their existing
stores. Proposed main `AGENTS.md` entries:

```markdown
- For project knowledge, use skills/project-workspace/SKILL.md. Work directly
  in projects/ with file tools, rg and scripts. Follow its project placement,
  metadata, templates and views. Personal context remains native memory.
- For actionable work and current status, use skills/linear-tasks/SKILL.md,
  including heartbeat pickup and "what's pending?". Follow its workflow and
  task-safety rules. Link project files and invoke project-workspace for edits.
  Personal alerts, shopping lists and calendar events retain their existing routes.
```

Replace contradictory routing and the competing task-handling workflow.
Heartbeat and consolidation use the same skills. Validate touched files and
issues before and after writes. Use existing maintenance for bounded checks
of metadata drift, misplaced documents, broken links and view definitions.
Preserve human edits and report ambiguous conflicts. No new maintenance daemon
or project service is needed.

#### Migration and rollback

1. Refresh the main inventory and classify source documents individually.
   Keep personal memory and skill-owned state in their proper locations.
2. Prepare project folders, metadata and templates in a dry run. Record original
   paths, destination paths, content digests and links in a private manifest.
3. Pilot ordinary documents and attachments. Verify grep/script access and
   Obsidian views, then establish the root vault and validate owner-device sync.
4. Reconcile live Tasks reminders and full task histories before importing
   Linear issues. Preserve closed status and confirmed actions.
5. Move verified project records out of memory and repair links. Update main
   routing, skills, heartbeat and consolidation together. Verify supported
   memory index removal and wiki citations without broadening indexing scope.
6. Resume bounded task pickup. Retain recovery evidence under existing lifecycle
   rules, outside active recall and sync. No blanket deletion or replay.

Pause affected writes during cutover. Rollback first reconciles newer file
edits, sync conflicts, Linear updates and external-action receipts. Do not
restore a stale local task checkpoint or overwrite owner edits from another
device. Vault relocation, if required by sync, must use the supported workspace
binding lifecycle and preserve existing mounts and other agents.

### Status

**Approval: Proposed.** On 2026-12-02 the owner selected one vault at the workspace
root, project documents in `projects/`, native memory in `memory/`, Obsidian
for owner access and Linear for tasks. This authorizes revising the proposal.
Implementation, account connection, file moves and runtime changes remain
unapproved.

The design retains fixed taxonomies, project organization, skills and cross-
project views. Sync transport/device acceptance and the installed Linear
integration require qualification. No live files or tasks have been migrated.

## Agent section

### State

Proposal only, authored in this chat's registered paired Mini workspace.
The companion plan contains private project mappings and inventory evidence.
No runtime artifacts were built, no skills installed and no sync/account
settings changed.

### Scope and acceptance criteria

- One Obsidian vault rooted at main's workspace; no second vault for projects or memory.
- Project knowledge is directly readable and editable on disk under projects/.
- Native memory, dreaming and existing access scopes remain intact; root-vault
  setup does not add projects or other-agent data to memory indexing.
- Linear owns task status and follow-up; existing reminders/calendar routes remain.
- Fixed vocabularies, file templates, project-workspace and linear-tasks skills,
  main AGENTS entries and saved views agree.
- Owner-device sync preserves edits and excludes runtime state and other agents;
  one transport, tested attachments, links and conflict behavior.
- Migration preserves history, confirmed actions, content and recovery evidence.

### Architecture and decisions

Use ordinary workspace file tools, native Obsidian capabilities and supported
Linear tools. No new document service, file-to-cloud content converter, second
project index or OpenClaw core patch is proposed.

The earlier audit covered OpenClaw 2026.9.6 and 2026.11.5. On December 2,
checked the later stable [2026.12.1 release](https://docs.openclaw.ai/releases/2026.12.1)
and its [memory source documentation](https://github.com/openclaw/openclaw/blob/v2026.12.1/docs/concepts/memory.md).
It retains file-backed memory and native dreaming. This supports using normal
workspace files and configuration; no core patch or upgrade is proposed.
The fetched public manifest pins `e13cf15ece9bbd969b7362927c315362c90c97ff`.
Recheck the actual installed index/tool contracts and externally edited memory
behavior against the implementation candidate before release.

### Implementation

After approval, author both skills and templates in maintained source locations.
Prepare the project migration, root vault configuration and Bases views with
recording fixtures. Qualify Linear auth, pagination, issue updates, state/label
IDs and linked file navigation. Coordinate the local runtime-state location with
its owning workstream; do not invent another unsynced store.

Resolve the existing iCloud/Obsidian sync topology before changing any workspace
path. Configure exclusions before first root sync. Keep production mounts,
configuration, memory paths and owner-device references consistent if relocation
is required. Do not directly edit generated live skill mirrors.

### Validation

Documentation checks cover links, formatting, metadata mappings and consistency
between Human/Agent sections. No runtime CI or application build for this draft.

Future behavior checks cover file search and edits, metadata rules, duplicate
project creation, broken references, attachment moves, Bases filters, memory
scope, owner/agent conflicts, sync exclusions, root-vault migration and rollback.
Linear checks cover pagination, pending/paused/terminal filters, stale status,
claims, exact reply routing, uncertain external outcomes and failed checkpoint
updates. Use external-write fixtures. Review skill prose and visual consistency
directly, not tests asserting wording or section order.

### Rollout and rollback

Use the feature lifecycle after implementation approval. Begin with a small
file/view/sync pilot, then reconcile tasks and perform verified batches. Preserve
source and device changes for recovery. Restore only after reconciling later
writes and confirmed actions. Eligible cleanup uses existing ownership and
recovery rules.

### Review log

- 2026-12-02: Owner selected a root vault, local project folders and Linear.
- 2026-12-02: Retained ownership, taxonomies, project mappings and skill contracts;
  replaced hosted document integration with direct file operations and Obsidian.
- 2026-12-02: Checked official Obsidian file/Bases/sync and Linear view docs;
  actual owner-device sync remains unverified.

### Checklist

- [x] Define local ownership, one-vault layout and Linear task authority.
- [x] Preserve fixed taxonomies, templates, views and two skill contracts.
- [x] Identify memory, root-vault, sync and task migration requirements.
- [ ] Obtain implementation approval for the reviewed design.
- [ ] Qualify files, views, sync, Linear and failure recovery.
- [ ] Complete approved implementation lifecycle and owner acceptance.
