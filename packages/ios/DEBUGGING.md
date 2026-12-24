# iOS Debugging Guide

## Debug Utilities

The iOS app includes built-in debug utilities for testing shared functionality and inspecting app state. These utilities are **only available in DEBUG builds** and can be accessed via **Settings > Developer > Debug Utilities**.

### Accessing Debug Utilities

1. Run the app in DEBUG mode (from Xcode or debug build)
2. Open **Settings** (gear icon in top-left)
3. Scroll to **Developer** section
4. Tap **Debug Utilities**

### Available Tools

#### 1. Tag Extraction Tester

Test the tag extraction functionality that's shared between iOS and Desktop.

**Features:**

- Type or paste text with #tags
- See extracted tags in real-time
- Test with example text (Simple, Multiple, Mixed Content)
- Logs extraction results to console

**Use Cases:**

- Verify tag extraction works correctly
- Test edge cases (special characters, numbers, duplicates)
- Compare iOS and Desktop tag extraction behavior

**Example:**

```
Input: "Meeting notes #Q1-planning with #budget review"
Output: ["Q1-planning", "budget"]
```

#### 2. Folder Path Tester

Test folder path building with a sample folder hierarchy.

**Features:**

- Select folders from sample hierarchy
- Toggle storage directory (SD) name inclusion
- View folder path and note path results
- Log detailed path-building steps to console

**Sample Hierarchy:**

```
Work
  └─ Projects
      └─ 2024
Personal
  └─ Health
```

**Use Cases:**

- Verify folder path formatting
- Test nested folder navigation
- Debug path building issues
- Compare iOS and Desktop path display

**Example:**

```
Folder: "2024" (under Work/Projects)
SD Name: "My Notes"

Folder Path: "Work / Projects / 2024"
Note Path: "My Notes / Work / Projects / 2024"
```

#### 3. Note State Inspector

Inspect internal note state from the database.

**Features:**

- Log database state
- Log active storage directories
- View note metadata (coming soon)

**Use Cases:**

- Debug database queries
- Verify storage directory setup
- Inspect note flags (deleted, pinned, etc.)

### Debug Logging

The app uses structured logging with `DebugLogger` for categorized output.

#### Log Categories

```swift
.general   - General app messages
.database  - Database operations
.crdt      - CRDT/Yjs operations
.storage   - File system and iCloud
.sync      - Synchronization operations
.ui        - UI events and updates
.bridge    - JavaScript bridge calls
.network   - Network requests
```

#### Using DebugLogger

```swift
// Simple log (info level, general category)
DebugLogger.log("Simple message")

// Categorized logs
DebugLogger.debug("Debug details", category: .database)
DebugLogger.info("Info message", category: .sync)
DebugLogger.warning("Warning message", category: .crdt)
DebugLogger.error("Error occurred", category: .storage)

// Debug helpers
DebugLogger.logFolderPathSteps(folderId: id, folders: folders)
DebugLogger.logNoteState(noteId: id, title: title, ...)
DebugLogger.logTagExtraction(text: text, tags: tags)
DebugLogger.logCRDTOperation(operation: "apply", noteId: id, updateSize: size)
DebugLogger.logSyncOperation(operation: "upload", sdId: id, fileCount: count)
```

#### Viewing Logs

**In Xcode Console:**

- Run app from Xcode
- View logs in the console pane (Cmd+Shift+Y)
- Filter by category name (e.g., "CRDT", "Database")

**Using Console.app:**

1. Open Console.app (Applications > Utilities)
2. Select your device or simulator
3. Filter by process: "NoteCove"
4. Filter by subsystem: "com.notecove.NoteCove"
5. Filter by category: "CRDT", "Database", etc.

**Using `log` command:**

```bash
# Stream logs from simulator
xcrun simctl spawn booted log stream --predicate 'subsystem == "com.notecove.NoteCove"'

# Filter by category
xcrun simctl spawn booted log stream --predicate 'subsystem == "com.notecove.NoteCove" && category == "CRDT"'

# Save to file
xcrun simctl spawn booted log stream --predicate 'subsystem == "com.notecove.NoteCove"' > notecove.log
```

### Common Debug Scenarios

#### Debugging Tag Extraction

1. Open Debug Utilities > Tags tab
2. Paste problematic text
3. Check console for `DebugLogger.logTagExtraction` output
4. Compare with Desktop behavior

#### Debugging Folder Paths

1. Open Debug Utilities > Paths tab
2. Select the problematic folder
3. Tap "Log Path Steps" to see traversal
4. Check console for folder hierarchy

#### Debugging CRDT Operations

```swift
// Add to code where CRDT operations occur
DebugLogger.logCRDTOperation(
    operation: "applyUpdate",
    noteId: noteId,
    updateSize: updateData.count
)
```

#### Debugging Sync Issues

```swift
// Add to sync code
DebugLogger.logSyncOperation(
    operation: "downloadFiles",
    sdId: storageDirectory.sdId,
    fileCount: filesToDownload.count
)
```

## Xcode Debugging Tools

### Breakpoints

Set breakpoints in Swift code:

- Click line number gutter in Xcode
- Conditional breakpoints: Right-click breakpoint > Edit Breakpoint
- Log message without stopping: Add action "Log Message"

### View Debugging

Inspect the view hierarchy:

1. Run app in simulator/device
2. Click "Debug View Hierarchy" button in Xcode (or Debug > View Debugging > Capture View Hierarchy)
3. Explore 3D view hierarchy

### Memory Graph

Check for memory leaks:

1. Run app
2. Click "Debug Memory Graph" button in Xcode
3. Look for retain cycles (purple ! icons)

### Instruments

Profile performance:

1. Product > Profile (Cmd+I)
2. Choose template:
   - **Time Profiler** - CPU performance
   - **Allocations** - Memory usage
   - **Leaks** - Memory leaks
   - **File Activity** - Disk I/O

## Testing Debug Utilities

Run tests that verify debug functionality:

```bash
# Run all tests
./ci-local.sh

# Run specific test file
xcodebuild test \
  -project NoteCove.xcodeproj \
  -scheme NoteCove \
  -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.0' \
  -only-testing:NoteCoveTests/SharedUtilitiesBridgeTests
```

## Release Builds

Debug utilities are **automatically excluded** from release builds:

- `#if DEBUG` conditional compilation
- No performance impact in production
- Smaller binary size

To verify:

```swift
#if DEBUG
print("This only runs in debug builds")
#endif
```

## Tips

1. **Use Descriptive Log Messages**: Include relevant IDs, counts, and context
2. **Choose Appropriate Log Levels**: debug < info < warning < error
3. **Categorize Logs**: Makes filtering easier in Console.app
4. **Test with Debug Utilities**: Before filing bugs, test with debug tools
5. **Check Both Platforms**: If behavior differs, test on iOS and Desktop

## See Also

- [TESTING.md](TESTING.md) - Test infrastructure and coverage
- [Xcode Debugging Guide](https://developer.apple.com/documentation/xcode/debugging)
- [Console.app Guide](https://developer.apple.com/documentation/os/logging)
