# Verification Strategy

## Automated Testing

| Strategy                 | Tests                                                                                                                                                     | Status   |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| **Unit Tests (shared)**  | `projects-doc.test.ts`: purgeProject sets purged flag, purged projects cannot be restored; `project-operations.test.ts`: iOS bridge purgeProject function | 🟥 To Do |
| **Unit Tests (desktop)** | `project-repository.test.ts`: hardDeleteProject removes row and frees slug; `task-handlers.test.ts`: purge enumerates and permanently deletes all tasks   | 🟥 To Do |
| **Unit Tests (iOS)**     | `TaskTrackingIntegrationTests.swift`: purge via CRDTManager, verify tasks removed and project gone from DB                                                | 🟥 To Do |
| **E2E Playwright**       | `project-purge.spec.ts`: archive project → purge → verify tasks gone, project gone, slug reusable                                                         | 🟥 To Do |
| **E2E Playwright**       | `project-archive-window.spec.ts`: archive project with window open → verify window closes                                                                 | 🟥 To Do |
| **Multi-Instance**       | `project-purge.spec.ts`: purge on instance A → verify instance B sees purged flag and removes its local tasks                                             | 🟥 To Do |
| **iOS UI Tests**         | `TaskTrackingUITests.swift`: archive → purge flow, confirmation dialog                                                                                    | 🟥 To Do |

## Manual Verification

Only include items that CANNOT be automated:

| Check  | Why Manual? | Status |
| ------ | ----------- | ------ |
| (none) |             |        |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
