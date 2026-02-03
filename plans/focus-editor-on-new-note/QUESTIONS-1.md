# Questions - Focus Editor on New Note

## Relevant Design Documents

- No ADRs directly relevant to this UI behavior (no storage/CRDT/sync/IPC changes needed)

## Current State Analysis

The codebase already has a focus mechanism:

1. **`useNoteSync.ts` (lines 271-274, 386-398)**: Sets `shouldFocusAfterLoadRef` when `isNewlyCreated` is true, then runs `editor.commands.focus('start')` with a 100ms setTimeout after loading completes.
2. **`TipTapEditor.tsx` (lines 152-155)**: Holds the `shouldFocusAfterLoadRef` and `focusAttemptedRef` refs.
3. **`new-note-focus.spec.ts`**: E2e test exists and passes.

## Root Cause

**React StrictMode double-mount breaks the focus mechanism.**

- `main.tsx:75` wraps `<App />` in `<React.StrictMode>`, which double-mounts components in dev mode.
- E2e tests run the **production build** (`dist-electron/main/index.js`), where StrictMode double-mount is disabled — so the test passes.
- In dev mode (`pnpm dev`), the sequence is:
  1. First mount: `loadNote()` starts async IPC calls
  2. StrictMode unmounts (cleanup: `isActive=false`)
  3. StrictMode remounts: `loadNote()` runs again
  4. First mount's IPC resolves → sets `loadedNoteIdRef.current = noteId`, but `isActive=false` → returns without setting focus refs
  5. Second mount's `loadNote()` → sees `loadedNoteIdRef.current === noteId` → takes "already loaded" shortcut → **never enters `isNewlyCreated` block** → **never sets `shouldFocusAfterLoadRef`**
  6. Focus effect has nothing to act on → **focus never happens**

## Answers to Questions

1. **Focus is broken** — confirmed by user. The editor does not get focus when creating a new note, but the user can manually focus it.
2. **E2e test exists and passes** — the file is still there; it passes because it tests the production build.

## Website Documentation Check

This is a bug fix for existing behavior. No website documentation changes needed.
