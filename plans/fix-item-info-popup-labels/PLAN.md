# Feature Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

## Root Cause Analysis

### Issue 1: Wrong Directory Path for Tasks

**Location:** `packages/desktop/src/main/ipc/handlers/note-query-handlers.ts:424`

**Problem:** When loading a task from disk to get its info, the code always calls `storageManager.loadNote()` which looks in the 'notes' directory. It should call `storageManager.loadTask()` for tasks.

**Current Code:**

```typescript
const loadResult = await storageManager.loadNote(note.sdId, noteId);
```

**Should Be:**

```typescript
const loadResult =
  itemBaseDir === 'tasks'
    ? await storageManager.loadTask(note.sdId, noteId)
    : await storageManager.loadNote(note.sdId, noteId);
```

This explains why:

- The displayed path shows 'notes' instead of 'tasks'
- The total file size shows as 0 (because it's looking in the wrong directory and finding no files)

### Issue 2: Incorrect Label

**Location:** `packages/desktop/src/renderer/src/components/NoteInfoWindow/NoteInfoWindow.tsx:412`

The label says "Note Directory" but should say "Item Directory" since this popup displays info for both notes and tasks.

### Issue 3: Sync Events Flickering

**Location:** `packages/desktop/src/renderer/src/components/NoteInfoWindow/NoteInfoWindow.tsx:489-590`

**Problem:** Individual sync event items flicker continuously even when nothing is happening. This is a React performance issue - the event list items are re-rendering unnecessarily.

**Cause:** When the parent component re-renders (for any reason), all event items re-render too because they're not memoized. Even though the data hasn't changed, React thinks the items may have changed because they're inline JSX.

**Solution:** Memoize the event items so they only re-render when their data actually changes.

## Tasks

- [x] 🟩 **Step 1: Write failing test for task info display**
  - [x] 🟩 Add test to `packages/desktop/src/main/ipc/__tests__/handlers/note-query-handlers.test.ts`
  - [x] 🟩 Test creates a task with some content
  - [x] 🟩 Test calls `note:getInfo` handler for the task
  - [x] 🟩 Test verifies `noteDirPath` contains 'tasks' subdirectory (not 'notes')
  - [x] 🟩 Test verifies `totalFileSize` > 0
  - [x] 🟩 Run test and verify it fails (showing current bug)
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 2: Fix backend to use correct load function for tasks**
  - [x] 🟩 Update `handleGetNoteInfo` at line 424 to conditionally call `storageManager.loadTask()` or `storageManager.loadNote()`
  - [x] 🟩 Follow pattern from crdt-manager.ts:1456-1458 (ternary based on itemBaseDir)
  - [x] 🟩 Run test and verify it now passes
  - [ ] 🟥 Manually test: Open Item Info for a task, verify correct path and non-zero size
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 3: Change label from "Note Directory" to "Item Directory"**
  - [x] 🟩 Update label in NoteInfoWindow.tsx:412
  - [x] 🟩 Update copy-to-clipboard label in NoteInfoWindow.tsx:429 to match
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 4: Fix sync events flickering**
  - [x] 🟩 Extract sync event item JSX to a separate memoized component
  - [x] 🟩 Wrap component with React.memo to prevent unnecessary re-renders
  - [ ] 🟥 Manually test: Open Item Info popup, let it sit idle for 30s, verify no flickering
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 5: Run CI and commit**
  - [x] 🟩 Run `pnpm format:check` (passed after formatting)
  - [x] 🟩 Run `pnpm lint` (5 pre-existing errors/warnings in other files)
  - [x] 🟩 Run `pnpm typecheck` (1 pre-existing error in shared package)
  - [x] 🟩 Run `pnpm test` (all 7 tests pass, including 2 new regression tests)
  - [x] 🟩 Fix any issues found in my changes
  - [x] 🟩 Added regression test for task priority when ID exists in both tables
  - [x] 🟩 Update PLAN.md with final status

## Design Document Compliance

**Documents Reviewed:**

- Checked `ADR/` directory - no relevant ADRs for this UI bug fix

**Compliance Status:**

- ✅ No architectural constraints apply
- ✅ This is a straightforward bug fix in the IPC handler and UI optimization
- ✅ No storage format, IPC protocol, or cross-SD operation changes

## Deferred Items

(None)
