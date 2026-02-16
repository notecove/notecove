# Verification Strategy

## Automated Testing

| Strategy | Tests | Status |
|---|---|---|
| Unit Tests (bridge write functions) | `ios-bridge/__tests__/log-format-operations.test.ts` | 🟥 To Do |
| Unit Tests (cross-platform round-trip) | `ios-bridge/__tests__/cross-platform-log-format.test.ts` | 🟥 To Do |
| E2E (folder sync) | `ios-desktop-folder-sync.spec.ts` | 🟥 To Do |
| E2E (project sync) | `ios-desktop-project-sync.spec.ts` | 🟥 To Do |
| E2E (note sync) | `ios-desktop-note-sync.spec.ts` | 🟥 To Do |
| E2E (task sync) | `ios-desktop-task-sync.spec.ts` | 🟥 To Do |
| iOS Unit Tests | `ci-local.sh --fast` (no regressions) | 🟥 To Do |
| Desktop CI | `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` | 🟥 To Do |

## Manual Verification

| Check | Why Manual? | Status |
|---|---|---|
| (none) | All tests are automated | - |

## Verification Checklist

Before marking feature complete:
- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
