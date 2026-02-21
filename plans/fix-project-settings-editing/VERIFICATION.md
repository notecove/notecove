# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                                                                      | Status   |
| ---------- | ---------------------------------------------------------------------------------------------------------- | -------- |
| Unit Tests | `project-handlers.test.ts` - handler tests verifying `syncProjectsToCache` is called before read/broadcast | 🟥 To Do |
| Unit Tests | `ProjectKanbanView.test.tsx` - test verifying board update includes columns                                | 🟥 To Do |
| E2E Tests  | `project-settings.spec.ts` - states/types/description CRUD via settings UI                                 | 🟥 To Do |
| E2E Tests  | `kanban-board.spec.ts` additions - board editing, creation, column persistence                             | 🟥 To Do |

## Manual Verification

| Check                                   | Why Manual? | Status |
| --------------------------------------- | ----------- | ------ |
| (none - all covered by automated tests) |             |        |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] E2E tests pass for project settings and kanban board editing
- [ ] User has verified the feature works as expected
