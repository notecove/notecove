# Questions - Round 4: Project Deletion & Final Confirmation

## Project Deletion Semantics

### Q1: What Does Deleting a Project Mean?

You asked for suggestions. Here are the options:

**Option A: Soft delete (archive)**

- Project is marked as deleted/archived
- Tasks remain in the system, still reference the project
- Project can be restored
- Slug prefix remains reserved (can't reuse `PROJ`)
- Views filter out archived projects by default

**Option B: Orphan tasks**

- Project is deleted
- Tasks remain but become "projectless" (if we allow that) or move to a default project
- Slug prefix becomes available for reuse (risky - could confuse historical references)

**Option C: Cascade delete**

- Project is deleted
- All tasks in that project are also deleted (soft or hard)
- Most destructive, requires confirmation

**Option D: Block deletion**

- Project cannot be deleted while it has tasks
- User must manually move/delete all tasks first
- Safest, but potentially annoying

**My recommendation: Option A (soft delete/archive)**

Reasons:

1. Non-destructive - tasks and history preserved
2. Slug prefix stays reserved, avoiding confusion
3. Can restore if deletion was accidental
4. Consistent with how notes handle deletion (soft delete)
5. Archives can be purged later if user wants

Does this work for you, or do you prefer a different approach?

Agree.

## Summary of Understood Requirements

Before I create the plan, let me confirm I have everything right:

### Core Task Model

- Tasks are a special note type (discriminator field in metadata)
- Stored in `{SD}/notes/` alongside regular notes
- Fields: project, id, title, description (CRDT), priority (1-5), type (bug/feature/chore), state, color, parent task, discovered from (list), blocks (list)
- States: TRIAGE, SCHEDULED, IN_PROGRESS, VALIDATING, DONE, WONT_DO
- JIRA-style slugs: `projslug-abc:defghijk` (colon separator, min 3 char unique prefix)

### Projects

- First-class entities stored in `{SD}/projects/{projectId}/` with CRDT
- Have: name (changeable), slug prefix (immutable, lowercase, max 10 chars, no hyphens)
- Each project has a default folder (can't delete folder while it's default)
- Projects can be deleted (soft delete/archive recommended)
- Kanban boards are per-project, user-configurable columns

### Task Relationships

- Single parent only (tree structure)
- Completing all children auto-completes parent (cascades to grandparents)
- "Discovered from" and "blocks" are lists of task references
  XX edited below from displayed -> discovered
- Circular blocking: prevent when possible, surface when discovered

### CLI

- Command structure: `notecove task <command>` (general CLI with subcommands)
- Operations: full CRUD, list/search/filter, status changes, comments
- `ready` command: shows tasks not in terminal state without uncompleted blockers
- Discovers profile via `.notecove` file in parent directory chain
- Auth: shared secret in `.notecove`, approved via Notecove app UI
- Later phases: document/folder manipulation with folder access control

### Views

- Kanban boards (state-based or custom columns)
- Folder views (task cards look different from note cards)
  XX deferred to later phase, but still in this plan you're creating
- Virtual folders / advanced filtering: deferred to later phase

### Comments

- Reuse existing comment system, default to document-level
- Displayed in dedicated section below task description

### Platforms

- Desktop, iOS, CLI (all three)

### Colors

- Predefined palette (8-12 colors)
- Single background color per task card

### Website

- New top-level feature page for task tracking
- Platforms: Desktop and iOS

### Deferred Features

XX deferred to later phase, but still in this plan you're creating

- New attachment types (PDFs, video, etc.) - later phase
- Virtual folders / sortable views - later phase
- Full document/folder CLI access - later phase (but still in this plan)
- Calendar view - not this plan
- Stickers - not this plan

---

Is this summary accurate? If yes, say "continue" and I'll create the plan (Phase 2).

If anything is wrong or missing, please let me know.
