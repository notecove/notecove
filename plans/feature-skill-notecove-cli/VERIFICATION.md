# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                                             | Status   |
| ---------- | --------------------------------------------------------------------------------- | -------- |
| Unit Tests | `task create --json` in `packages/cli/src/commands/task/__tests__/create.test.ts` | 🟥 To Do |
| Unit Tests | `task change --json` in `packages/cli/src/commands/task/__tests__/change.test.ts` | 🟥 To Do |

## Manual Verification

| Check                                                         | Why Manual?                                                                                                      | Status   |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------- |
| Run `/feature` on a test task                                 | Skill definitions are prompt templates executed by Claude Code — no way to automate testing of the prompt itself | 🟥 To Do |
| Verify notes appear in correct folder in Notecove app         | Requires running Notecove desktop app                                                                            | 🟥 To Do |
| Verify task links render as clickable chips in notes          | Requires visual inspection in the editor                                                                         | 🟥 To Do |
| Verify task state changes (grey → green) reflect in PLAN note | Requires visual inspection in the editor                                                                         | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed
- [ ] User has verified the feature works as expected
