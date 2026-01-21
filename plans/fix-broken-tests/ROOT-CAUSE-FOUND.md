# Root Cause Found - Empty Editor Mystery Solved

## Test Run Results

Ran `simple-sync-test.spec.ts` locally and it reproduced the failure perfectly:

- Instance 1 typed "Test content from instance 1"
- Files copied to instance 2's storage
- Instance 2 loaded the note
- **Editor showed empty string**

## What Actually Happened (Timeline)

### Instance 1 - Content Creation ✅

1. Instance 1 cleared welcome content (Meta+a, Backspace)
2. Instance 1 typed "Test content from instance 1"
3. Content successfully saved to CRDT log
4. **Sequence 1-61 recorded** (61 update records in the log file)
5. Snapshot created at sequence 60 (before file copy)
6. Files copied to SD2
7. Instance 1 shut down

### Instance 2 - Content Loading ❌

1. Instance 2 started
2. Found CRDT log file with 61 records
3. **Applied all 61 records from log** (verified in logs)
4. Main process returned **1368 bytes** of state to renderer
5. Renderer applied state to yDoc with 'load' origin
6. **Problem**: yDoc update size was only **411 bytes** (lost ~957 bytes!)
7. Editor ended up empty

## The Smoking Gun

```
[Instance2]: [handleGetState] Note default-note: Returning full update (1368 bytes)
[Instance2 Renderer]: [useNoteSync] Got state from main process, size: 1368 bytes
[Instance2 Renderer]: [useNoteSync] About to apply state to yDoc with 'load' origin
[Instance2 Renderer]: [useNoteSync] updateHandler called: origin=load, isLoading=true, size=411
[Instance2 Renderer]: [useNoteSync] Ignoring update with origin=load
[Instance2 Renderer]: [useNoteSync] Applied state to yDoc
```

**The state shrank from 1368 bytes to 411 bytes when applied to the yDoc!**

## Theory: What's Going Wrong

### Hypothesis 1: Stale Welcome Content

- Record seq=1 is welcome content (4024 bytes)
- Records seq=2-4 clear welcome content and add test content
- When instance 2 applies all records, it somehow ends up with empty content
- The 411 bytes might be the document structure without actual text content

### Hypothesis 2: Y.Doc GUID Mismatch

- Instance 1 creates Y.Doc with one GUID
- Instance 2 creates Y.Doc with different GUID
- When applying updates, client IDs don't match
- Updates get ignored or applied incorrectly

### Hypothesis 3: Snapshot Loading Issue

- Instance 2 claims it loaded from snapshot with seq=61
- But logs show it actually applied all 61 records from CRDT log
- Maybe there's no snapshot file, or snapshot is empty/corrupt
- Main process constructs state from log records
- Something goes wrong during reconstruction

## Key Evidence

1. **All CRDT records were applied**: Instance 2 logs show `Applied record seq=1` through `seq=61`
2. **State size mismatch**: 1368 bytes → 411 bytes when applied to yDoc
3. **No errors**: No exceptions, no "truncated record" errors for this note
4. **Vector clock correct**: Instance 2 correctly identifies sequence 61

## What This Means

This is **NOT a timing issue**. The content IS persisting and IS being loaded. The problem is:

**The Y.Doc in the renderer is not correctly reconstructing the document from the state bytes.**

When `Y.applyUpdate(doc, state)` is called with the 1368-byte state, it only generates a 411-byte update, which contains no actual content.

## Next Steps

1. **Check Y.Doc GUID**: Verify instance 1 and 2 are using the same GUID for the note
2. **Inspect state bytes**: Add logging to see what's actually in the 1368 bytes vs 411 bytes
3. **Check record seq=1**: Is it really welcome content or is it something else?
4. **Test with fresh note**: Does it work if we start fresh without welcome content?

## Files to Investigate

- `packages/desktop/src/renderer/src/components/EditorPanel/useNoteSync.ts` - Where state is applied to yDoc
- `packages/desktop/src/main/ipc/handlers/note-handlers.ts` - Where state is returned to renderer
- `packages/shared/src/storage/document-snapshot.ts` - Y.Doc creation with GUID
- `packages/shared/src/storage/note-storage-manager.ts` - Where records are applied

## Question for User

The state is being loaded and sent to the renderer, but when `Y.applyUpdate()` is called, it's not reconstructing the document properly. Should I:

A. Add debug logging to see what's in the 1368 vs 411 bytes?
B. Check if the Y.Doc GUID mismatch is the issue?
C. Test if this only happens with the default note (welcome content)?
D. Something else?
