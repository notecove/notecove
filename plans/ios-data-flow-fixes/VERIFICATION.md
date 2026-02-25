# Verification Strategy

## Automated Testing

| Strategy  | Tests                     | Status   |
| --------- | ------------------------- | -------- |
| iOS Build | `xcodebuild build` passes | 🟥 To Do |

## Manual Verification

| Check                                                  | Why Manual?                                                                                                      | Status   |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | -------- |
| Autocomplete on long-history note is fast              | Performance regression requires real CRDT data; XCTest can't easily create notes with hundreds of CRDT log files | 🟥 To Do |
| Comments display correctly in CommentPanelView         | Requires note with comments in simulator                                                                         | 🟥 To Do |
| Task relationships display correctly in TaskDetailView | Requires tasks with blockers in simulator                                                                        | 🟥 To Do |
| Comment count badge on TaskDetailView is correct       | Requires task with comments                                                                                      | 🟥 To Do |
| Headings stay fresh after editing a note               | Requires interactive editing session                                                                             | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] iOS build passes
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed
- [ ] User has verified the feature works as expected
