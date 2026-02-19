# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                            | Status   |
| ---------- | ---------------------------------------------------------------- | -------- |
| Unit Tests | `TaskCard.test.tsx` — renders folderPath, hides when null        | 🟥 To Do |
| Unit Tests | `NotesListPanel.tasks.test.tsx` — tasks show folder path in list | 🟥 To Do |
| Unit Tests | `KanbanBoard.test.tsx` — tasks show folder path in kanban        | 🟥 To Do |

## Manual Verification

| Check                                            | Why Manual?                      | Status   |
| ------------------------------------------------ | -------------------------------- | -------- |
| Visual appearance matches note folder path style | Pixel-level styling verification | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
