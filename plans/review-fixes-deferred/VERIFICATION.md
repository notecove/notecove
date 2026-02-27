# Verification Strategy

## Automated Testing

| Strategy              | Tests                                                                                             | Status   |
| --------------------- | ------------------------------------------------------------------------------------------------- | -------- |
| Unit tests (new)      | LOW-1 perf test, LOW-2 error handling, LOW-4 path validation, MED-8 ref usage, MED-9 cancellation | 🟥 To Do |
| Unit tests (existing) | All shared + desktop tests via `pnpm test`                                                        | 🟥 To Do |
| E2E tests             | Playwright suite for ARCH-2, ARCH-3, ARCH-8 refactors                                             | 🟥 To Do |
| iOS build             | `xcodebuild` for ARCH-4, MED-10, MED-11, LOW-13                                                   | 🟥 To Do |
| iOS tests             | XCTests for iOS changes                                                                           | 🟥 To Do |
| Type checking         | `pnpm typecheck` for MED-3, MED-5, MED-14, LOW-14                                                 | 🟥 To Do |
| Lint + format         | `pnpm lint && pnpm format:check` after each phase                                                 | 🟥 To Do |

## Manual Verification

| Check               | Why Manual?                                   | Status   |
| ------------------- | --------------------------------------------- | -------- |
| MED-12 CORS headers | Quick curl check to verify origin restriction | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] iOS build succeeds
- [ ] Manual CORS check completed
- [ ] User has verified the feature works as expected
