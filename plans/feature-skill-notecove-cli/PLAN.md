# Feature: Rewrite /feature skill to use Notecove CLI

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Plan Critique Notes

- **Ordering**: Steps 1-2 (CLI `--json` flags) must come before Step 3 (skill rewrite) since the skill depends on JSON output to extract task IDs
- **Folder idempotency**: Setup must check if `Claude` folder already exists before creating it (handles repeated `/feature` runs)
- **Note/task ID tracking**: The skill must instruct Claude to save note and task IDs after creation so they can be referenced later (editing notes, linking tasks)
- **No ADRs apply**: This is an internal tooling change to a Claude Code skill definition

## Tasks

### Step 1: Add `--json` flag to `task create` CLI command

- [x] 🟩 **1a.** Write failing tests for `--json` output on `task create`
- [x] 🟩 **1b.** Implement `--json` flag on `task create` (also refactored to factory function `createCreateCommand`)
- [x] 🟩 **1c.** Verify tests pass
- [x] 🟩 **1d.** Update PLAN.md

### Step 2: Add `--json` flag to `task change` CLI command

- [x] 🟩 **2a.** Write failing tests for `--json` output on `task change`
- [x] 🟩 **2b.** Implement `--json` flag on `task change` (also refactored to factory function `createChangeCommand`)
- [x] 🟩 **2c.** Verify tests pass
- [x] 🟩 **2d.** Update PLAN.md

### Step 3: Create new `.claude/commands/feature-nc.md` skill

- [x] 🟩 **3a.** Write the Setup section (Notecove folder creation, prompt note, top-level task)
- [x] 🟩 **3b.** Write Phase 1 (Questions as notes)
- [x] 🟩 **3c.** Write Phase 2 (Plan as tasks + Plan note with `[[T:taskId|Title]]` links)
- [x] 🟩 **3d.** Write Phase 3 (Plan critique editing notes)
- [x] 🟩 **3e.** Write Phase 4 (Implementation with task state updates)
- [x] 🟩 **3f.** Review for consistency and completeness
- [x] 🟩 **3g.** Update PLAN.md with final status

**Deviation from plan:** Created as a new skill `feature-nc.md` rather than overwriting the existing `feature.md`, per user request.

## Deferred Items

(Items moved here only with user approval)

- None
