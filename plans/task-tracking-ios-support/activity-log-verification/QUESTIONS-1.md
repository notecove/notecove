# Questions & Analysis — Activity Log Verification on Restart

## Relevant Design Documents

- `ADR/storage/startup-sync-strategy.md` — Defines the 3-layer correctness model (Activity Log → Polling Groups → Reconciliation). The new verification is a "Layer 1.5" between Layer 1 and Layer 2.
- `ADR/storage/activity-log-consumption.md` — Defines the key invariant: activity entry not "done" until expected sequence is verified in vector clock. Created earlier in this session.
- `ADR/storage/sync-coordination.md` — Activity log format specification.
- `ADR/storage/format-design.md` — CRDT log binary format (vector clocks in snapshots).
- `ADR/testing/ios-testing.md` — iOS XCTest patterns.
- `ADR/testing/unit-tests.md` — Jest unit test patterns.

## Current State Summary

### Vector clock persistence per item type

| Item Type | iOS DB table                                            | Has vector_clock col?                  | Actually populated?       | Desktop DB table      | Has vector_clock col? |
| --------- | ------------------------------------------------------- | -------------------------------------- | ------------------------- | --------------------- | --------------------- |
| Notes     | `note_sync_state`                                       | Yes                                    | Yes                       | `note_sync_state`     | Yes                   |
| Tasks     | `note_sync_state` (shares with notes, taskId as noteId) | Yes                                    | Yes                       | `task_sync_state`     | Yes                   |
| Folders   | `folder_sync_state`                                     | Yes                                    | **No — never written to** | `folder_sync_state`   | Yes                   |
| Projects  | `projects_sync_state`                                   | **No — only has `lastSyncedSequence`** | N/A                       | `projects_sync_state` | Yes                   |

### Gaps to fill

1. **iOS `projects_sync_state`**: Needs `vector_clock` + `document_state` columns (DB migration)
2. **iOS `folder_sync_state`**: Schema exists, but no code writes to it. Need to wire up folder sync to save vector clock.
3. **Both platforms**: Need the backward-scan verification logic.

### Polling group is in-memory only

Both iOS (JS bridge `pollingGroupAdd`) and desktop (`PollingGroup` class in-memory) lose polling group state on app kill/crash. Desktop mitigates with 30-minute full repoll, but the gap still exists.

## Questions for User

### 1. Projects sync state schema change on iOS

The iOS `projects_sync_state` table currently has `(sd_id, last_synced_sequence, last_sync_time)`. Desktop has `(sd_id, vector_clock, document_state, updated_at)`. Should I:

- **Option A**: Migrate iOS to match desktop schema (add `vector_clock` + `document_state`, drop or keep `last_synced_sequence`)
- **Option B**: Add `vector_clock` column only (we don't need `document_state` for verification, just the vector clock)
- **Option C**: Match desktop exactly for consistency

C

### 2. Folder/project activity entries

Currently `processActivityFile` on iOS (line 127) skips folder and project entries: `if (itemType && itemType !== 'note' && itemType !== 'task') { continue; }`. The new verification will need to handle these. Should I also fix `processActivityFile` to pass through folder/project entries (for the normal activity processing path), or only handle them in the new verification code?

yes

### 3. Desktop implementation location

The desktop activity sync is in `packages/shared/src/storage/activity-sync.ts` (shared) and `packages/desktop/src/main/sd-watcher-manager.ts` (desktop-specific). The verification logic should go in:

- The shared `activity-sync.ts` (so it benefits both platforms via the same code path)?
- Or platform-specific files (`BackgroundSyncService.swift` for iOS, `sd-watcher-manager.ts` for desktop)?

Given that iOS reads activity files via the JS bridge (`processActivityFile`) and desktop reads them directly via `ActivitySync` class, the reading infrastructure is different. But the algorithm (backward scan, compare against DB vector clocks) is the same.

Shared activity-sync.ts -- the more we can share code like this, the better. Getting it right once is hard enough

### 4. Scope of "backward scan" for desktop

Desktop `ActivitySync` uses in-memory `lastSeenLineCount` per file (not persisted to DB). On restart, it reads all lines (watermark is 0). This means desktop already re-processes all activity entries on restart — but it just adds them to `affectedNotes` and syncs them. The question: does desktop already handle the "stale data from append-only files" case, or does it have the same gap?

Looking at the code, desktop's `syncNote`/`syncTask` in `ActivitySync.startSyncChain` do verify vector clocks via `AppendLogManager`, so the sequence verification is built in. The gap is: if the sync chain times out on the fast path and hands off to polling group, and then the app crashes — polling group is lost.

So the backward-scan verification would be the same fix on both platforms.

It should have a way to deal with this, but please look into it in the event I'm wrong.

## Verification Strategy

This feature involves:

- Sync/CRDT operations: Yes (vector clock verification)
- Cross-machine scenarios: Yes (the whole point is detecting stale data from remote changes)
- Storage format changes: Minor (iOS projects_sync_state schema migration)
- iOS: Yes
- Desktop: Yes

**Applicable strategies:**

| Strategy             | Applicability                                            | Tests               |
| -------------------- | -------------------------------------------------------- | ------------------- |
| Unit Tests (Jest)    | Desktop verification logic, activity line parsing        | Shared `__tests__/` |
| iOS Testing (XCTest) | iOS verification logic, DB migration, vector clock reads | `NoteCoveTests/`    |
| Multi-instance       | End-to-end verification that stale data is caught        | Existing E2E infra  |

**Manual verification**: Test with real iCloud sync (kill app while polling, restart, verify data catches up). This cannot be fully automated because it requires real iCloud timing behavior.

## No More Unanswered Questions Blocking Planning

The questions above (1-4) are clarifying preferences, not blockers. I can proceed with reasonable defaults:

- Q1: Option C (match desktop for consistency)
- Q2: Fix processActivityFile to pass through all types
- Q3: Platform-specific implementations (the reading infrastructure is too different to share)
- Q4: Desktop has the same gap; fix both

If you disagree with any default, let me know and I'll adjust the plan.
