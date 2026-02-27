# Phase 4 — God File: App.tsx (ARCH-3)

**Progress:** `0%`

Decompose `packages/desktop/src/renderer/src/App.tsx` (1,818 lines, 58 state variables) into focused hooks and sub-components.

## Steps

### 1. Write Component Tests

- [ ] 🟥 Audit existing test/E2E coverage for App.tsx behavior
- [ ] 🟥 Write tests for: window mode switching, panel layout persistence, dialog state management, note/task selection flow
- [ ] 🟥 Verify tests pass against current monolithic code

### 2. Extract useWindowMode Hook

- [ ] 🟥 Create `packages/desktop/src/renderer/src/hooks/useWindowMode.ts`
- [ ] 🟥 Move all window mode states (minimalMode, syncStatusMode, noteInfoMode, etc.) and URL param parsing
- [ ] 🟥 Verify tests still pass

### 3. Extract usePanelLayout Hook

- [ ] 🟥 Create `packages/desktop/src/renderer/src/hooks/usePanelLayout.ts`
- [ ] 🟥 Move panel size states, sidebar visibility, panel persistence logic
- [ ] 🟥 Verify tests still pass

### 4. Extract useDialogState Hook

- [ ] 🟥 Create `packages/desktop/src/renderer/src/hooks/useDialogState.ts`
- [ ] 🟥 Move all dialog open/close states (settings, feature flags, CLI, import/export)
- [ ] 🟥 Verify tests still pass

### 5. Extract useNoteTaskSelection Hook

- [ ] 🟥 Create `packages/desktop/src/renderer/src/hooks/useNoteTaskSelection.ts`
- [ ] 🟥 Move selectedNoteId, selectedTaskId, selection handlers, metadata fetching
- [ ] 🟥 Verify tests still pass

### 6. Extract useAppMetadata Hook

- [ ] 🟥 Create `packages/desktop/src/renderer/src/hooks/useAppMetadata.ts`
- [ ] 🟥 Move theme state, app title info, selected note title
- [ ] 🟥 Verify tests still pass

### 7. Extract useSyncStateListeners Hook

- [ ] 🟥 Create `packages/desktop/src/renderer/src/hooks/useSyncStateListeners.ts`
- [ ] 🟥 Move external update handlers, theme broadcast, profile presence listeners
- [ ] 🟥 Verify tests still pass

### 8. Final Verification

- [ ] 🟥 Run full test suite + E2E
- [ ] 🟥 Verify App.tsx is ~300 lines (hooks orchestration + main render)

### 9. Update Plan

- [ ] 🟥 Update PLAN.md and this file with progress
