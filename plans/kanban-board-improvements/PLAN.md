# Kanban Board Improvements

**Overall Progress:** `85%` (Steps 1-5 done, CI remaining)

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Verification:** [VERIFICATION.md](./VERIFICATION.md)

## Summary

Three bugs/enhancements in kanban board configuration:

1. **Missing state/type filters**: `FilterBuilder` only has priority/blocker/completion. `KanbanColumnFilter` already supports `stateIds`/`typeIds` but no UI for them.
2. **Column deletion broken**: Trash icon on custom board columns didn't work (MUI `secondaryAction` overlay intercepted pointer events; also `updateBoard` CRDT method didn't save column changes).
3. **Column reordering broken**: `handleMoveUp`/`handleMoveDown` operate on unsorted array but UI renders sorted — wrong elements get swapped after any add/remove/reorder. Also `updateBoard` CRDT handler didn't persist column changes.

## Root Causes Found (beyond original plan)

- **CRDT `updateBoard` didn't save columns**: The `handleUpdateBoard` IPC handler called `projectsDoc.updateBoard()` which only updates `name` and `boardType`, ignoring `columns`. Added column reconciliation (add/update/remove) to the handler.
- **MUI click interception**: The expand/collapse button was in the main `ListItem` content but was covered by MUI's `ListItemSecondaryAction` overlay. Moved it into `secondaryAction` box alongside up/down/delete buttons.
- **Wrong method name**: Used `getBoards()` instead of `extractBoards()` on ProjectsDoc, causing silent errors.

## Design Compliance

- **ADR/testing/**: E2E Playwright for UI-only features — plan follows this
- **ADR/integration/ipc-protocol.md**: IPC handler change was needed (column persistence in updateBoard)
- No violations found

## Tasks

- [x] 🟩 **Step 1: Write failing E2E tests (RED phase)**
  - [x] 🟩 Add E2E test: custom board column filtering by state
  - [x] 🟩 Add E2E test: custom board column filtering by type
  - [x] 🟩 Add E2E test: delete a custom board column
  - [x] 🟩 Add E2E test: reorder custom board columns
  - [x] 🟩 Add E2E test: FilterBuilder shows state checkboxes
  - [x] 🟩 Add E2E test: FilterBuilder shows type checkboxes
  - [x] 🟩 Verify tests FAIL (confirmed)

- [x] 🟩 **Step 2: Fix column reordering bug (GREEN phase)**
  - [x] 🟩 Fix `handleMoveUp`/`handleMoveDown` in `CustomColumnConfig.tsx` — sort by `order` before finding index
  - [x] 🟩 Fix `handleMoveUp`/`handleMoveDown` in `StateColumnConfig.tsx` — same fix
  - [x] 🟩 Fix column persistence in IPC handler (`handleUpdateBoard`) — add column reconciliation
  - [x] 🟩 Fix `extractBoards` method name (was incorrectly `getBoards`)

- [x] 🟩 **Step 3: Fix column deletion (GREEN phase)**
  - [x] 🟩 Moved expand button from ListItem content into `secondaryAction` box (fixes MUI overlay interception)
  - [x] 🟩 Column persistence now works (via IPC handler fix in Step 2)
  - [x] 🟩 Validation: min 1 column required (existing `isValid = columns.length > 0`)

- [x] 🟩 **Step 4: Add state/type filtering to FilterBuilder (GREEN phase)**
  - [x] 🟩 Add `types` prop to `BoardSettingsDialog` (`TypeConfig[]`)
  - [x] 🟩 Add `states`/`types` props to `CustomColumnConfig`, pass through to `FilterBuilder`
  - [x] 🟩 Add `states`/`types` props to `FilterBuilder`
  - [x] 🟩 Add state checkbox section in `FilterBuilder` (state name + color dot, toggle `stateIds`)
  - [x] 🟩 Add type checkbox section in `FilterBuilder` (type name, toggle `typeIds`)
  - [x] 🟩 Add `useProjectTypes(projectId)` in `ProjectKanbanView.tsx`, pass `types` to `BoardSettingsDialog`
  - [x] 🟩 Updated test mock in `ProjectKanbanView.test.tsx` for `useProjectTypes`

- [x] 🟩 **Step 5: Run all E2E tests (GREEN phase complete)**
  - [x] 🟩 All 10 kanban-board-editing E2E tests pass
  - [x] 🟩 Update PLAN.md

- [ ] 🟥 **Step 6: Run CI**
  - [ ] 🟥 format, lint, typecheck, test, iOS build
  - [ ] 🟥 Fix any issues
  - [ ] 🟥 Update PLAN.md

## Key Files Modified

| File                                                                                                  | Change                                                              |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `packages/desktop/e2e/kanban-board-editing.spec.ts`                                                   | Add 6 new E2E tests + helpers                                       |
| `packages/desktop/src/renderer/src/components/BoardSettings/FilterBuilder.tsx`                        | Add state/type checkbox sections, new props                         |
| `packages/desktop/src/renderer/src/components/BoardSettings/CustomColumnConfig.tsx`                   | Fix reorder, move expand button, pass states/types to FilterBuilder |
| `packages/desktop/src/renderer/src/components/BoardSettings/StateColumnConfig.tsx`                    | Fix reorder                                                         |
| `packages/desktop/src/renderer/src/components/BoardSettings/BoardSettingsDialog.tsx`                  | Add types prop, pass to CustomColumnConfig, async-capable onSave    |
| `packages/desktop/src/renderer/src/components/ProjectKanbanView/ProjectKanbanView.tsx`                | Add useProjectTypes, pass types to dialog                           |
| `packages/desktop/src/main/ipc/handlers/project-handlers.ts`                                          | Fix updateBoard to persist column changes via CRDT                  |
| `packages/desktop/src/renderer/src/hooks/useTasks.ts`                                                 | Add optimistic update in updateBoard                                |
| `packages/desktop/src/renderer/src/components/ProjectKanbanView/__tests__/ProjectKanbanView.test.tsx` | Add useProjectTypes mock                                            |

## Deferred Items

None
