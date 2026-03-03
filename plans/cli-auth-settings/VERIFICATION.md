# Verification Strategy

## Automated Testing

| Strategy                           | Tests                                                                                                              | Status   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------- |
| Unit Tests — CLIAuthSettings       | `CLIAuthSettings.test.tsx`: empty state, list render, scope display, secret masking, revoke single, revoke all     | 🟥 To Do |
| Unit Tests — SettingsDialog        | `SettingsDialog.test.tsx`: CLI Keys tab visible, Projects tab removed                                              | 🟥 To Do |
| Unit Tests — ProjectsSection       | `ProjectsSection.test.tsx`: + button, three-dot menu, Edit/Delete/Restore/Purge actions, Show Deleted toggle       | 🟥 To Do |
| Unit Tests — ProjectSettingsDialog | New test: dialog opens, saves, closes                                                                              | 🟥 To Do |
| E2E Tests — CLI Auth Settings      | `cli-auth-settings.spec.ts`: tab visibility, empty state, scope display, secret masking, revoke single, revoke all | 🟥 To Do |
| E2E Tests — Project Nav Management | `project-nav-management.spec.ts`: create button, overflow menu, three-dot menus, Edit/Delete/Restore/Purge actions | 🟥 To Do |
| Website Build                      | `pnpm --filter @notecove/website build`                                                                            | 🟥 To Do |
| iOS Build                          | `xcodebuild build` (no changes expected to iOS code)                                                               | 🟥 To Do |

## Manual Verification

| Check                                    | Why Manual?                               | Status   |
| ---------------------------------------- | ----------------------------------------- | -------- |
| Screenshots for settings tabs            | Requires running app and screen capture   | 🟥 To Do |
| Visual appearance of CLI Keys tab        | Layout/spacing best verified visually     | 🟥 To Do |
| Visual appearance of project nav changes | Three-dot menu positioning, overflow menu | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] iOS build passes
- [ ] Website build passes
- [ ] Manual checks completed (screenshots provided by user)
- [ ] User has verified the feature works as expected
