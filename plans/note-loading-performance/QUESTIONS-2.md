# Questions - Round 2

## Issue A: iOS snapshots not actually compressed

The JS bridge creates snapshots with `complete: true` and names them `.snapshot.zst`, but the binary data is NOT zstd-compressed (`ios-bridge.ts:2561` comment: "We're creating uncompressed snapshots but using .zst extension"). This is a bug — the files should be compressed.

### Fix approach

iOS already has native zstd via the `zstd.swift` SPM package (used in `ZstdCompression` for decompressing log files). The fix:

1. In `SnapshotManager.saveSnapshot()`: after getting the binary from JS, compress it with `ZstdCompression.compress()` before writing to disk
2. In `SnapshotManager.readSnapshot()` and `isSnapshotComplete()`: detect `.snapshot.zst` extension and decompress with `ZstdCompression.decompress()` before passing to JS bridge

This also affects Step 3 (snapshot double-read) — if we're decompressing, we definitely don't want to decompress the same file twice.

### Question

No questions — straightforward bug fix. Will add as a step in the plan.

---

## Issue B: App startup — notes list blocked behind storage access restoration

**Root cause**: `ContentView.swift:29` gates the entire `mainNavigationView` (including the notes list) behind `storageManager.hasAccess`:

```swift
else if !storageManager.hasAccess {
    accessErrorView   // <-- user sees this while access restores
}
```

`hasAccess` starts as `false` and only becomes `true` after `restoreAccess()` completes — which involves resolving bookmarks, starting security-scoped resource access, validating directories, configuring activity monitor, etc. Meanwhile, the SQLite database already has all the note records from the previous session, sitting there unused.

**The notes list doesn't need storage access** — it reads from SQLite/GRDB, not from CRDT files on disk. Storage access is only needed for editing, syncing, and creating notes.

### Proposed fix

Distinguish between "access not yet restored" (temporary, app just launched) and "no storage directories configured" (needs onboarding):

- If DB has storage directory records → show the notes list immediately from DB cache, restore access in background
- If DB has no storage directory records → show onboarding/access error (current behavior)

This requires:

1. A new state like `isRestoringAccess` on `StorageDirectoryManager`
2. ContentView shows `mainNavigationView` when `isRestoringAccess` (DB has SDs) even before `hasAccess = true`
3. Certain actions (edit, create note, sync) are disabled/deferred until access is restored

### Question

Should note editing/creation be disabled while access is being restored (showing a brief "connecting to storage..." indicator), or should we queue those actions to execute once access is available?
