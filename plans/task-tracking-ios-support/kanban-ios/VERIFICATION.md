# Verification Strategy — Phase 7D: iOS Kanban Board

## Automated Testing

| Strategy                       | Tests                                                                                                                                                                                                                         | Reference                    | Status   |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | -------- |
| **Shared Unit Tests** (Vitest) | Bridge board CRUD operations (add/update/remove board, add/update/remove/reorder columns), position bridge methods, boardType extraction                                                                                      | `ADR/testing/README.md`      | 🟥 To Do |
| **iOS Unit Tests** (XCTest)    | Board parsing from CRDT, board/column CRUD round-trips, filter matching logic (AND/OR/specificity), fractional position calculation, task grouping algorithm                                                                  | `ADR/testing/ios-testing.md` | 🟥 To Do |
| **iOS UI Tests** (XCUITest)    | View switcher (List/Board toggle), column rendering with state names, task cards in correct columns, drag-drop between columns, board config UI (create/edit/delete), column editor (filter config), within-column reordering | `ADR/testing/ios-testing.md` | 🟥 To Do |

## Manual Verification

Only include items that CANNOT be automated. For each, explain why automation isn't feasible:

| Check                              | Why Manual?                                                                                                | Status   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------- |
| Drag-drop feel/animation quality   | SwiftUI drag gesture quality is subjective; XCUITest can verify state changes but not animation smoothness | 🟥 To Do |
| Scroll performance with many tasks | Performance thresholds need human judgment; no consistent way to measure frame drops in XCUITest           | 🟥 To Do |
| Cross-device sync (desktop ↔ iOS)  | Requires running both desktop Electron app and iOS simulator simultaneously with shared storage            | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All shared unit tests pass (bridge operations)
- [ ] All iOS unit tests pass (parsing, filter matching, positioning)
- [ ] All iOS UI tests pass (views, interaction, navigation)
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual: drag-drop feels responsive
- [ ] Manual: smooth scrolling with 50+ tasks across columns
- [ ] Manual: board created on iOS visible on desktop after sync (and vice versa)
- [ ] User has verified the feature works as expected
