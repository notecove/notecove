# Verification Strategy

## Automated Testing

| Strategy       | Tests                                      | Status   |
| -------------- | ------------------------------------------ | -------- |
| E2E Tests      | All 17 previously failing tests            | 🟥 To Do |
| Full E2E Suite | `pnpm --filter @notecove/desktop test:e2e` | 🟥 To Do |

## Manual Verification

| Check  | Why Manual?                                 | Status |
| ------ | ------------------------------------------- | ------ |
| (none) | All verification is automated via E2E tests | N/A    |

## Verification Checklist

Before marking feature complete:

- [ ] All 17 previously failing E2E tests pass
- [ ] Full E2E suite passes (or failures are unrelated to this fix)
- [ ] CI passes (format, lint, typecheck, test)

## Test Files Being Fixed

1. `e2e/critical-bugs.spec.ts` - 1 test
2. `e2e/cross-machine-sync-deletion-sloppy.spec.ts` - 2 tests
3. `e2e/folder-bugs.spec.ts` - 8 tests
4. `e2e/multi-sd-cross-instance.spec.ts` - 1 test
5. `e2e/multi-sd-folder-isolation.spec.ts` - 1 test
6. `e2e/note-count-debug.spec.ts` - 1 test
7. `e2e/recently-deleted-bugs.spec.ts` - 1 test
8. `e2e/welcome-note-deletion-bug.spec.ts` - 1 test
