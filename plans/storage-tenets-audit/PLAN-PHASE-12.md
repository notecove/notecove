# Phase 12: Implement Snapshot Cleanup/Decay

## Summary

Implement exponential decay cleanup for snapshots. The algorithm must be deterministic so that all instances independently select the same files for deletion, preventing race conditions where different instances delete different files.

## Retention Policy (from Tenets)

- Most recent snapshot from each instance (profileId.instanceId pair)
- One snapshot every ~7 days for the past 4 weeks
- One snapshot per month for the past 12 months
- One snapshot per year beyond that

## Algorithm Design

### Deterministic Bucket Selection

The algorithm MUST be deterministic. Given the same set of snapshot files and the same "now" timestamp, all instances must select the same files for retention/deletion.

**Key principle:** For each time bucket, keep the EARLIEST snapshot that falls within that bucket. Using "earliest" rather than "latest" ensures deterministic selection even as new snapshots arrive.

### Time Buckets

Time buckets are defined using UTC boundaries for consistency across timezones:

1. **Per-Instance Bucket:** Always keep most recent snapshot per (profileId, instanceId)
2. **Weekly Buckets:** ISO week boundaries (Monday 00:00:00 UTC) for past 4 weeks
3. **Monthly Buckets:** Month start (1st 00:00:00 UTC) for past 12 months
4. **Yearly Buckets:** Year start (Jan 1st 00:00:00 UTC) for older snapshots

### Algorithm Steps

```
1. Parse all snapshot filenames to extract (profileId, instanceId, timestamp)
2. Sort snapshots by timestamp ascending
3. Build retention set:
   a. For each unique (profileId, instanceId), mark most recent as retained
   b. For each weekly bucket in past 4 weeks, find & mark earliest snapshot in bucket
   c. For each monthly bucket in past 12 months, find & mark earliest snapshot in bucket
   d. For each yearly bucket beyond 12 months, find & mark earliest snapshot in bucket
4. Delete all snapshots not in retention set
```

### Edge Cases

- Empty snapshots directory: No-op
- Single snapshot: Always retained (falls into "most recent per instance")
- All snapshots from same instance: Retained per decay schedule
- Mixed old/new filename formats: Parse both, retain based on timestamp

## Current State

**Desktop:**

- `crash-recovery.ts` has `cleanupOldSnapshots()` but only keeps N most recent
- No exponential decay logic exists

**iOS:**

- `SnapshotManager.swift` has `cleanupOldSnapshots()` but only keeps N most recent
- Not currently wired up to any trigger

## Tasks

- [x] 🟩 Design and document deterministic cleanup algorithm (this file)
- [x] 🟩 Write tests for cleanup algorithm (14 tests in snapshot-cleanup.test.ts)
- [x] 🟩 Implement `selectSnapshotsForRetention()` and `cleanupSnapshotsWithDecay()` in shared library
- [x] 🟩 Export via iOS bridge (`selectSnapshotsForRetention`)
- [x] 🟩 Implement on iOS (`SnapshotManager.cleanupSnapshotsWithDecay()`)
- [x] 🟩 Wire up cleanup trigger (called after snapshot write)
- [x] 🟩 Update PLAN.md

## Implementation Notes

### File Structure

New file: `packages/shared/src/storage/snapshot-cleanup.ts`

```typescript
interface SnapshotRetentionPolicy {
  weeklyForWeeks: number; // default: 4
  monthlyForMonths: number; // default: 12
}

function selectSnapshotsForRetention(
  snapshots: SnapshotFileInfo[],
  now: number,
  policy?: SnapshotRetentionPolicy
): Set<string>;

function cleanupSnapshotsWithDecay(
  snapshotDir: string,
  fs: FileSystemAdapter,
  now?: number,
  policy?: SnapshotRetentionPolicy
): Promise<string[]>; // returns deleted filenames
```

### iOS Integration

Export via `ios-bridge.ts`:

- `selectSnapshotsForRetention(filenames: string[], nowMs: number): string[]`
- Returns filenames to KEEP (iOS does the deletion)

### When to Run Cleanup

1. **After writing a new snapshot** - opportunistic cleanup
2. **On app startup** - cleanup stale snapshots
3. **Periodic maintenance** - e.g., daily or weekly

## Test Cases

1. Empty directory → no deletions
2. Single snapshot → retained
3. Two snapshots same instance, 1 day apart → both retained (most recent + weekly)
4. Snapshots spanning multiple weeks → one per week retained
5. Snapshots spanning multiple months → one per month retained
6. Snapshots spanning multiple years → one per year retained
7. Mixed profileId/instanceId → most recent per instance retained
8. Determinism test: same input → same output (run multiple times)
9. Old format filenames (no profileId) → still processed correctly

## Implementation Summary

### Desktop (TypeScript)

**New file:** `packages/shared/src/storage/snapshot-cleanup.ts`

- `selectSnapshotsForRetention(snapshots, now, policy?)` - Pure function that returns Set of filenames to keep
- `cleanupSnapshotsWithDecay(snapshotDir, fs, now?, policy?)` - Deletes snapshots not in retention set
- `previewSnapshotCleanup(snapshots, now, policy?)` - Preview what would be deleted
- `getWeekBoundary(timestamp)`, `getMonthBoundary(timestamp)`, `getYearBoundary(timestamp)` - UTC boundary helpers

**Exports:** Added to `packages/shared/src/storage/index.ts`

**iOS Bridge:** Added `selectSnapshotsForRetention(files, nowMs, policy?)` to `ios-bridge.ts`

### iOS (Swift)

**Modified:** `packages/ios/NoteCove/Storage/SnapshotManager.swift`

- `cleanupSnapshotsWithDecay(noteId, sdURL, policy?)` - New method using exponential decay
- `cleanupOldSnapshots(noteId, sdURL, keepCount)` - Deprecated, delegates to new method
- Cleanup automatically triggered after `saveSnapshot()` completes

### Tests

**New file:** `packages/shared/src/storage/__tests__/snapshot-cleanup.test.ts` (14 tests)

- Time boundary function tests
- Retention algorithm tests (weekly, monthly, yearly buckets)
- Determinism verification
- Custom policy support
- Old format compatibility
