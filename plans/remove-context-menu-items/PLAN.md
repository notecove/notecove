# Feature Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

Remove "Note Info" and "New Note" menu items from the note card context menu, including all related dead code (handlers, props, mocks, tests).

## Tasks

- [x] 🟩 **Step 1: Remove context menu items and related code (coordinated change)**

  _Note: Steps 1a-1c must be done together before typecheck will pass._
  - [x] 🟩 **1a: NotesListPanelContextMenus.tsx**
    - [x] 🟩 Remove "New Note" MenuItem
    - [x] 🟩 Remove "Note Info" MenuItem
    - [x] 🟩 Remove `onNewNote` and `onNoteInfo` from props interface
    - [x] 🟩 Remove `onNewNote` and `onNoteInfo` from component destructuring
    - [x] 🟩 `isElectron` import kept - still needed for Export functionality

  - [x] 🟩 **1b: NotesListPanel.tsx**
    - [x] 🟩 Remove `handleNewNoteFromMenu` function
    - [x] 🟩 Remove `onNewNote` and `onNoteInfo` props from `<NoteContextMenu>` usage

  - [x] 🟩 **1c: useNoteContextMenu.ts**
    - [x] 🟩 Remove `handleNoteInfoFromMenu` function
    - [x] 🟩 Remove `handleNoteInfoFromMenu` from return object

  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Update test mocks**
  - [x] 🟩 N/A - The `menu.onNewNote` and `menu.onNoteInfo` mocks are for the **application menu** (File > New Note, View > Note Info), not the context menu. These should remain unchanged.
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Update E2E tests**
  - [x] 🟩 Delete `should have "New Note" option in context menu` test
  - [x] 🟩 Delete `should create new note from context menu` test
  - [x] 🟩 E2E tests pass (15 passed)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4: Run CI and verify**
  - [x] 🟩 Run `pnpm format:check` - passed
  - [x] 🟩 Run `pnpm lint` - passed
  - [x] 🟩 Run `pnpm typecheck` - passed
  - [x] 🟩 Run `pnpm test` - passed (3244 tests)
  - [x] 🟩 Update PLAN.md and VERIFICATION.md

## Deferred Items

None

## Design Compliance

No ADRs are relevant to this UI-only change.
