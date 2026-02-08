# iOS Deletion Discovery - Questions Phase 1

## Relevant Design Documents

1. **ADR/storage/format-design.md** - Defines the `deleted/` directory structure and log format
2. **ADR/storage/supplemental.md** - Documents platform-specific sync architecture
3. **ADR/storage/startup-sync-strategy.md** - Defines sync layers and reconciliation patterns

## Current State Analysis

### What Exists

1. **DeletionLogger.swift** has `readAllDeletions()` method that can read deletion logs from all instances
2. **BackgroundSyncService.swift** has `reconcile()` method that compares disk vs DB (but only adds missing items, doesn't remove deleted ones)
3. Desktop's **note-discovery.ts** reads deletion logs (lines 103-130) and builds a `deletedNoteIds` set to skip deleted items
4. Deletion log format is compatible between platforms: `itemType|itemId|timestamp|vectorClock`

### What's Missing

iOS doesn't scan deletion logs from other instances to:

1. Discover items that were permanently deleted elsewhere
2. Remove those items from its local database

## Questions

### Q1: When should deletion discovery run?

Options:

- **A)** During `fullSync()` - scan deletion logs and remove items before syncing
- **B)** During `incrementalSync()` - check for new deletions after activity log processing
- **C)** During `reconcile()` - as part of the disk vs DB comparison
- **D)** All of the above - run in all three places for robustness

**My recommendation:** Option D. Deletion discovery should be comprehensive since permanent deletions are irreversible operations that need to be applied reliably. Running in all three places ensures deletions are discovered regardless of the sync path taken.

D

### Q2: Should we remove items from DB immediately or soft-delete first?

When we discover a permanent deletion from another instance:

- **A)** Hard delete from DB immediately (same as desktop behavior)
- **B)** Soft delete first, then hard delete after some delay

**My recommendation:** Option A. Desktop does hard delete immediately, and the deletion log already has a timestamp showing when deletion occurred. No need for soft-delete delay since the user already confirmed the permanent deletion on the source device.

Agree

### Q3: Should we verify the item files are actually gone from disk?

When we find an item in the deletion log:

- **A)** Just trust the deletion log and remove from DB
- **B)** Verify the item's directory no longer exists on disk before removing from DB

**My recommendation:** Option B. Verify disk state for safety. If iCloud hasn't finished syncing the file deletion but we have the log, we should wait. However, if the log entry exists but files still exist, that's an unusual state that warrants investigation.

B

### Q4: How do we handle the DeletionLogger configuration issue?

`DeletionLogger.shared` requires `configure()` to be called with the active SD info before `readAllDeletions()` works (it needs `deletionDir` to be set). Currently this is done when configuring the deletion logger for recording.

Should deletion discovery:

- **A)** Use `DeletionLogger.shared.readAllDeletions()` (requires configuration)
- **B)** Implement a standalone function that takes SD URL directly
- **C)** Add a new method to `DeletionLogger` that accepts SD URL parameter

**My recommendation:** Option C. Add a method like `readAllDeletions(sdURL: URL)` that doesn't depend on the shared instance being configured. This is more robust and testable.

C

### Q5: Website documentation update?

This is an internal sync mechanism improvement, not a user-facing feature. **No website documentation update should be required.**

Please confirm.

agree

## Non-Questions (Design Decisions Made)

1. **Item types to handle:** notes and tasks (matching desktop behavior)
2. **Log format parsing:** Use existing `DeletionLogEntry.fromPipeDelimited()` which handles the new format
3. **Legacy format support:** Continue to support both `deleted/*.log` and `deletion/*.deletions` directories
