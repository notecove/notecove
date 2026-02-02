# Feature Implementation Plan: Search Clear on Folder Click & Search Preservation

**Overall Progress:** `80%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

Two related fixes:

1. **Find Note (⇧⌘F) should clear existing search** — currently only focuses the input
2. **Note/task events during active search should re-run the search** — currently `fetchNotes()` is called, which sets `isSearching = false` and replaces search results with folder contents

Folder-click-clears-search is already working (confirmed by user).

## Tasks

- [x] 🟩 **Step 1: Write tests for "Find Note" clearing search**
  - [x] 🟩 Add test: dispatching `notecove:clearAndFocusSearch` event clears `searchQuery` and `isSearching`, then focuses input
  - [x] 🟩 Add test: when no search is active, event just focuses the input (no-op on state)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Implement "Find Note" clearing search**
  - [x] 🟩 In `NotesListPanel.tsx`: add event listener for `notecove:clearAndFocusSearch` that clears search and focuses the search input
  - [x] 🟩 In `App.tsx` keyboard handler (⇧⌘F): replace direct DOM focus with dispatching `notecove:clearAndFocusSearch`
  - [x] 🟩 In `App.tsx` menu:find handler: replace direct DOM focus with dispatching `notecove:clearAndFocusSearch`
  - [x] 🟩 In `menu.ts`: change "Find Note" accelerator from `CmdOrCtrl+Alt+F` to `CmdOrCtrl+Shift+F`
  - [x] 🟩 Verify tests pass
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Write tests for search preservation during note events**
  - [x] 🟩 Add test: when `isSearching` is true and `note:created` fires, `performSearch` (via `searchUnified`) is called instead of `note.list`
  - [x] 🟩 Add test: when `isSearching` is true and `note:deleted` fires, note is optimistically removed from search results (no fetchNotes call)
  - [x] 🟩 Add test: when `isSearching` is true and `note:externalUpdate` fires, search is re-run
  - [x] 🟩 Add test: when `isSearching` is true and `note:moved` fires, search is re-run (note NOT removed from list)
  - [x] 🟩 Add test: when `isSearching` is true and `note:titleUpdated` fires, search is re-run (debounced)
  - [x] 🟩 Add test: when `isSearching` is false, events behave as before (regression)
  - [x] 🟩 Add test: when `isSearching` is true and `note:restored` fires, search is re-run
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4: Implement search preservation during note events**
  - [x] 🟩 Add `isSearchingRef` and `searchQueryRef` refs (kept in sync via useEffect) to avoid adding deps to the event-listener useEffect
  - [x] 🟩 Add `reSearchTimeoutRef` for debouncing search re-runs from frequent events (`titleUpdated`)
  - [x] 🟩 Add helper `reSearchIfActive()` that checks `isSearchingRef` + non-empty query before calling `performSearch`
  - [x] 🟩 Update `onCreated` handler: if searching, call `reSearchIfActive()` instead of `fetchNotes`
  - [x] 🟩 Update `onDeleted` handler: if searching, optimistically remove note from list only
  - [x] 🟩 Update `onRestored` handler: if searching, call `reSearchIfActive()` instead of `fetchNotes`
  - [x] 🟩 Update `onExternalUpdate` handler: if searching, call `reSearchIfActive()` instead of `fetchNotes`
  - [x] 🟩 Update `onMoved` handler: if searching, call `reSearchIfActive()` (do NOT optimistically remove — search is global, not folder-scoped)
  - [x] 🟩 Update `onTitleUpdated` handler: if searching, debounced `reSearchIfActive()` (in addition to optimistic title update)
  - [x] 🟩 `onModifiedUpdated` handler: no change needed (already optimistic-only, doesn't call fetchNotes)
  - [x] 🟩 `onPinned` handler: no change needed (already optimistic-only, doesn't call fetchNotes)
  - [x] 🟩 `onPermanentDeleted` handler: no change needed (already optimistic removal only)
  - [x] 🟩 Cleanup `reSearchTimeoutRef` in the event-listener useEffect cleanup
  - [x] 🟩 Verify tests pass
  - [x] 🟩 Update PLAN.md

- [ ] 🟨 **Step 5: Run CI and code review**
  - [ ] 🟥 Run full CI suite (`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`)
  - [ ] 🟥 Self code review
  - [ ] 🟥 Fix any issues found
  - [ ] 🟥 Re-run CI if fixes were needed
  - [ ] 🟥 Update PLAN.md with final status

## Deferred Items

None

## Critique Notes (Phase 3)

1. **Menu accelerator overlap**: After changing to `CmdOrCtrl+Shift+F`, in Electron the menu accelerator takes priority and the keydown event won't reach the renderer. The keyboard handler becomes a browser-mode fallback. Both dispatch the same custom event, so double-fire is harmless (second is a no-op).

2. **Empty query guard**: `reSearchIfActive()` must check `searchQueryRef.current.trim()` is non-empty before calling `performSearch`. Otherwise events during a "clearing" state could trigger an empty search.

3. **`onDeleted` simplified**: Originally planned optimistic removal + re-search. Simplified to optimistic removal only — the deleted note won't appear in search results anyway, and re-searching just to confirm absence is wasteful.

4. **Handlers that already work during search**: `onTitleUpdated`, `onModifiedUpdated`, `onPinned`, `onPermanentDeleted` — these do optimistic updates only (no `fetchNotes` call), so they don't break search. Only `onTitleUpdated` needs a debounced re-search since a title change could affect search matching.

5. **Debounce timing**: Using 500ms for event-triggered re-search (vs 300ms for user typing). This avoids hammering the search index during rapid edits.

## Design Compliance

- No ADRs are relevant (pure UI state management, no storage/sync/IPC protocol changes)
- No new IPC channels added — uses existing `searchUnified` and custom DOM events
- Follows existing patterns: custom DOM events (same as `notecove:searchNotes`), refs for closure stability (same as `resortTimeoutRef`)
