# Phase 10: Fix iOS UI Database Reading

## Summary

The Storage Implementation Tenets (tenet #8) state: "The UI should only read from the database, never the raw files, except perhaps during initial attach of an SD."

**Audit Findings:**

1. **Notes reading**: UI (NoteListView, ContentView) correctly reads from database via `dbManager.getAllNotes()`, `dbManager.fetchNotes()` etc.

2. **Note editing**: Editor (NoteEditorView) loads CRDT state via `crdtManager.loadNoteStateForEditor()` - this is CORRECT because you need the Yjs document for editing.

3. **Folder reading**: **VIOLATION** - FolderTreeView.loadAllFolders() reads directly from CRDT files via `crdtManager.loadFolderTreeState()` instead of database.

4. **Folder picker**: **VIOLATION** - NoteListView.loadAvailableFolders() also reads from CRDT files.

5. **Startup sync**: BackgroundSyncService.fullSync() correctly syncs folders and notes to database, then UI should read from database.

## Tasks

- [x] 🟩 Audit iOS code for direct CRDT file reading from UI (completed above)
- [x] 🟩 Fix FolderTreeView.loadAllFolders() to read from database
- [x] 🟩 Fix NoteListView.loadAvailableFolders() to read from database
- [x] 🟩 Verify startup flow still works correctly
- [x] 🟩 Run tests (all Phase 10 related tests pass)
- [x] 🟩 Update PLAN.md

## Implementation Details

### FolderTreeView.loadAllFolders()

**Current (WRONG):**

```swift
_ = try crdtManager.loadFolderTreeState(sdId: sd.id)
let folderInfos = try crdtManager.getVisibleFolders(sdId: sd.id)
allFolders.append(contentsOf: folderInfos.map { Folder(from: $0) })
crdtManager.closeFolderTree(sdId: sd.id)
```

**Should be:**

```swift
let folderRecords = try dbManager.fetchFolders(sdId: sd.id)
allFolders.append(contentsOf: folderRecords.map { Folder(from: $0) })
```

### NoteListView.loadAvailableFolders()

**Current (WRONG):**

```swift
_ = try crdtManager.loadFolderTreeState(sdId: sdId)
let folderInfos = try crdtManager.getVisibleFolders(sdId: sdId)
availableFolders = folderInfos.map { Folder(from: $0) }
crdtManager.closeFolderTree(sdId: sdId)
```

**Should be:**

```swift
let folderRecords = try dbManager.fetchFolders(sdId: sdId)
availableFolders = folderRecords.map { Folder(from: $0) }
```

## Impact

- Faster folder loading (database read vs CRDT file parsing)
- Consistent architecture (all UI reads from database)
- No functional change (database is kept in sync by BackgroundSyncService)
