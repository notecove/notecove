# Analysis: SD Sync Not Detecting Changes

## Root Cause Identified

The bug is in `activity-sync.ts` in the `pollAndReload` function. When the activity log format was changed in commit `decef6e` from:

- Old: `noteId|profileId_sequenceNumber`
- New: `noteId|profileId|sequenceNumber`

The `pollAndReload` function was not updated correctly. It now treats the `profileId` as the `instanceId`, causing `checkCRDTLogExists` to look for the wrong CRDT log files.

### The Mismatch

**Activity log entry format:**

```
noteId|profileId|sequenceNumber
e.g., bL63bTXuS0iA0uBXhuVkrg|c7E4npjzRWiqvjSQPSo4_A|1
```

**CRDT log filename format:**

```
{profileId}.{instanceId}.{timestamp}.crdtlog
e.g., c7E4npjzRWiqvjSQPSo4_A.SUAX-pcSQJKnUnppdyd8kg.1767483499581.crdtlog
```

### What Happens

1. `syncFromOtherInstances()` correctly parses the activity log filename to get `otherInstanceId = 'SUAX-pcSQJKnUnppdyd8kg'`
2. It reads the activity log entry and extracts `profileId = 'c7E4npjzRWiqvjSQPSo4_A'`
3. It constructs `instanceSeq = '${profileId}|${sequence}'` = `'c7E4npjzRWiqvjSQPSo4_A|1'`
4. `pollAndReload` parses this and sets `sourceInstanceId = 'c7E4npjzRWiqvjSQPSo4_A'` (the profileId!)
5. `checkCRDTLogExists(noteId, 'c7E4npjzRWiqvjSQPSo4_A', expectedSeq)` looks for log files where `f.instanceId === 'c7E4npjzRWiqvjSQPSo4_A'`
6. **NO FILES MATCH** because the actual instanceId in the filename is `'SUAX-pcSQJKnUnppdyd8kg'`
7. The check fails, sync times out, and changes are never applied

### The Unused Parameter

In `startSyncChain`, the `otherInstanceId` parameter (the CORRECT instanceId from the filename) is ignored:

```typescript
private startSyncChain(noteId: string, _otherInstanceId: string): void {
  // _otherInstanceId is never used!
}
```

## Questions

None - the root cause is clear. The fix is to:

1. Track the actual `instanceId` (from the activity log filename) alongside the pending sequence
2. Pass it to `pollAndReload`
3. Use it when calling `checkCRDTLogExists`

## Evidence from the SD

Looking at `/Users/drew/ncxxx`:

**Activity log files:**

- `c7E4npjzRWiqvjSQPSo4_A.SUAX-pcSQJKnUnppdyd8kg.log`
- `oZqkv1nKTkWAa8ZueMJydA.5V0mwrKIRMC40AibKAs_Jg.log`

**CRDT logs for default-note:**

- `c7E4npjzRWiqvjSQPSo4_A.SUAX-pcSQJKnUnppdyd8kg.1767483499581.crdtlog`
- `oZqkv1nKTkWAa8ZueMJydA.5V0mwrKIRMC40AibKAs_Jg.1767483266398.crdtlog`

Both profiles have written their changes to disk correctly. The activity watcher is detecting changes. But `checkCRDTLogExists` is looking for instanceId matching `profileId`, which never matches.

## Related Test Failures

The test log shows many sync-related failures:

- `cross-machine sync - new note creation › should sync note folder move to RUNNING Instance 2 via activity watcher`
- `cross-machine sync - comments › comment deletion should sync live`
- `Multi-SD Cross-Instance Sync Bugs › Bug 7` and `Bug 8`
- Various `note-switching` and `scroll-position-recall` tests (likely cascading failures)

All of these are likely caused by this same root issue.

## Website Documentation

This is a bug fix, not a new feature. No website documentation changes needed.
