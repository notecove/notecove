# Questions - Fix iOS Empty Notes on Existing SD

## Relevant Design Documents

- `ADR/storage/format-design.md` - Note storage format (crdtlog, snapshots, sharding)
- `ADR/storage/supplemental.md` - Additional storage details
- `ADR/storage/yjs-sync-architecture.md` - Yjs sync architecture
- `packages/shared/src/utils/sharding.ts` - Sharded path generation (desktop lowercases, iOS doesn't)

## Root Cause Analysis (from debug.log)

### Primary Bug: `console.warn` undefined in JavaScriptCore

The CRDTManager.swift `initialize()` sets up the console object with ONLY `console.log`:

```swift
context.evaluateScript("console = { log: function(...args) { _swiftConsoleLog(args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')); } };")
```

This means `console.warn`, `console.error`, `console.info`, etc. are all `undefined`.

When `applyMultipleLogFiles` catches an error from `applyLogFileWithTracking`, it calls `console.warn(...)`. Since `console.warn` is `undefined`, this throws a secondary `TypeError: undefined is not an object` which is UNCAUGHT and propagates up, terminating the entire log file processing loop.

**Evidence from debug.log:**

```
[CRDTManager] JS Exception: TypeError: undefined is not an object  ← for EVERY note, twice
[TitleExtractor] Fragment length: 0                                ← content fragment is empty
state size: 2 bytes                                                ← doc is empty
title=Untitled, preview=                                           ← expected given empty doc
```

### Secondary Bug: What causes the original error in `applyLogFileWithTracking`?

Still needs investigation. The `TypeError: undefined is not an object` message from the global handler obscures the real error. Once `console.warn` is fixed (so the catch block doesn't crash), we should see the actual error messages.

### Additional Finding: iOS Sharding Case Sensitivity

Desktop lowercases shard chars; iOS doesn't. This matters for:

- `SnapshotManager.getSnapshotDirectory`
- `CRDTManager.getNoteDirectory`

On case-sensitive iOS APFS, this could cause path mismatches. However, for all-lowercase note IDs (which this SD mostly has), it doesn't matter. For IDs with uppercase letters (e.g., `BMw8mT9nTsyMEOf-Rqu8ag`), it WOULD cause issues.

### Finding: SwiftLint CI Failure (Pre-existing)

`CRDTManagerTests.swift` has 2 identifier name errors (`stateBase64_2`, `updateBase64_2` with underscores). This blocks CI.

### Finding: No Legacy Path Fallback on iOS

Desktop falls back from sharded to flat path if sharded doesn't exist. iOS's `getNoteDirectory` always returns the sharded path. If the SD has flat-structure notes (pre-migration), iOS can't find them.

This is not the problem -- code handling the flat structure should be deleted if anything

### Finding: `.crdtlog.zst` Filename Not Parsed for Tracking

`parseLogFilenameHelper` regex only matches `.crdtlog`, not `.crdtlog.zst`. Compressed files fall into the "apply anyway but don't track" path, which still applies the updates. This isn't a showstopper but means vector clock tracking is incomplete for compressed files.

## Questions for User

1. **Was the SD created by the current desktop version, or an older one?** Specifically, do the note directories use sharded structure (`notes/5/x/{noteId}/`) or flat structure (`notes/{noteId}/`)?

It's the two layer sharded structure, not the flat

2. **Do note IDs contain uppercase letters?** For example, IDs like `5Xwulp7vQOCoGo-BCzIxFA` have uppercase chars. Can you show a sample note directory listing from the SD?

I don't believe so. The SD path in question is : /Users/drew/Library/Mobile Documents/com~apple~CloudDocs/notecove-prod-0.3.x

3. **When you say "all notes are untitled and empty" — do all notes appear in the list, or are some missing?** If ALL notes show up but as "Untitled", the sharding case mismatch may not be the cause (since it would prevent them from loading at all). If some are missing AND some are "Untitled", it could be a mix of issues.

IDK, there are like 113 notes, but I've not seen one with a title.

4. **Can you get Xcode console logs from the iOS device during the first sync?** The code has extensive logging like `[CRDTManager] loadNoteInfo(...)` and `[BackgroundSyncService] syncNote ...`. These would immediately tell us whether:
   - Notes are found on disk
   - Log files are being applied (and how many)
   - What title is being extracted
   - Any errors/exceptions

full logs of everything are in debug.log at the top of the repo

5. **Does the SD have notes with logs in the `logs/` subdirectory?** (i.e., `notes/{shard1}/{shard2}/{noteId}/logs/*.crdtlog` or `.crdtlog.zst` files). Or are notes stored as legacy `.yjson` files in `updates/`?

it definitely does.

## Website Documentation Check

This is a bug fix, not a new feature. No website documentation changes needed.
