# Verification Strategy

## Automated Testing

| Strategy  | Tests                         | Status   |
| --------- | ----------------------------- | -------- |
| CI Checks | format, lint, typecheck, test | 🟥 To Do |

No new automated tests needed - we're removing functionality, not adding it.

## Manual Verification

| Check                               | Why Manual?                                              | Status   |
| ----------------------------------- | -------------------------------------------------------- | -------- |
| Cmd-` cycles ALL NoteCove windows   | OS-level window management; verifying we don't interfere | 🟥 To Do |
| Menu items removed from Window menu | Visual check of application menu                         | 🟥 To Do |

**Justification:** The correct Cmd-` behavior is provided by macOS itself. We just need to confirm that after removing our custom handler, the OS default takes over. This cannot be automated in Playwright since it tests Electron windows, not OS-level window cycling.

## Verification Checklist

Before marking feature complete:

- [ ] All CI checks pass (format, lint, typecheck, test)
- [ ] User has verified Cmd-` cycles all app windows correctly
- [ ] User has verified menu items are gone from Window menu
