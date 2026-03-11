# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                       | Status   |
| ---------- | ----------------------------------------------------------- | -------- |
| Unit Tests | `cli-auth-store.test.ts` — rewrite for DB-backed CRUD       | 🟥 To Do |
| Unit Tests | `cli-auth-handler.test.ts` — verify handler uses DB store   | 🟥 To Do |
| Unit Tests | Schema migration v31 — table creation                       | 🟥 To Do |
| E2E Tests  | `cli-auth-settings.spec.ts` — remove JSON file manipulation | 🟥 To Do |

## Manual Verification

| Check                                        | Why Manual?                                      | Status   |
| -------------------------------------------- | ------------------------------------------------ | -------- |
| `notecove init` re-init with existing config | Requires running app + CLI interactively         | 🟥 To Do |
| Verify old JSON file no longer needed        | Confirm no regressions in fresh install scenario | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
