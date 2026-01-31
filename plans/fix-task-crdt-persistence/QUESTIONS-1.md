# Phase 1 Questions - Task CRDT Persistence Issues

## Executive Summary

I've analyzed the codebase and identified **critical issues** with task attribute persistence in the CRDT system across all platforms (desktop, iOS, CLI).

### Problems Identified

1. **Desktop: CRDT metadata not updated on task changes**
   - When tasks are updated via `taskRepo.updateTask()`, only the SQL database is modified
   - The CRDT metadata (stored in `doc.getMap('metadata')`) is **never updated**
   - This means task attributes like `stateId`, `typeId`, `priority`, `color`, `parentTaskId` don't sync between instances
   - Location: `packages/desktop/src/main/database/task-repository.ts:287-397`

2. **Missing `description` field**
   - Current task model doesn't separate `title` from `description`
   - `title` is stored as the first heading in the CRDT content
   - There's no dedicated field for task description/body content
   - This matches your observation: "title and the description are not separate fields"

3. **Console error: `Cannot read properties of undefined (reading 'id')`**
   - Error occurs in `useTasks.ts:229` when processing task updates
   - Likely caused by receiving incomplete task data from IPC due to missing CRDT fields
   - The window going blank is a React error boundary catching this

4. **No task deletion UI**
   - Confirmed: No UI in desktop or iOS to delete tasks
   - Soft delete exists in DB (`deleted` flag) but no user-facing way to trigger it
   - CLI has `task delete` command, but it's not exposed in GUIs

## Questions for You

### 1. Task Description Field

You specified that tasks should have separate `title` and `description` fields. How should we implement this?

**Option A:** Store description in CRDT content (like a note body)

- Title: First heading in `content` XML fragment
- Description: Remaining content after title
- Pros: Uses existing editor infrastructure
- Cons: Requires desktop UI changes to edit description

**Option B:** Store description as metadata

- Add `description` field to `metadata` Y.Map alongside other task fields
- Pros: Simple, clean separation
- Cons: Plain text only (no rich formatting)

**Recommendation:** Option B for now (matches CLI `--content` parameter), can evolve to Option A later if rich formatting is needed.

description in the editor is edited with tiptap, so A

### 2. Task Storage Format

The task attributes to persist in CRDT are:

- ✅ **taskId** (stored as note `id`)
- ❓ **title** (currently in content XML, should it also be in metadata for easier access?)
- ❓ **description** (new field - see Question 1)
- ❌ **slug** (derived - you correctly noted it shouldn't be stored)
- ✅ **project** (stored as `projectId` in metadata)
- ✅ **state** (stored as `stateId` in metadata)
- ✅ **type** (stored as `typeId` in metadata)
- ✅ **priority** (stored as `priority` in metadata)
- ✅ **color** (stored as `color` in metadata)
- ✅ **parent** (stored as `parentTaskId` in metadata)
- ❓ **block** (relationships - see Question 3)
- ❓ **discovered from** (relationships - see Question 3)
- ❓ **comments** (list - see Question 4)

**Question:** Should `title` be duplicated in metadata for fast access, or keep it only in content?

Given description is the content, I'm confused here. See the question at the bottom of this file.

### 3. Relationship Storage

Currently, relationships (`blocks`, `discovered_from`) are stored in:

- **Desktop:** Separate SQL `task_relationships` table
- **iOS:** Has extractTaskMetadata looking for `relationships` Y.Map in CRDT (lines 1801-1811 in ios-bridge.ts)
- **Mismatch:** Desktop doesn't write relationships to CRDT

**Question:** Should relationship be stored in the CRDT or only in SQL?

**Option A:** Store in CRDT `relationships` Y.Map

- Enables cross-instance sync without separate activity log
- Matches what iOS bridge expects
- Simpler consistency model

**Option B:** Keep in SQL only, sync via activity log

- Current desktop implementation
- Requires additional sync infrastructure
- Relationships handled separately from task metadata

**Recommendation:** Option A - store in CRDT for consistency with iOS expectations

A

### 4. Comments Storage

You listed `comments (a list)` as a task attribute. Currently:

- Comments are stored in the CRDT as a separate Y.Map ('comments')
- They're note-level, not task-specific
- Comments include threads, replies, and reactions

**Question:** Do you want task-specific comments, or are the existing note-level comments sufficient?

Note-level? idK what that means in this context. What I see in the ui looks decent enough.

### 5. Task Deletion UI

**Question:** Where should task deletion UI be added?

- Desktop: Task detail panel? Context menu? Both?
  both
- iOS: Swipe-to-delete? Detail view button?
  yes!
- Should deletion be:
  - Soft delete (set `deleted` flag)?
  - Hard delete (remove from database)?
  - Move to trash folder?

Move to recently deleted, like tasks. Empty trash on recently deleted should permanently delete tasks as well.

### 6. Fix Strategy

Given the scope of issues, I recommend:

**Phase A:** Fix CRDT metadata persistence (critical bug)

- Update desktop `updateTask()` to write to CRDT metadata
- Add description field
- Fix relationship storage
- Add tests for cross-instance sync

**Phase B:** Add deletion UI

- Desktop and iOS task deletion
- Proper cleanup of relationships

**Question:** Does this phasing make sense, or do you want deletion included in Phase A?

makes sense

### 7. Data Migration

Existing tasks have incomplete CRDT metadata. When we fix this:

**Option A:** Migrate all existing tasks

- Read from SQL, write to CRDT
- Ensures consistency
- Takes time, one-off operation

**Option B:** Lazy migration

- Fix metadata when tasks are next edited
- Faster deployment
- Temporary inconsistency

**Option C:** Require users to delete and recreate broken tasks

- Simplest code-wise
- Bad UX for existing users

**Recommendation:** Option A - one-time migration script

C -- I'm the only existing user and there are maybe 3 tasks that I care about and can manage myself.

## Additional Findings

### iOS Implementation

The iOS bridge already expects task metadata in the CRDT:

- `extractTaskMetadata()` reads from `metadata` Y.Map
- `CRDTManager+Tasks.swift` loads/saves task CRDTs correctly
- iOS should work correctly once desktop writes the metadata

### CLI Implementation

The CLI uses the desktop's API:

- `cli/src/commands/task/create.ts` calls `client.createTask()`
- Should work once desktop is fixed
- Has `--content` parameter for description (matches Option B above)

### Test Coverage

Need to add tests for:

- Cross-instance task metadata sync
- Task updates persisting to CRDT
- Relationship sync
- Description field

## Next Steps

Please answer the questions above so I can proceed to Phase 2 (Plan Creation).

What is the full task structure in the yjs doc that represents it?
