# Verification Strategy

## Automated Testing

| Strategy    | Tests                             | Status   |
| ----------- | --------------------------------- | -------- |
| Unit Tests  | Shell config generation functions | 🟥 To Do |
| Unit Tests  | App path detection per platform   | 🟥 To Do |
| Build Tests | CLI included in packaged app      | 🟥 To Do |

## Manual Verification

These items require manual testing because they involve platform-specific shell environments and installed app behaviors:

| Check                                 | Why Manual?                               | Status   |
| ------------------------------------- | ----------------------------------------- | -------- |
| macOS bash integration                | Requires interactive shell, installed app | 🟥 To Do |
| macOS zsh integration                 | Requires interactive shell, installed app | 🟥 To Do |
| Linux bash integration                | Requires Linux environment                | 🟥 To Do |
| Linux fish integration                | Requires fish shell installed             | 🟥 To Do |
| Windows PowerShell integration        | Requires Windows environment              | 🟥 To Do |
| Windows cmd.exe integration           | Requires Windows environment              | 🟥 To Do |
| CLI connects to running app           | End-to-end integration                    | 🟥 To Do |
| Uninstall removes integration cleanly | Stateful operation on user config         | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed on at least one platform
- [ ] User has verified the feature works as expected
- [ ] Documentation is complete and accurate

## Platform Testing Matrix

| Platform | Shell      | Install | Uninstall | CLI Works |
| -------- | ---------- | ------- | --------- | --------- |
| macOS    | bash       | ⬜      | ⬜        | ⬜        |
| macOS    | zsh        | ⬜      | ⬜        | ⬜        |
| Linux    | bash       | ⬜      | ⬜        | ⬜        |
| Linux    | zsh        | ⬜      | ⬜        | ⬜        |
| Linux    | fish       | ⬜      | ⬜        | ⬜        |
| Windows  | PowerShell | ⬜      | ⬜        | ⬜        |
| Windows  | cmd        | ⬜      | ⬜        | ⬜        |

## Notes

- Primary testing will be on macOS initially (developer environment)
- Windows testing may be deferred if not immediately available
- Linux testing can be done in a VM or container
