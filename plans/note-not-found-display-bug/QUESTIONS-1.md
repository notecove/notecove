# Questions - Phase 1

## Root Cause Identified

I've analyzed the codebase and identified the root cause of the bug:

**The Problem:**

- The `getActiveNotes()` method in `note-repository.ts` (lines 109-129) filters out **any note that is also a task**
- The SQL query: `LEFT JOIN tasks ON tasks.note_id = notes.id WHERE notes.deleted = 0 AND tasks.note_id IS NULL`
- The condition `tasks.note_id IS NULL` means "exclude notes that have a corresponding entry in the tasks table"

**The Bug Flow:**

1. You create an inter-note link to a note: `[[note-abc123]]`
2. That note exists in the database and is NOT deleted
3. However, that note is ALSO a task (has a row in the `tasks` table)
4. When rendering the link, the system calls `searchNotesForAutocomplete()` → `getActiveNotes()`
5. `getActiveNotes()` EXCLUDES the note because `tasks.note_id IS NOT NULL`
6. The note ID is not found in the returned list
7. System marks it as `[[[Note not found]]]` with strikethrough

**The note exists in the database, but is filtered out by the query.**

## Questions for Clarification

### 1. Design Intent: Should inter-note links resolve to task notes?

**Context:** Currently, `getActiveNotes()` intentionally filters out notes that are tasks. This seems to be a design decision to treat tasks and regular notes differently in certain contexts.

**Question:** When resolving inter-note links, should we:

- **Option A:** Show task notes as valid links (they exist, so the link should work)
- **Option B:** Show task notes as "not found" because they're conceptually different entities
- **Option C:** Show a different indicator like `[[[Task]]]` instead of `[[[Note not found]]]`

**My recommendation:** Option A - if a note exists and can be linked to, the link should resolve, regardless of whether it's also a task. Users expect `[[noteId]]` syntax to work for any note that exists.

### 2. Fix Approach: Which method to change?

**Option A - Change `getActiveNotes()`:**

- Remove the `tasks.note_id IS NULL` filter entirely
- **Pros:** Simplest fix, makes `getActiveNotes()` truly return "all active notes"
- **Cons:** May affect other parts of the codebase that rely on this filtering behavior

**Option B - Create a new method:**

- Add a new method like `getAllActiveNotesIncludingTasks()` specifically for link resolution
- **Pros:** Preserves existing behavior, surgical fix
- **Cons:** Code duplication, more methods to maintain

**Option C - Add a parameter to `getActiveNotes()`:**

- Add `includeTasks?: boolean` parameter, defaulting to current behavior
- **Pros:** Flexible, backward compatible
- **Cons:** More complex API

**My recommendation:** First, let me check if other code depends on the current filtering behavior. If not many places use it, Option A is cleanest. Otherwise, Option C provides flexibility.

### 3. Cache Invalidation

**Question:** When we fix this, should we:

- Add logic to clear the broken link cache when a note becomes a task or vice versa?
- Or rely on existing cache clear mechanisms?

**Context:** The `brokenLinkCache` is module-level and persists until app restart or explicit clear. If a note transitions from regular note to task (or vice versa), links to it might not update until restart.

### 4. Should I audit other usages of `getActiveNotes()`?

**Question:** Should I check all places that call `getActiveNotes()` to see if they actually want to exclude tasks, or if they're also affected by this bug?

**My recommendation:** Yes, as part of the fix, I should audit usage to ensure we're not introducing regressions.

## Historical Context

**Important Discovery:**

- In Phase 5 of the separate-task-storage plan (commit `596e1a19`), the task filters WERE removed from all note queries
- However, in commit `4c0868f0` (2026-01-13), they were **deliberately added back** to fix e2e test regressions
- The commit message states: "fix: resolve e2e test regressions from Base32 IDs and sharding changes"
- The intent seems to be to keep tasks out of the note list UI, but this also broke inter-note link resolution

**Current State:**

- Tasks are stored separately in `tasks/` directory (not in `notes/` directory)
- Tasks have their own CRDT files and activity logs
- The database still has a `tasks` table with a `note_id` foreign key to `notes` table
- **But:** Inter-note links use `[[noteId]]` syntax and need to resolve to ANY note, including task notes

## Usage Analysis

`getActiveNotes()` is only called in one place:

- `misc-handlers.ts:181` - for `searchNotesForAutocomplete` handler
- This is used by the inter-note link extension to resolve note titles

The existing tests in `database.test.ts:113` verify that `getActiveNotes()` excludes deleted notes, but don't test task exclusion behavior (the test doesn't create any tasks).

## Next Steps

Once you answer these questions, I'll:

1. Create a comprehensive plan
2. Write failing tests that reproduce the bug
3. Implement the fix based on your guidance
4. Verify no regressions (especially those e2e tests that were fixed in commit `4c0868f0`)
5. Run full CI before committing
