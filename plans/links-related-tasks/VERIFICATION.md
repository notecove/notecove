# Verification Strategy

## Automated Testing

| Strategy                                 | Tests                                                                                  | Status   |
| ---------------------------------------- | -------------------------------------------------------------------------------------- | -------- |
| **Unit Tests** — Task link patterns      | Update `task-link-patterns.test.ts` for new `[[T:id\|title]]` format                   | 🟥 To Do |
| **Unit Tests** — Note link patterns      | Update `link-extractor` tests for new `[[id\|title]]` format                           | 🟥 To Do |
| **Unit Tests** — Move task logic         | State/type mapping logic, project validation                                           | 🟥 To Do |
| **Unit Tests** — Task search by slug     | `task.search()` matches on slug text                                                   | 🟥 To Do |
| **E2E Playwright** — Task link rendering | Extend `task-links.spec.ts`: new format rendering, atomic backspace, slug autocomplete | 🟥 To Do |
| **E2E Playwright** — Note link rendering | Test note links with title format                                                      | 🟥 To Do |
| **E2E Playwright** — Move task UI        | Desktop move-task dialog, state mapping prompt                                         | 🟥 To Do |
| **iOS XCTest** — Bridge operations       | `task.getById`, `task.search` bridge calls                                             | 🟥 To Do |
| **iOS XCTest** — Task link rendering     | Task links display as chips with state color                                           | 🟥 To Do |

## Manual Verification

| Check                                | Why Manual?                                                                  | Status   |
| ------------------------------------ | ---------------------------------------------------------------------------- | -------- |
| iOS task link chip visual appearance | Automated iOS UI tests can verify presence but not subjective visual quality | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
