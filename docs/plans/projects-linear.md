# Local projects, one Obsidian vault, and Linear tasks

Status: In progress
Issue: Not opened; proposal under review
Last updated: 2026-12-09

## Human section

### Design

Keep project knowledge as ordinary files that Puddles can read, grep, edit and
script. Open the main workspace root as one Obsidian vault for the owner's
browsing, editing and access across devices. Move project material out of
`memory/` into nested personal `projects/` folders or shared
`household/projects/` folders. Linear holds actionable work and current status.

```mermaid
flowchart TB
    subgraph V["One Obsidian vault at the workspace root"]
        P["household/projects/home/garden/"]
        D["household/projects/home/garden/plan.md<br/>Planting plan and research"]
        R["household/projects/food/recipes/"]
        C["household/projects/food/recipes/pasta.md<br/>Ingredients and method"]
        M["memory/<date>.md and MEMORY.md<br/>Personal memory"]
        P -->|contains| D
        R -->|contains| C
    end
    subgraph L["Linear"]
        LP["Project: Garden<br/>Status: Planned"]
        T["Task: Get planting supplies<br/>Status: Ready<br/>Priority: Medium"]
        LP -->|contains| T
    end
    LP -.->|supporting files| P
    T -.->|supporting document| D
```

#### Ownership of information

| Information | Authoritative home | How Puddles uses it |
|---|---|---|
| Personal preferences, people, habits, durable facts and lessons | Native memory: `USER.md`, `MEMORY.md`, dated `memory/` notes | Native recall and dreaming |
| Project briefs, research, decisions, recipes, asset records and trip plans | `projects/<group>/<project>/` or `household/projects/<group>/<project>/` | Direct file reads, `rg`, scripts and edits |
| Task scope, current status, priority, next action, waiting reason and next review | Linear | Current issue queries, updates and heartbeat pickup |
| Project navigation | Folders, filenames and links | Obsidian file explorer/search and direct file tools |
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

A folder wireframe shows the two scopes within the same vault:

```text
workspace/
├── .obsidian/
├── USER.md
├── MEMORY.md
├── memory/
├── projects/                       # personal
│   ├── travel/
│   │   ├── japan/
│   │   │   └── 2027/
│   │   │       ├── itinerary.md
│   │   │       └── attachments/
│   │   └── vegas/
│   │       └── 2026/
│   └── work/
│       └── career/
├── household/
│   ├── projects/                   # shared household knowledge
│   │   ├── home/
│   │   │   ├── garden/
│   │   │   │   └── plan.md
│   │   │   └── fence/
│   │   └── food/
│   │       ├── recipes/
│   │       └── meal-planning/
│   └── …                           # existing household files, unchanged
├── skills/
└── skill-context/
```

Use grouping folders such as travel, home and food, then a folder per distinct
activity, effort or coherent reference collection. Add a level when useful,
such as destination followed by trip year. Keep small projects shallow.
These are ordinary folders, not category/type fields or a fixed metadata schema.

Every document and attachment has one canonical home. Use descriptive lowercase
names separated by hyphens. An overview README.md is optional. References use the
full vault-relative path, including household/ where applicable. Moves require
repairing affected references, including those in Linear.

Personal work stays under projects/. Shared material belongs under
household/projects/, within the existing household workspace scope. Before
moving a personal document there, review its contents and separate private
details. Do not duplicate projects across scopes. The household folder grants no
access to personal files, memory or the owner's Linear team. Household file work
uses its existing scoped tools; main owns the proposed Linear integration.

Both trees remain part of the one owner vault. No nested household vault is
created. Household memory and operational files retain their existing homes.
Project files in either tree stay outside native memory indexing.

Linear drives commitments, execution and progress. Folder groups, project
folders and document edits do not create Linear projects or tasks. Linear
issues reference the supporting files they need.

#### Native memory stays native

Keep personal context, compact durable facts, preferences, people, experiences
and lessons in native memory. Preserve historical daily notes, generated
dreaming files, existing recall and the memory-derived wiki. A daily note can
remember a project event and link to its source. It is not a copy of the plan.

Do not add either project tree or the whole vault to either agent's native
memory indexing.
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

