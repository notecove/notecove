# Phase 4 — God File: App.tsx (ARCH-3)

**Progress:** `100%`

Decompose `packages/desktop/src/renderer/src/App.tsx` (1,663 lines, 58 state variables) into focused hooks.

## Results

| Hook                 | File                          | What it manages                                                     | Lines |
| -------------------- | ----------------------------- | ------------------------------------------------------------------- | ----- |
| `useProgressDialogs` | `hooks/useProgressDialogs.ts` | SD init, shutdown, reindex progress                                 | ~80   |
| `useThemeMode`       | `hooks/useThemeMode.ts`       | Theme persistence, cross-window broadcast sync                      | ~80   |
| `useWindowMode`      | `hooks/useWindowMode.ts`      | 16 window mode states, URL param parsing, module constants          | ~195  |
| `useAppMetadata`     | `hooks/useAppMetadata.ts`     | App title info, note title, note metadata, title updates            | ~130  |
| `usePanelLayout`     | `hooks/usePanelLayout.ts`     | 9 panel states, 8 save/load effects, layout handlers, derived state | ~235  |
| `useSelectionState`  | `hooks/useSelectionState.ts`  | Selection, folders, SD tracking, deletion handlers, refs, callbacks | ~320  |
| `useDialogState`     | `hooks/useDialogState.ts`     | Settings/feature flags/CLI dialogs, CLI auth lifecycle              | ~70   |
| `useMenuHandlers`    | `hooks/useMenuHandlers.ts`    | All menu commands, keyboard shortcuts                               | ~280  |

**App.tsx:** 1,663 → 599 lines (64% reduction) — now just hook orchestration + JSX render

## Steps

### 1. Extract useProgressDialogs & useThemeMode (from prior session)

- [x] 🟩 Created `hooks/useProgressDialogs.ts` — SD init, shutdown, reindex progress
- [x] 🟩 Created `hooks/useThemeMode.ts` — theme persistence and broadcast sync
- [x] 🟩 Integrated both, typecheck and tests pass

### 2. Extract useWindowMode Hook

- [x] 🟩 Created `hooks/useWindowMode.ts` — all window mode states + URL param parsing
- [x] 🟩 Moved `getUrlParam()`, `IS_PROJECT_WINDOW`, `IS_MINIMAL_WINDOW` module constants
- [x] 🟩 Typecheck passes

### 3. Extract useAppMetadata Hook

- [x] 🟩 Created `hooks/useAppMetadata.ts` — app title info, note title, note metadata
- [x] 🟩 Moved 5 effects (app info load, regular title, project title, metadata fetch, title listener)
- [x] 🟩 Typecheck passes

### 4. Extract usePanelLayout Hook

- [x] 🟩 Created `hooks/usePanelLayout.ts` — panel sizes, visibility, persistence, derived state, layout handlers
- [x] 🟩 Moved 9 states, 8 save/load effects, 2 layout change handlers, 2 derived values
- [x] 🟩 Typecheck and renderer tests pass

### 5. Extract useSelectionState Hook

- [x] 🟩 Created `hooks/useSelectionState.ts` — selection state, folder persistence, SD tracking, deletion handlers, all callbacks
- [x] 🟩 Moved refs, SD/note deletion handlers, auto-select saved note, folder load/save, SD name fetch
- [x] 🟩 Typecheck passes

### 6. Extract useDialogState Hook

- [x] 🟩 Created `hooks/useDialogState.ts` — dialog booleans, CLI auth lifecycle
- [x] 🟩 Typecheck passes

### 7. Extract useMenuHandlers Hook

- [x] 🟩 Created `hooks/useMenuHandlers.ts` — all menu command listeners, keyboard shortcuts
- [x] 🟩 Moved ~240 lines of menu effect + keyboard shortcut effect + settings listener
- [x] 🟩 Typecheck passes

### 8. Final Verification

- [x] 🟩 Typecheck passes
- [x] 🟩 All renderer tests pass
- [x] 🟩 All desktop tests pass (108 suites)
- [x] 🟩 App.tsx at 599 lines (64% reduction from 1,663)

### 9. Update Plan

- [x] 🟩 Updated PLAN-PHASE-4.md and PLAN.md
