# Phase 6: Multi-SD Support - Detailed Plan

## Overview

Enable support for multiple Storage Directories (SDs) on iOS, allowing users to:

- Register multiple cloud or local storage locations
- Create new SDs from within the app
- View notes from all SDs in a unified folder tree
- Switch between SDs seamlessly

## Current State Analysis

### StorageDirectoryManager

- Single `activeDirectory: StorageDirectoryInfo?`
- Bookmarks stored as `sd_bookmark_{sdId}` in UserDefaults
- Methods: `setActiveDirectory`, `restoreAccess`, `releaseAccess`, `resumeAccess`

### DatabaseManager

- `storage_dirs` table already exists with:
  - `id` (SD_ID), `name`, `path`, `uuid`, `created`, `is_active`
- Methods: `fetchStorageDirs()`, `fetchActiveStorageDir()`, `setActiveStorageDir()`, `upsertStorageDir()`

### Key Insight

The database schema already supports multi-SD! The main work is updating `StorageDirectoryManager` and the UI.

---

## Phase 6.1: StorageDirectoryManager Multi-SD Refactor

### New Properties

```swift
/// All registered storage directories
@Published private(set) var registeredDirectories: [StorageDirectoryInfo] = []

/// The currently focused SD (for note creation context)
/// This is also the "active" SD for legacy compatibility
@Published private(set) var activeDirectory: StorageDirectoryInfo?
```

### New Methods

```swift
/// Register a new storage directory
/// - Returns: The registered StorageDirectoryInfo
func registerDirectory(from url: URL) async throws -> StorageDirectoryInfo

/// Unregister a storage directory (keeps files, removes bookmark)
func unregisterDirectory(id: String)

/// Set the active (focused) storage directory
func setFocusedDirectory(id: String)

/// Get directory info by ID
func getDirectory(id: String) -> StorageDirectoryInfo?
```

### Updated Methods

```swift
/// Restore access to ALL registered directories on app launch
func restoreAccess()

/// Resume access to ALL registered directories
func resumeAccess()

/// Release access to ALL registered directories
func releaseAccess()
```

### Bookmark Management

- Keep existing per-SD bookmark storage: `sd_bookmark_{sdId}`
- On `restoreAccess()`: Load all SDs from database, restore each bookmark

### Database Integration

- On `registerDirectory()`: Insert into `storage_dirs` table
- On `unregisterDirectory()`: Delete from `storage_dirs` table
- On launch: Load `registeredDirectories` from database

---

## Phase 6.2: SD Creation

### Create Storage Directory Method

```swift
/// Create a new storage directory at the given URL
/// - Parameters:
///   - parentURL: Parent folder (e.g., iCloud container or local docs)
///   - name: Name for the new SD folder (default: "NoteCove")
/// - Returns: The created StorageDirectoryInfo
func createStorageDirectory(at parentURL: URL, name: String = "NoteCove") async throws -> StorageDirectoryInfo
```

### Directory Structure Created

```
{name}/
├── SD_ID          # Generated compact ID
├── SD-TYPE        # "icloud" or "local"
├── notes/         # Note CRDT directories
├── folders/       # Folder tree CRDT
├── activity/      # Activity logs
├── media/         # Images and attachments
└── profiles/      # Profile presence files
```

### ID Generation

- Use `generateCompactId()` from ios-bridge.ts
- Need to expose this via CRDTManager

---

## Phase 6.3: Onboarding Flow Redesign

### New Flow

**Screen 1: Welcome**

- "Where would you like to store your notes?"
- Option A: "In the cloud" (syncs across devices)
- Option B: "On this device only" (local storage)

**Screen 2a: Cloud Path**

- "Choose your cloud provider"
- Only iCloud for now (future: Google Drive, Dropbox)
- Shows iCloud Drive folder picker
- Default creates "NoteCove" folder

**Screen 2b: Local Path**

- "Choose storage location"
- Shows On My iPad folder picker
- Default creates "NoteCove" folder

**Screen 2 (both paths): Create or Select**

- "Create new NoteCove storage" (recommended)
- "Use existing NoteCove storage"

**Screen 3: Success**

- "Your notes are ready!"
- Shows the registered SD
- Button to continue to app

### Implementation

