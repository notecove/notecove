# Feature Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md) | [QUESTIONS-2.md](./QUESTIONS-2.md)

## Summary

Three bugs being fixed:

1. **Bug 1**: Notes with `→` in their titles can't link to headings — `parseAutocompleteQuery` uses `indexOf("→")` instead of `lastIndexOf("→")`
2. **Bug 2a**: Single-clicking a note link in a task description does nothing — `TaskDetailPanel` doesn't pass `onNavigateToNote` to `TipTapEditor`
3. **Bug 2b**: Double-clicking a note link in a task opens the wrong note — saved-note restoration in `App.tsx` overwrites the URL param noteId in minimal windows

## Tasks

- [x] 🟩 **Step 1: Write failing tests for `parseAutocompleteQuery` with `→` in note titles**
  - [x] 🟩 Export `setPendingNoteSelection` test helper from desktop `InterNoteLink.ts`
  - [x] 🟩 Add 4 tests: normal pending heading, `→` in title, multiple `→` in title, empty heading query with `→` in title
  - [x] 🟩 Verified tests fail with `indexOf` (3 failures as expected, 1 passes since it has no `→` in title)

- [x] 🟩 **Step 2: Fix `parseAutocompleteQuery` — change `indexOf` to `lastIndexOf`**
  - [x] 🟩 Fixed in `packages/shared/src/editor/extensions/inter-note-link.ts`
  - [x] 🟩 Fixed in `packages/desktop/src/renderer/src/components/EditorPanel/extensions/InterNoteLink.ts`
  - [x] 🟩 Fixed in `packages/shared/src/ios-editor/extensions/link-autocomplete.ts`
  - [x] 🟩 All tests pass

- [x] 🟩 **Step 3: Fix single-click note link navigation in tasks**
  - [x] 🟩 Added `onNavigateToNote` prop to `TaskDetailPanel` interface and passed through to `TipTapEditor`
  - [x] 🟩 In `App.tsx`: pass `handleNavigateToNote` to `TaskDetailPanel` (navigates to note in same pane)
  - [x] 🟩 In `ProjectWindow.tsx`: pass callback that opens note in new minimal window

- [x] 🟩 **Step 4: Fix double-click note link opening wrong note in minimal windows**
  - [x] 🟩 Added `IS_MINIMAL_WINDOW` module-level constant (same pattern as `IS_PROJECT_WINDOW`)
  - [x] 🟩 Added `IS_MINIMAL_WINDOW` guard to saved-note restoration effect

- [x] 🟩 **Step 5: Run targeted tests, verify, update plan**
  - [x] 🟩 InterNoteLink unit tests: all pass (61/61)
  - [x] 🟩 Shared package tests: all pass

## Design Compliance

- **ADR/testing/unit-tests.md**: TDD followed — failing tests written before fix
- **No storage/CRDT/sync ADRs applicable** — UI/editor bugs only

## Deferred Items

None
