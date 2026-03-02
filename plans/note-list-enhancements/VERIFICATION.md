# Verification Strategy

## Automated Testing

| Strategy         | Tests                                                                                          | Status   |
| ---------------- | ---------------------------------------------------------------------------------------------- | -------- |
| E2E (Playwright) | `note-list-enhancements.spec.ts` — folder rename chip update                                   | 🟥 To Do |
| E2E (Playwright) | `note-list-enhancements.spec.ts` — intermixed notes/tasks                                      | 🟥 To Do |
| E2E (Playwright) | `note-list-enhancements.spec.ts` — unified manual sort                                         | 🟥 To Do |
| E2E (Playwright) | `note-list-enhancements.spec.ts` — smart folder folder path chips                              | 🟥 To Do |
| E2E (Playwright) | `note-list-enhancements.spec.ts` — smart folder rename chip update                             | 🟥 To Do |
| E2E (Playwright) | `note-list-enhancements.spec.ts` — smart folder controls (All/Notes/Tasks, sort, date, search) | 🟥 To Do |
| E2E (Playwright) | `note-list-enhancements.spec.ts` — Cmd+Shift+F in smart folder                                 | 🟥 To Do |
| Unit Tests       | `NotesListPanel` tests — intermixed rendering                                                  | 🟥 To Do |
| Unit Tests       | `useNotesListFiltering` — unified sort logic                                                   | 🟥 To Do |
| Unit Tests       | `folderListPosition` field — reorder handlers                                                  | 🟥 To Do |

## Manual Verification

| Check  | Why Manual? | Status |
| ------ | ----------- | ------ |
| (none) |             |        |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
