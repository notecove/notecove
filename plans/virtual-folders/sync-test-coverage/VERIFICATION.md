# Verification Strategy

## Automated Testing

This feature IS entirely automated tests. Verification = tests pass and cover the identified gaps.

| Strategy                | Tests                                          | Status   |
| ----------------------- | ---------------------------------------------- | -------- |
| Multi-Instance E2E      | Cross-instance CRUD for all entity types       | 🟥 To Do |
| iOS↔Desktop E2E         | iOS simulator tests for all entity types       | 🟥 To Do |
| Sloppy-Sync E2E         | FileSyncSimulator concurrent conflict tests    | 🟥 To Do |
| CRDT Inspection         | Validate CRDT files on disk after operations   | 🟥 To Do |
| Restart Persistence E2E | Close/reopen app, verify data survives         | 🟥 To Do |
| UI Live Update E2E      | Verify sidebar/list/editor update in real-time | 🟥 To Do |

## Manual Verification

| Check  | Why Manual?                 | Status |
| ------ | --------------------------- | ------ |
| (none) | All tests are automated E2E |        |

## Verification Checklist

Before marking feature complete:

- [ ] All new tests pass
- [ ] All existing tests still pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] E2E tests pass (`pnpm --filter @notecove/desktop e2e`)
