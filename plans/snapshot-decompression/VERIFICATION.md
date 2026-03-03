# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                      | Status   |
| ---------- | ---------------------------------------------------------- | -------- |
| Unit Tests | `snapshot-reader.test.ts` — isComplete/findBestSnapshot    | 🟥 To Do |
| Unit Tests | `crdt-storage-engine.test.ts` — loadFromDisk w/ compressed | 🟥 To Do |
| Unit Tests | `crash-recovery.test.ts` — cleanup/recover w/ compressed   | 🟥 To Do |

## Manual Verification

| Check                                 | Why Manual?                                          | Status   |
| ------------------------------------- | ---------------------------------------------------- | -------- |
| NOTE-ag0 shows "Doing" in dev profile | Requires actual iCloud-synced data from two profiles | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
