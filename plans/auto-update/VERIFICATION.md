# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                                | Status   |
| ---------- | -------------------------------------------------------------------- | -------- |
| Unit Tests | `AutoUpdateService` — state transitions, check logic, event emission | 🟥 To Do |
| Unit Tests | Update IPC handler registration and dispatch                         | 🟥 To Do |
| E2E Tests  | "Check for Updates" menu item triggers check                         | 🟥 To Do |
| E2E Tests  | Update notification banner renders when update available             | 🟥 To Do |

## Manual Verification

| Check                                  | Why Manual?                                                                 | Status   |
| -------------------------------------- | --------------------------------------------------------------------------- | -------- |
| Full update cycle (download + install) | Requires real signed build published to update server; can't simulate in CI | 🟥 To Do |
| macOS code signing verification        | Requires real Apple Developer cert + notarization                           | 🟥 To Do |
| Linux AppImage update                  | Requires published AppImage + update server                                 | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
- [ ] RELEASE.md instructions are accurate and complete
- [ ] Upload scripts work correctly
