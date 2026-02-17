# Questions - Phase 7D: iOS Kanban Board

## Resolved During Analysis

1. **Board CRDT operations**: Already fully implemented in `projects-doc.ts` — `addBoard`, `updateBoard`, `removeBoard`, `addColumn`, `updateColumn`, `removeColumn`, `reorderColumns`, `extractBoards`. No new CRDT work needed.

2. **Task board positions**: Already in CRDT via `NoteDoc.updateBoardPosition(boardId, {columnId, position})` at `note-doc.ts:232`. The JS bridge bundle already has `boardPositions` support. Need iOS bridge methods to expose it.

3. **Column IDs**: For state-based boards, desktop uses the `stateId` as the column identifier (each column has `stateId` set). For custom boards, columns have their own generated UUIDs. Both are handled by the existing CRDT.

4. **Database tables**: `clearCache()` in `DatabaseManager.swift:1056-1057` already references `project_boards` and `project_board_columns` but the tables were never created. This would crash on cache clear — needs fixing regardless.

5. **Swimlanes**: Not implemented anywhere in the codebase (desktop or shared). The word "swimlane" appears nowhere in `packages/`. The plan mentions it as a future item under 7D.4, but there's no desktop implementation to port.

## Questions for User

### Q1: Swimlane support (Plan item 7D.4)

The plan says "Add swimlane support - Group by: none, priority, type, assignee (future)". However, swimlanes don't exist on desktop either. There's no implementation to reference.

**Options:**

- (a) Implement swimlanes fresh on iOS (would be iOS-only, no desktop parity)
- (b) Skip swimlanes for now, implement on both platforms together later
- (c) Implement a basic version (group by priority or type within columns)

2

### Q2: Board auto-creation on first view

Desktop auto-creates a state-based board and persists it to CRDT when you first open the Kanban view for a project. Should iOS:

- (a) Do the same — auto-create and persist a state-based board via CRDT on first Kanban view
- (b) Auto-generate a virtual state-based board at render time without persisting (lighter, but means "default board" won't sync to desktop)

a

### Q3: Custom board task positions — full implementation?

For custom boards, tasks need explicit board positions stored in CRDT (`boardPositions` on each task). This requires:

- iOS bridge methods for `updateBoardPosition`/`removeBoardPosition`
- `task_board_positions` DB table on iOS
- Fractional position calculation logic
- Within-column reordering (drag to reorder within same column)

This is significantly more complex than state-based boards (which just need `updateTaskState()`). The plan includes it under 7D.3. Confirming: you want the full custom board implementation including within-column reordering?

yes

### Q4: Live updates scope

"Must support live updates" — confirming this means:

- (a) GRDB database observation so when BackgroundSyncService syncs a task change from another instance, the Kanban board re-renders automatically (same pattern as TaskListView)
- (b) Something more (e.g., polling group integration, specific animation on remote changes)

I'm assuming (a) since that's the established pattern for all other iOS views.

a

## Relevant Design Documents

| Document                               | Relevance                                                                                 |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| `ADR/storage/format-design.md`         | Storage format for projects CRDT (boards stored within), task CRDT (boardPositions field) |
| `ADR/storage/supplemental.md`          | iOS CRDT patterns — eager loading, activity log processing                                |
| `ADR/storage/startup-sync-strategy.md` | How synced data reaches the database (activity logs → sync → DB → UI observation)         |
| `ADR/testing/ios-testing.md`           | XCTest patterns for iOS unit and UI tests                                                 |
| `ADR/testing/README.md`                | Testing strategy catalog                                                                  |
| `website/features/tasks-projects.md`   | Feature docs — Kanban documented for desktop, iOS "Coming Soon"                           |

## Verification Strategy

### Automated Testing

| Strategy                 | Tests                                                                              | Reference                    |
| ------------------------ | ---------------------------------------------------------------------------------- | ---------------------------- |
| iOS Unit Tests (XCTest)  | Board parsing, board CRUD via bridge, filter matching, position calculation        | `ADR/testing/ios-testing.md` |
| iOS UI Tests (XCUITest)  | View switcher, column rendering, drag-drop, board config UI                        | `ADR/testing/ios-testing.md` |
| Desktop E2E (Playwright) | iOS↔Desktop board sync (create board on desktop, verify on iOS sim and vice versa) | `ADR/testing/README.md`      |

### Manual Verification

| Check                              | Why Manual?                                                               |
| ---------------------------------- | ------------------------------------------------------------------------- |
| Drag-drop feel/animation           | SwiftUI drag gesture quality is subjective and hard to assert in XCUITest |
| Scroll performance with many tasks | Performance thresholds need human judgment                                |

Website documentation update needed: `website/features/tasks-projects.md` — remove "Coming Soon" for iOS Kanban when complete.
