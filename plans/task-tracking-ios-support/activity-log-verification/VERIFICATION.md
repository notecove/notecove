# Verification Strategy

## Automated Testing

| Strategy        | Tests                                                            | Status   |
| --------------- | ---------------------------------------------------------------- | -------- |
| Jest Unit Tests | `processActivityFile` returns folder/project entries             | 🟥 To Do |
| Jest Unit Tests | `verifyActivityLogsOnStartup()` algorithm (7+ scenarios)         | 🟥 To Do |
| Jest Unit Tests | Desktop `VectorClockProvider` integration                        | 🟥 To Do |
| XCTest          | `projects_sync_state` DB migration (new columns, data preserved) | 🟥 To Do |
| XCTest          | Folder vector clock persistence after sync                       | 🟥 To Do |
| XCTest          | Projects vector clock persistence after sync                     | 🟥 To Do |
| XCTest          | Bulk vector clock fetch methods                                  | 🟥 To Do |
| XCTest          | Startup verification adds stale items to polling group           | 🟥 To Do |

## Manual Verification

| Check                                                              | Why Manual?                                                                                                            | Status   |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | -------- |
| Real iCloud sync: kill app while polling, restart, verify catch-up | Requires real iCloud timing behavior (placeholder files, delayed delivery) that cannot be simulated in automated tests | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All Jest unit tests pass
- [ ] All XCTest tests pass
- [ ] iOS CI passes (format, lint, typecheck, test)
- [ ] Desktop CI passes (format, lint, typecheck, test)
- [ ] Manual iCloud test completed
- [ ] User has verified the feature works as expected