- Refactor `OnboardingView.swift`
- Add `StorageTypeSelection` view
- Add `CloudProviderSelection` view (for future expansion)
- Integrate with new `createStorageDirectory()` method

---

## Phase 6.4: Unified Folder Tree

### Design

```
📁 Work Notes (iCloud)         ← SD row (expandable)
   📁 Projects                 ← Folder inside SD
   📁 Meetings
📁 Personal (Local)            ← Another SD
   📁 Journal
   📁 Ideas
📝 All Notes                   ← Special item (shows all)
```

### FolderTreeView Changes

- Load from `registeredDirectories` instead of single `activeDirectory`
- Each SD is a collapsible section
- SD rows have distinct icon and styling
- Context menu on SD: Rename, Remove

### Selection Model

- Selecting SD: Shows all notes from that SD, sets as active
- Selecting folder: Shows notes from that folder
- "All Notes": Shows notes from ALL SDs

---

## Phase 6.5: Add SD Flow

### Trigger Points

- "Add Storage" button in sidebar footer
- Settings > Storage section

### Flow

- Same as onboarding steps 1-2
- New SD appears in folder tree immediately
- Syncs content in background

---

## Phase 6.6: SyncMonitor Multi-SD

### Changes

- Monitor activity directories for ALL registered SDs
- Track `lastKnownNoteModTimes` per SD
- `ActivityMonitor` needs to support multiple activity directories

### Implementation Options

1. **Multiple monitors**: One ActivityMonitor per SD
2. **Single monitor with multi-path**: Refactor to accept array of paths

Option 1 is simpler - instantiate per SD.

---

## Phase 6.7: Note List Multi-SD

### Changes

- When SD selected: Filter by `sd_id`
- When "All Notes" selected: No SD filter
- SD badge on notes? (Optional, might be noisy)

### Note Creation

- Create note in currently focused SD
- If "All Notes" selected, use first registered SD

---

## Phase 6.8: Database Integration

### Already Have

- `storage_dirs` table
- `fetchStorageDirs()`, `upsertStorageDir()`

### Need to Add

```swift
/// Delete a storage directory record
func deleteStorageDir(id: String) throws

/// Fetch a single storage directory by ID
func fetchStorageDir(id: String) throws -> StorageDirRecord?
```

### Clean Up on Unregister

- Don't delete notes/folders (might re-register later)
- Just remove from storage_dirs
- Option to "clean up orphaned data" in settings?

---

## Phase 6.9: Testing

### Unit Tests

- `StorageDirectoryManagerTests`:
  - Test multi-SD registration
  - Test bookmark restoration for multiple SDs
  - Test unregistration

### Integration Tests

- Create new SD (cloud)
- Create new SD (local)
- Register existing SD
- Switch between SDs in folder tree

### Manual Tests

- Create notes in different SDs
- Verify sync per SD
- Test SD bookmark expiration handling
- Test app restart with multiple SDs

---

## Implementation Order

1. **6.1** StorageDirectoryManager refactor (foundation)
2. **6.8** Database integration (needed by 6.1)
3. **6.2** SD Creation (needed for onboarding)
4. **6.3** Onboarding redesign
5. **6.4** Unified folder tree
6. **6.5** Add SD flow
7. **6.6** SyncMonitor multi-SD
8. **6.7** Note list multi-SD
9. **6.9** Testing

---

## Files to Modify

| File                            | Changes                           |
| ------------------------------- | --------------------------------- |
| `StorageDirectoryManager.swift` | Multi-SD properties and methods   |
| `DatabaseManager.swift`         | Add deleteStorageDir method       |
| `OnboardingView.swift`          | Complete redesign                 |
| `FolderTreeView.swift`          | Show all SDs as sections          |
| `ContentView.swift`             | Add SD flow integration           |
| `NoteListView.swift`            | Filter by SD, "All Notes" support |
| `ActivityMonitor.swift`         | Support multiple SDs              |
| `BackgroundSyncService.swift`   | Sync all registered SDs           |
| `CRDTManager.swift`             | Expose generateCompactId          |

## New Files

| File                             | Purpose                                    |
| -------------------------------- | ------------------------------------------ |
| `StorageTypeSelectionView.swift` | Onboarding: Cloud vs Local choice          |
| `AddStorageView.swift`           | Add SD flow (reuses onboarding components) |
