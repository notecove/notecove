# Deletion Sync: Pros & Cons Analysis

## Current State

- **Location**: `{SD}/deleted/` directory
- **Format**: `{noteId}|{timestamp}` (one file per instance: `{profileId}.{instanceId}.log`)
- **Lifecycle**: Never compacted - permanent records
- **Purpose**: Ensures cross-instance permanent deletion sync even with out-of-order cloud sync

## Option A: Deletions in Activity Log

**Format**: `delete|note|{noteId}|{sequenceno}` (in the main activity log)

### Pros

1. **Single watching location**: Only need to watch `{SD}/activity/` for all changes (CUD operations)
2. **Unified change stream**: All mutations in one chronological log
3. **Simpler architecture**: One sync mechanism instead of two separate ones
4. **Consistent format**: All changes use same `{itemtype}|{itemid}|{field}` structure
5. **Easier debugging**: Single timeline of all changes across instances

### Cons

1. **Compaction problem**: Activity logs compact (keep last 1000 entries), but deletions must be permanent
   - **Risk**: Deletion record gets compacted away → remote instance recreates deleted item
   - **Mitigation needed**: Special handling to never compact deletion entries OR separate compaction rules
2. **Mixed semantics**: Activity = "I changed something, go look at CRDT" vs Deletion = "This no longer exists"
3. **No timestamp preservation**: Activity uses sequence numbers, not timestamps
   - Deletions currently track `timestamp` for cross-SD move resurrection detection
   - Would need to add timestamp field or store separately
4. **Resurrection complexity**: Cross-SD moves need vector clock comparison - harder to store in flat activity log
5. **Recovery complexity**: If activity log corrupts, lose deletion history (vs separate log can be backed up independently)

## Option B: Keep Separate `deleted/` Directory

**Format**: `{noteId}|{timestamp}` (current format, extended to support all item types)

### Pros

1. **Permanent records**: Never compacted - deletions preserved forever
2. **Timestamp tracking**: Already includes timestamps for resurrection detection
3. **Vector clock support**: Can be extended to store vector clocks for cross-SD move conflicts
4. **Independent lifecycle**: Deletion logs can be archived/backed up separately from activity
5. **Clear semantics**: Deletion is permanent tombstone, not just another activity
6. **No compaction risk**: Can't accidentally lose deletion history
7. **Simpler recovery**: If activity log corrupts, deletion history intact

### Cons

1. **Two watch locations**: Must watch both `{SD}/activity/` and `{SD}/deleted/`
2. **Dual sync mechanism**: Two separate log readers and parsers
3. **More complex architecture**: Two systems to maintain, test, and debug
4. **Potential race conditions**: Activity says "note changed", but deletion log not synced yet
5. **Less unified**: Changes split across two locations

## Option C: Hybrid (Activity Points to Deletion Records)

**Format**:

- Activity log: `delete|note|{noteId}|{sequenceno}` (lightweight pointer)
- Deletion directory: `{SD}/deleted/{itemtype}/{itemid}.json` (full deletion record with metadata)

### Pros

1. **Single watch location**: Only watch `{SD}/activity/`
2. **Permanent records**: Full deletion metadata stored separately, never compacted
3. **Rich metadata**: Can store vector clocks, timestamps, resurrection info in JSON
4. **Unified discovery**: Activity log is the source of truth for "what changed"
5. **Flexible**: Easy to add new deletion metadata fields without changing activity log format

### Cons

1. **Two storage locations**: Activity log + deletion records
2. **Two-phase read**: See activity entry → fetch full deletion record
3. **More complex**: Requires coordination between activity log and deletion records
4. **Stale pointers**: Activity log might point to deletion record that doesn't exist yet
5. **Cleanup complexity**: Harder to garbage collect old deletion records

## Recommendation

**Option B (Keep Separate `deleted/` Directory)** with the following reasoning:

### Why Not Option A

The compaction problem is a deal-breaker. Activity logs MUST be compactable to prevent unbounded growth, but deletions MUST be permanent. These are fundamentally incompatible requirements. While we could add complex compaction rules ("never compact delete entries"), this creates fragile special-case logic.

### Why Not Option C

Adds complexity without solving the core problem. We still have two storage locations, but now with pointer indirection. The two-phase read adds latency and failure modes.

### Why Option B

1. **Separation of concerns**: Activity = "go check for updates", Deletion = "permanent tombstone"
2. **No compaction risk**: Deletions can never be accidentally lost
3. **Vector clock support**: Easy to extend format to include vector clocks for resurrection detection
4. **Independent archival**: Deletion logs can be backed up separately (important for legal/compliance)
5. **Polling group fallback**: Even if we miss the deletion in real-time, polling groups will eventually discover it

### Implementation Notes for Option B

**Enhanced format** (to support all item types and resurrection):

```
{itemtype}|{itemid}|{timestamp}|{vectorclock}
```

Example:

```
note|abc123|1704067200000|{"instance1":42,"instance2":17}
task|def456|1704067201000|{"instance1":43}
folder|0|1704067202000|{"instance1":44}
project|0|1704067203000|{"instance1":45}
```

**Watching strategy**:

- Watch `{SD}/activity/` for all create/update operations
- Watch `{SD}/deleted/` for all delete operations
- Polling groups handle both if real-time watching misses updates

**Compaction strategy**:

- Activity logs: Compact to last 1000 entries (or based on age)
- Deletion logs: Never compact (or archive to cold storage after N months)
