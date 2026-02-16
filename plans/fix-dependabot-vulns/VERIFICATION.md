# Verification Strategy

## Automated Testing

| Strategy       | Tests                                                           | Status   |
| -------------- | --------------------------------------------------------------- | -------- |
| CI suite       | `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` | 🟥 To Do |
| Lockfile audit | `pnpm why` for each vulnerable package                          | 🟥 To Do |

## Manual Verification

| Check                     | Why Manual?                                   | Status                |
| ------------------------- | --------------------------------------------- | --------------------- |
| Dependabot alerts cleared | Must push to GitHub and check alert dashboard | 🟥 To Do (post-merge) |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] `pnpm why` confirms patched versions for all 10 vulns
- [ ] User has verified the feature works as expected
