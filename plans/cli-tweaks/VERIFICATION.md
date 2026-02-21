# Verification Strategy

## Automated Testing

| Strategy   | Tests                                              | Status   |
| ---------- | -------------------------------------------------- | -------- |
| Unit Tests | Slug display format (all commands use `slug.full`) | 🟥 To Do |
| Unit Tests | State/type name normalization and matching         | 🟥 To Do |
| Unit Tests | Project show output with states/types              | 🟥 To Do |
| Unit Tests | Task show --json always includes contentJson       | 🟥 To Do |

## Manual Verification

| Check                                        | Why Manual?                                                                                                         | Status   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------- |
| Auth window pops up with project window open | Requires running Electron app with project window + CLI init - Electron window lifecycle hard to test in unit tests | 🟥 To Do |
| Auth window closes after approve/deny        | Same - requires real Electron environment                                                                           | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (auth window with project window open)
- [ ] User has verified the feature works as expected
