# Questions - Kanban Board Improvements

## Resolved via context

1. **Column deletion validation**: Require at least 1 column, but no requirement for an unfiltered "catch-all" column. (User confirmed)

2. **Branch**: Stay on `fix-project-settings-editing`. (User specified)

3. **Scope**: Three items: state/type filtering in FilterBuilder, column deletion fix, column reordering fix. E2E tests for all, TDD. (User specified)

## No remaining questions

All three issues are well-defined:

- **State/type filtering**: `KanbanColumnFilter` already supports `stateIds`/`typeIds`, `FilterBuilder` just needs UI for them (checkbox lists like priority). Need to thread `states`/`types` props through BoardSettingsDialog → CustomColumnConfig → FilterBuilder. ProjectKanbanView already has `useProjectStates`; need to add `useProjectTypes`.
- **Column deletion**: Need to investigate why trash icon click doesn't work. MUI `secondaryAction` layout may be intercepting clicks, or there may be a state management issue.
- **Column reordering**: Root cause identified — `handleMoveUp`/`handleMoveDown` use `columns.findIndex()` on unsorted array, but UI renders `sortedColumns`. When array index ≠ `order` field, wrong elements get swapped.

## Relevant Design Documents

- `ADR/testing/README.md` — Testing strategy catalog (E2E Playwright for UI features)
- `ADR/testing/e2e-playwright.md` — E2E testing patterns and best practices
- No IPC or CRDT changes needed (pure UI)

## Verification Strategy

| Strategy          | Applicable?        | Rationale                                                           |
| ----------------- | ------------------ | ------------------------------------------------------------------- |
| E2E Playwright    | Yes                | Primary: UI interaction testing for filtering, deletion, reordering |
| Unit Tests (Jest) | No new ones needed | Filter logic already has unit tests in shared package               |
| Multi-instance    | No                 | No sync involved                                                    |
| iOS testing       | No                 | Desktop-only UI                                                     |

**Primary verification**: E2E tests in `packages/desktop/e2e/kanban-board-editing.spec.ts`