Obsidian reads local Markdown and picks up external file edits. Use its file
explorer, search and ordinary links to browse the same files. Puddles needs no
Obsidian API, CLI adapter or background export process for project work.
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
recovery copies and other agents' private/runtime folders out of owner-device
sync. Include selected household/projects/ content alongside personal projects
and memory. Exclude household siblings individually rather than excluding the
entire household/ parent. Owner sync does not share the whole vault with
household users. Obsidian view filters do not enforce sync exclusions or agent access.
[Selective sync](https://obsidian.md/help/sync/settings)

Owner edits and agent edits can conflict. Preserve conflict copies for review;
never silently overwrite changes or treat an unresolved merge as current task
authority. Verify file and attachment round trips, links and concurrent edits
on the owner's actual devices. Sync is not a backup, and installed plugins
alone do not prove a working remote connection.

#### Folder conventions and task views

The project-workspace skill keeps filing consistent: search before creating,
reuse the folder for the same activity, preserve human edits, and use clear
filenames and headings. Date records use YYYY-MM-DD. Recipes can use Ingredients
and Method; research can use Findings and Sources. No fixed document template
or project taxonomy is required.

Linear retains the workflow fields needed to manage work:

| Field | Convention |
|---|---|
| Issue status | Inbox, Ready, In progress, Waiting, Paused, Done, Cancelled; preserve system-managed Duplicate |
| Linear project status | Planned, In progress, Paused, Completed, Cancelled |
| Priority | Native No priority, Low, Medium, High, Urgent |
| Issue | Verb-led title; Outcome, Scope, Next action, Waiting, Next review, Last confirmed result, References |
| References | Relevant vault-relative file or folder paths; optional verified Obsidian deep links |

Bind workflow values to service IDs. Waiting reasons and next-review times stay
in the issue checkpoint, without introducing custom category or type labels.

| Linear view | Filter |
|---|---|
| What's pending? | Selected team; Inbox, Ready, In progress, Waiting, Paused; all projects and standalone issues |
| Ready to act | Ready or In progress, ordered by priority |
| Waiting | Waiting status |
| Due soon / Overdue | Pending issues due within seven calendar days / before today, using the configured timezone |

Use the same filters in agent summaries and handle pagination. Fetch issue
checkpoints for next actions, waiting reasons and next-review times. A
"waiting on me" summary reads those checkpoints; it is not a native filter over
prose. Paused work stays visible without becoming executable. Current progress
and pending queries come from Linear without scanning project folders.
[Linear custom views](https://linear.app/docs/custom-views)

#### How Linear and Obsidian connect

The default is a one-way, soft integration: Linear tasks and Linear projects
reference supporting files in either project tree. Linear drives work and progress.
The files hold plans, research, decisions and records. They need no backlinks
to Linear, task lists, issue IDs or mirrored status. Creating or editing a note
does not create or update a task.

Store a readable vault-relative reference such as
household/projects/home/garden/plan.md in the Linear issue. Puddles resolves it against the
configured workspace root. Add an Obsidian deep link as a convenience only after
verifying it in the owner's Linear clients. Obsidian supports
obsidian://open with encoded vault and file parameters; the receiving device
needs the named vault and file. Linear desktop, web and mobile acceptance of
that custom URI is not yet verified. The path remains usable for search even
if a client cannot open the link. Linear does not thereby gain access to the
local note contents. Renames require updating affected Linear references.
[Obsidian URI](https://obsidian.md/help/uri)

Stronger community integrations exist, but are not part of the baseline:

| Option | Advertised behavior | Fit |
|---|---|---|
| [Linear plugin](https://github.com/caseybecking/obsidian-linear-plugin) | Embeds and filters Linear issues in notes; desktop-only | Adds task views inside Obsidian, which this workflow does not need |
| [Linear Integration](https://github.com/casals/obsidian-linear-integration-plugin) | Creates and updates issues from notes, with bidirectional sync | Makes Obsidian another task-editing interface and adds sync behavior |

No first-party Obsidian connector was found in the checked
[Linear integration directory](https://linear.app/integrations).
These are documented plugin capabilities, not tested compatibility or reliability.
Do not install a plugin, add task mirroring or build a link relay for this
proposal. Qualify a stronger integration separately only if a concrete need
emerges beyond Linear referencing local files.

#### Preserve Tasks logic, replace its storage

Migrate the existing Markdown task tracking to Linear. Keep the existing Tasks
logic in AGENTS, HEARTBEAT and skills: capture, prioritization, pickup, waiting,
pausing, follow-up, retries, reply correlation and completion checks. Change
their task reads, searches and writes to use Linear issues and checkpoints.
This is a backing-store replacement, not a new task workflow.

Inventory the current .md task records and the maintained instructions that
read or update them before implementation. Map each active task's identity,
scope, state, next action, waiting reason, next review and confirmed outcomes
to Linear without changing its meaning. Preserve relevant history and links.
The proposed Linear status names are a representation to reconcile with the
existing logic, not permission to redesign that logic.

Verify equivalent behavior using the same task scenarios, then switch all
task readers and writers together. Stop updating the old Markdown tracker;
retain it only as migration/recovery history under existing retention rules.
Do not run two active backlogs. Preserve existing operational claims and action
receipts, and keep personal reminder alerts and shared shopping lists on their
existing paths.

#### Linear task tracking

Keep one selected workspace/team for the owner's ongoing Puddles work. Bootstrap
the workflow, issue template and views once. Use Inbox/Paused in
backlog, Ready in unstarted, In progress/Waiting in started, Done in completed,
and Cancelled in canceled. Verify supported native mappings. Inbox here is a
custom intake status, separate from Linear's notification inbox. Create a Linear
project when tasks need grouping; a local folder alone does not require one.
Standalone tasks can reference files across folders when relevant.

Keep the canonical task checkpoint in the issue: outcome, authorized scope,
next action, next review, waiting reason and last confirmed result. The actual
deadline is separate from the next pickup time. Reference relevant project files
from Linear, with no required reverse link. Use vault-relative paths plus verified
Obsidian deep links where supported; do not rely on a Mini-only absolute path.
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
| `project-workspace` | Find, read, create or update plans, research, recipes and references | Personal/shared placement, nested folders, names, direct file tools, attachments and references |
| `linear-tasks` | Capture, prioritize, resume, update or report commitments; heartbeat and pending queries | Workflow, issue checkpoints, file references, current queries, claims, retries, replies and Linear views |

Keep personal service IDs in private bindings and credentials in their existing
stores. Neither skill requires project metadata or reverse task links.
Proposed main `AGENTS.md` entries:

```markdown
- For project knowledge, use skills/project-workspace/SKILL.md. Work directly
  in projects/ for personal content and household/projects/ for shared content.
  Use file tools, rg and scripts. Follow its nested folder placement,
  naming and reference conventions. Personal context remains native memory.
- For actionable work and current status, use skills/linear-tasks/SKILL.md,
  including heartbeat pickup and "what's pending?". Follow its workflow and
  task-safety rules. Reference project files from Linear and use project-workspace
  for edits. Do not maintain a task mirror or require backlinks in project files.
  Personal alerts, shopping lists and calendar events retain their existing routes.
```

Replace obsolete Markdown storage references while preserving the existing
AGENTS and skill task logic.
Heartbeat and consolidation use the same skills. Validate touched files and
issues before and after writes. Use existing maintenance for bounded checks
of misplaced documents, broken references and Linear view definitions.
Preserve human edits and report ambiguous conflicts. No new maintenance daemon
or project service is needed.

#### Migration and rollback

1. Refresh the main inventory and classify source documents individually.
   Keep personal memory and skill-owned state in their proper locations.
2. Prepare nested folders and personal/shared destinations in a dry run.
   Review content before moving personal material into household/projects/. Record
   original paths, destination paths, content digests and links in a private manifest.
3. Pilot ordinary documents and attachments. Verify grep/script access and
   Obsidian navigation, then establish the root vault and validate owner-device sync.
4. Migrate the current Markdown task records and full histories into Linear.
   Reconcile any legacy Tasks reminders as well. Preserve closed status and
   confirmed actions; verify equivalent behavior before switching all task I/O.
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

**Approval: Production approved.** **Approval reference:** The owner's December 9,
2026 instruction in this chat: "approved, implement, ship it, and migrate the data".
Scope includes nested personal/household project folders, one root Obsidian vault,
native memory separation, Linear replacing Markdown task storage with existing
logic preserved, skills/routing, delivery and data migration. The follow-up
specifies that moving project documents out of memory is a one-off operation
after shipping, not a migration framework or a new CI stage. No core patch or
unrelated access expansion is approved.

Implementation is starting. Refresh source and task inventories, qualify Linear
and sync access, implement and validate the changes, then ship. Move project
documents after shipping with a source/destination record and content/link checks.
No live task or project migration has occurred yet.

## Agent section

### State

Production-approved implementation in this chat's registered paired Mini workspace.
The companion plan contains private project mappings and inventory evidence.
No runtime artifacts were built, no skills installed and no sync/account
settings changed.

### Scope and acceptance criteria

- Existing AGENTS/skill task behavior is preserved with Linear replacing .md
  tracking. One active task store after cutover, with equivalent behavior proven.

- One Obsidian vault rooted at main's workspace; no second vault for projects or memory.
- Project knowledge is directly readable and editable in nested personal projects/
  and shared household/projects/ folders.
- Native memory, dreaming and existing access scopes remain intact; root-vault
  setup does not add projects or other-agent data to memory indexing.
- Linear owns task status and follow-up; existing reminders/calendar routes remain.
- Folder conventions, project-workspace and linear-tasks skills, main AGENTS
  entries and Linear views agree; no required project schema or Bases views.
- Linear references supporting files; project files need no task backlinks or
  status mirror. Task creation and progress remain in Linear.
- Owner-device sync preserves edits, includes selected household project files,
  and excludes runtime state and other agents' private files;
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

Inventory existing Markdown task files and their AGENTS/skill readers and
writers. Map records to Linear, preserve semantics and history, verify parity,
then change all readers/writers together. Retire active .md task tracking.

After approval, author both skills and issue templates in maintained sources.
Prepare the project migration and root vault configuration with recording
fixtures. Qualify Linear auth, pagination, issue updates, workflow IDs and file
references. Verify optional deep links in actual clients without requiring
backlinks. Coordinate the local runtime-state location with its owning
workstream; do not invent another unsynced store.

Resolve the existing iCloud/Obsidian sync topology before changing any workspace
path. Configure exclusions before first root sync. Keep production mounts,
configuration, memory paths and owner-device references consistent if relocation
is required. Do not directly edit generated live skill mirrors.

### Validation

Future task validation compares existing and Linear-backed capture, pickup,
waiting, paused work, replies, retries and completion using equivalent fixtures.
Verify that no task instruction still writes an active Markdown backlog.

Documentation checks cover links, formatting, file mappings and consistency
between Human/Agent sections. No runtime CI or application build for this draft.

Future behavior checks cover file search and edits, folder placement, duplicate
project creation, broken references, attachment moves, one-way Linear references, memory
scope, owner/agent conflicts, sync exclusions, root-vault migration and rollback.
Linear checks cover pagination, pending/paused/terminal filters, stale status,
claims, exact reply routing, uncertain external outcomes and failed checkpoint
updates. Use external-write fixtures. Review skill prose and visual consistency
directly, not tests asserting wording or section order.

### Rollout and rollback

Use the feature lifecycle after implementation approval. Begin with a small
file/reference/sync pilot, then reconcile tasks and perform verified batches. Preserve
source and device changes for recovery. Restore only after reconciling later
writes and confirmed actions. Eligible cleanup uses existing ownership and
recovery rules.

### Review log

- 2026-12-02: Owner selected a root vault, local project folders and Linear.
- 2026-12-02: Retained ownership, project mappings and skill contracts;
  replaced hosted document integration with direct file operations and Obsidian.
- 2026-12-02: Checked official Obsidian file/Bases/sync and Linear view docs;
  actual owner-device sync remains unverified.

- 2026-12-02: Removed project taxonomy/schema and Bases requirements. Linear
  references local files without required backlinks. Reviewed community plugin
  options; no plugin or native click-through was qualified.

- 2026-12-09: Added nested groups, household/projects/ and a folder wireframe.
  Linear replaces Markdown task storage while preserving existing AGENTS and
  skill logic. No file migration, sharing change or runtime change performed.

### Checklist

- [x] Define local ownership, one-vault layout and Linear task authority.
- [x] Define folder conventions, Linear views and two skill contracts.
- [x] Identify memory, root-vault, sync and task migration requirements.
- [x] Obtain production approval, including implementation and data migration.
- [ ] Qualify files, views, sync, Linear and failure recovery.
- [ ] Complete approved implementation lifecycle and owner acceptance.
