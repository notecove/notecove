# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                                                           | Status   |
| ---------- | ----------------------------------------------------------------------------------------------- | -------- |
| Unit Tests | Task sync with empty content (Bug 1) — `sd-watcher-callbacks.test.ts`                           | 🟩 Done  |
| Unit Tests | Unified item discovery scans both `notes/` and `tasks/` dirs (Bug 2) — `note-discovery.test.ts` | 🟩 Done  |
| Unit Tests | `onHandoffToPollingGroup` preserves itemType (Bug 3) — `activity-sync.test.ts`                  | 🟩 Done  |
| Unit Tests | `checkItemExists` uses sharded paths and itemType (Bug 4) — `sd-watcher-callbacks.test.ts`      | 🟩 Done  |
| Unit Tests | SD init handler scans `tasks/` directory (Bug 5)                                                | Deferred |

## Manual Verification

| Check                   | Why Manual?                         | Status                    |
| ----------------------- | ----------------------------------- | ------------------------- |
| Cross-profile task sync | Requires two iCloud-synced profiles | Pending user verification |

## Verification Checklist

Before marking feature complete:

- [x] All automated tests pass (3866 total)
- [x] CI passes (format, lint, typecheck, test, iOS build)
- [ ] User has verified the feature works as expected
