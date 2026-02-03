# Feature Implementation Plan: Focus Editor on New Note

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Analysis:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Root Cause

React StrictMode double-mount breaks the ref-based focus mechanism in `useNoteSync.ts`. In dev mode:

1. First mount's `loadNote()` starts async IPC calls
2. StrictMode unmounts (cleanup: `isActive=false`)
3. StrictMode remounts, second `loadNote()` runs concurrently
4. First mount's IPC resolves → sets `loadedNoteIdRef.current = noteId`, calls `setLoadingState(false)` → triggers re-render
5. Focus effect runs → `shouldFocusAfterLoadRef.current` is false → **skips**
6. Second mount's IPC resolves → sets `shouldFocusAfterLoadRef.current = true`, calls `setLoadingState(false)` → **no-op** (already false) → **no re-render** → **focus effect never re-runs**

## Fix Strategy

Replaced the fragile refs + separate-effect + setTimeout approach with direct `editor.commands.focus('start')` calls inside `loadNote()`. This is resilient to StrictMode because focus is called in the same async flow as content setup, not in a separate effect that depends on state transitions.

## Tasks

- [x] 🟩 **Step 1: Write failing test for focus on new note**
  - [x] 🟩 Added 3 tests to existing `useNoteSync.test.ts`
  - [x] 🟩 Test: "should call focus('start') when isNewlyCreated on fresh load" (normal path)
  - [x] 🟩 Test: "should call focus('start') when isNewlyCreated and note already loaded" (StrictMode)
  - [x] 🟩 Test: "should call focus('start') when isNewlyCreated and note already loaded but Y.Doc empty" (StrictMode re-fetch)
  - [x] 🟩 All 3 tests failed with current code, passed after fix

- [x] 🟩 **Step 2: Fix focus mechanism in useNoteSync.ts**
  - [x] 🟩 Full load path: call `editor.commands.focus('start')` directly after `setContent`/`setHeading`
  - [x] 🟩 Already-loaded, Y.Doc has content: when `isNewlyCreated`, set up H1, call focus, call `onNoteLoaded()`
  - [x] 🟩 Already-loaded, Y.Doc empty re-fetch: when `isNewlyCreated`, set up H1, call focus, call `onNoteLoaded()`
  - [x] 🟩 Removed `shouldFocusAfterLoadRef` and `focusAttemptedRef` from interface, TipTapEditor, and tests
  - [x] 🟩 Removed separate focus effect (was lines 381-398)
  - [x] 🟩 Removed unused `isLoading` from `UseNoteSyncState` interface and all call sites

- [x] 🟩 **Step 3: Improve e2e test**
  - [x] 🟩 Added direct `document.activeElement` check to `new-note-focus.spec.ts`
  - [x] 🟩 Removed stale delay comments

- [x] 🟩 **Step 4: Run CI**
  - [x] 🟩 `pnpm format:check` — passed
  - [x] 🟩 `pnpm lint` — passed (0 errors; initial run caught unused `isLoading` variable, fixed)
  - [x] 🟩 `pnpm typecheck` — passed
  - [x] 🟩 `pnpm test` — 179 suites, 3088 passed, 0 failures
  - [x] 🟩 Code review: clean, no issues

## Deferred Items

- None

## Design Compliance

- No ADRs relevant to this UI behavior fix
- No storage/CRDT/sync/IPC protocol changes
- Change is confined to renderer-side editor focus logic
