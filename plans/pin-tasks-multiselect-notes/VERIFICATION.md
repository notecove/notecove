# Verification Strategy

## Automated Testing

| Strategy         | Tests                                                              | Status   |
| ---------------- | ------------------------------------------------------------------ | -------- |
| Unit Tests       | Task pin toggle IPC handler logic                                  | 🟥 To Do |
| Unit Tests       | Task sorting with pinned items (folder sidebar, list view, kanban) | 🟥 To Do |
| Unit Tests       | iOS bridge `setTaskPinned()`                                       | 🟥 To Do |
| Unit Tests       | Task multiselect state management (toggle, range, clear)           | 🟥 To Do |
| Unit Tests       | Batch task move/delete operations                                  | 🟥 To Do |
| E2E (Playwright) | Pin/unpin task from context menu, verify icon + sort order         | 🟥 To Do |
| E2E (Playwright) | Pin/unpin task from detail panel                                   | 🟥 To Do |
| E2E (Playwright) | Pin/unpin note from editor breadcrumb                              | 🟥 To Do |
| E2E (Playwright) | Task multiselect (Cmd+Click, Shift+Click), batch delete            | 🟥 To Do |
| E2E (Playwright) | Task multiselect batch move                                        | 🟥 To Do |

## Manual Verification

| Check                  | Why Manual?                                                                       | Status   |
| ---------------------- | --------------------------------------------------------------------------------- | -------- |
| iOS task pinning works | No iOS automated test infrastructure for UI interactions                          | 🟥 To Do |
| Multi-window pin sync  | Multi-instance E2E tests are complex; manual is faster for a single boolean field | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
