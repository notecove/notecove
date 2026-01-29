# Phase 13: Implement zstd Compression for CRDT Log Rollover

## Summary

When rolling over to a new CRDT log file, compress the old (finalized) log file with zstd. This reduces storage space while maintaining backward compatibility with existing uncompressed logs.

## Current State

**LogWriter:**

- Rolls over at 10MB (configurable)
- Has `onRotate()` callback hook (currently unused)
- Writes termination sentinel before creating new file

**LogReader:**

- Reads `.crdtlog` files
- Does NOT handle `.crdtlog.zst` files

**Compression Infrastructure:**

- Desktop has `@mongodb-js/zstd` and utilities in `compression.ts`
- Snapshot files already use zstd compression
- iOS has no compression support yet

## Implementation Plan

### 1. Desktop/Shared Implementation

**LogWriter Changes:**

- Add compression callback option to rotate() flow
- After rotation, call callback with old file path
- Callback compresses file: `.crdtlog` → `.crdtlog.zst`
- Delete original after verification

**LogReader Changes:**

- Detect `.crdtlog.zst` files in `listLogFiles()`
- Decompress before parsing records
- Cache decompressed data for repeated reads within session

**Vector Clock Updates:**

- When log is compressed, update filename in vector clock entries
- Offsets remain valid (into decompressed data)

### 2. iOS Implementation

- Use `zstd.swift` SPM package (wraps facebook/zstd C library) — Apple's Compression framework does not include zstd
- Implement compress/decompress utilities in Swift (`ZstdCompression.swift`)
- Decompression in JS bridge via `fzstd` (pure JS, no WASM needed for JavaScriptCore)
- Native Swift compression on log rotation via `compressFinishedLogFiles()`
- Integrate with CRDTManager — all 8 read paths updated, 2 write paths trigger compression

## Tasks

- [x] 🟩 Write tests for log compression/decompression (8 tests)
- [x] 🟩 Update LogReader to handle `.crdtlog.zst` files
- [x] 🟩 Add compression callback to LogWriter rotate flow
- [x] 🟩 Wire up compression in all storage managers (NoteStorageManager, TaskStorageManager, FolderStorageManager, ProjectStorage, ProjectsStorage)
- [x] 🟩 Wire up compression in AppendLogManager (passes options to all sub-managers)
- [x] 🟩 Wire up zstd in desktop main process (`index.ts` passes `compress`/`decompress` to AppendLogManager)
- [x] 🟩 Implement iOS compression utilities (`ZstdCompression.swift` + `zstd.swift` SPM package)
- [x] 🟩 Update iOS CRDTManager for compressed logs (read + compress on rotation)
- [x] 🟩 Fix iOS bridge (`ios-bridge.ts`) — remove broken `compressZstd`, keep `decompressZstd` via `fzstd`
- [x] 🟩 Update PLAN.md

## Implementation Progress

### Completed (Infrastructure)

**LogReader Changes:**

- Added `LogReadOptions` interface with optional `decompress` function
- `listLogFiles()` now detects both `.crdtlog` and `.crdtlog.zst` files
- `readRecords()` and `readAllRecords()` accept optional decompress function
- Compressed files are decompressed before parsing records
- `validateHeader()` also supports compressed files

**LogWriter Changes:**

- `onRotate` callback now receives `oldFilePath` parameter
- Enables compression of finalized log files after rotation

**Tests:**

- 8 new tests for compression/decompression
- Tests for listing mixed compressed/uncompressed logs
- Tests for reading records from compressed files
- Tests for rotation callback with compression

### Completed (Desktop Integration)

**Storage Manager Changes:**

- All 5 storage managers (`NoteStorageManager`, `TaskStorageManager`, `FolderStorageManager`, `ProjectStorage`, `ProjectsStorage`) now accept optional `LogCompressionOptions` parameter
- When `compress` is provided, log rotation triggers compression of the old file (`.crdtlog` → `.crdtlog.zst`, then delete original)
- When `decompress` is provided, reading log files will decompress `.crdtlog.zst` files transparently
- Compression errors are logged but don't fail the operation (original file preserved)

**AppendLogManager Changes:**

- Accepts optional `LogCompressionOptions` and passes to all sub-managers
- Single point of configuration for compression

**Desktop Main Process:**

- `index.ts` now passes `{ compress: zstdCompress, decompress: zstdDecompress }` from `utils/compression.ts` to `AppendLogManager`
- Uses existing `@mongodb-js/zstd` library (level 3 compression)

### Completed (iOS Integration)

**iOS Bridge Changes:**

