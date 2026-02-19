# Verification Strategy

## Automated Testing

| Strategy                               | Tests                                                           | Status       |
| -------------------------------------- | --------------------------------------------------------------- | ------------ |
| Unit Tests (bridge write functions)    | `ios-bridge/__tests__/log-format-operations.test.ts`            | 🟩 Pass (10) |
| Unit Tests (cross-platform round-trip) | `ios-bridge/__tests__/cross-platform-log-format.test.ts`        | 🟩 Pass (12) |
| E2E (folder sync)                      | `ios-desktop-folder-sync.spec.ts`                               | 🟩 Pass (6)  |
| E2E (project sync)                     | `ios-desktop-project-sync.spec.ts`                              | 🟩 Pass (4)  |
| E2E (note sync)                        | `ios-desktop-note-sync.spec.ts`                                 | 🟩 Pass (5)  |
| E2E (task sync)                        | `ios-desktop-task-sync.spec.ts`                                 | 🟩 Pass (5)  |
| iOS Unit Tests                         | `ci-local.sh --fast` (no regressions)                           | 🟩 Pass      |
| Desktop CI                             | `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` | 🟩 Pass      |

## Manual Verification

| Check  | Why Manual?             | Status |
| ------ | ----------------------- | ------ |
| (none) | All tests are automated | -      |

## Verification Checklist

Before marking feature complete:

- [x] All automated tests pass
- [x] CI passes (format, lint, typecheck, test)
- [x] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