- Removed broken `compressZstd` function (fzstd only provides decompression)
- Kept `decompressZstd` using fzstd pure-JS library (works in JavaScriptCore)
- Kept `isZstdCompressed` utility for detecting compressed data
- Rebuilt `ios-bridge-bundle.js`

**Native Swift Compression (`ZstdCompression.swift`):**

- Added `zstd.swift` SPM package (wraps facebook/zstd C library, iOS 13+)
- `ZstdCompression.compress(_:)` — compress data using zstd
- `ZstdCompression.decompress(_:)` — decompress zstd data
- `ZstdCompression.isZstdCompressed(_:)` — detect zstd magic number
- Note: Apple's Compression framework does NOT include COMPRESSION_ZSTD in any iOS version

**CRDTManager.swift Changes:**

- Added `isCrdtLogFile(_:)` helper — accepts both `.crdtlog` and `.crdtlog.zst`
- Added `readLogFileData(at:)` helper — transparently decompresses `.crdtlog.zst` files
- Added `compressFinishedLogFiles(in:profileId:instanceId:)` — compresses old non-appendable log files after rotation
- Updated all 8 log-reading locations to use `isCrdtLogFile` and `readLogFileData`
- Added compression calls in `saveNoteUpdate` and `writeFolderLogFile` write paths (after creating new log file)
- `findAppendableLogFile` correctly ignores `.crdtlog.zst` files (compressed = finalized)
- Compression errors are logged but don't propagate (original file preserved)

## File Changes

**Shared:**

- `log-reader.ts` - Detect and decompress .zst files
- `log-writer.ts` - `onRotate` callback receives `oldFilePath`
- `note-storage-manager.ts` - Added `LogCompressionOptions`, compression on rotate, decompress on read
- `task-storage-manager.ts` - Same pattern as note-storage-manager
- `folder-storage-manager.ts` - Same pattern
- `project-storage.ts` - Same pattern
- `projects-storage.ts` - Same pattern
- `append-log-manager.ts` - Accepts and passes `LogCompressionOptions` to all sub-managers
- `index.ts` - Exports `LogCompressionOptions`
- `ios-bridge.ts` - Removed broken `compressZstd`, kept `decompressZstd` via fzstd

**Desktop:**

- `src/main/index.ts` - Passes zstd compress/decompress to AppendLogManager

**iOS:**

- `NoteCove/Utilities/ZstdCompression.swift` - Native zstd compress/decompress via zstd.swift SPM package
- `NoteCove/CRDT/CRDTManager.swift` - Read compressed logs, compress on rotation
- `NoteCove.xcodeproj/project.pbxproj` - Added zstd.swift SPM dependency and ZstdCompression.swift file

## Compression Strategy

### Desktop

1. **On Rollover:**
   - LogWriter writes termination sentinel
   - LogWriter creates new file
   - LogWriter calls onRotate callback with old file path
   - Callback reads old file, compresses with zstd, writes `.crdtlog.zst`
   - Callback deletes original `.crdtlog`
   - On failure: logs warning, original file preserved

2. **On Read:**
   - LogReader detects file extension
   - If `.crdtlog.zst`, decompress entire file using provided decompress function
   - Parse records from decompressed buffer
   - startOffset works on decompressed data

### iOS

1. **On Rotation (implicit):**
   - `findAppendableLogFile` returns nil when file is full/terminated
   - `createNewLogFile` creates a new log file
   - `compressFinishedLogFiles` scans for old `.crdtlog` files belonging to this profile+instance
   - Compresses non-appendable files: reads → `ZstdCompression.compress` → writes `.crdtlog.zst` → deletes original
   - On failure: logs warning, original file preserved, partial compressed file cleaned up

2. **On Read:**
   - `isCrdtLogFile` accepts both `.crdtlog` and `.crdtlog.zst` files
   - `readLogFileData` transparently decompresses `.crdtlog.zst` via `ZstdCompression.decompress`
   - Decompressed data passed as base64 to JS bridge for CRDT processing

## Edge Cases

- Process crash during compression: original `.crdtlog` still exists, compression retries next write
- Both `.crdtlog` and `.crdtlog.zst` exist: iOS compression skips if `.zst` already exists; desktop prefers uncompressed
- Very large logs: May take time to compress, run synchronously (files are at most 10MB)
- No compression options provided (desktop): all operations work with uncompressed files only (backward compatible)
- Cross-platform: Desktop compresses via `@mongodb-js/zstd`, iOS via `zstd.swift` — both produce standard zstd format, fully interoperable

## Test Cases

1. Write log, rotate, verify old log compressed
2. Read compressed log, verify all records present
3. Read with startOffset from compressed log
4. Mixed compressed/uncompressed logs in same directory
5. Interrupted compression recovery
6. Round-trip: write → compress → decompress → verify identical
