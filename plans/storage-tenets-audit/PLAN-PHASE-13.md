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

- Use Apple's Compression framework (zstd algorithm)
- Implement compress/decompress utilities in Swift
- Integrate with CRDTManager

## Tasks

- [x] 🟩 Write tests for log compression/decompression (8 tests)
- [x] 🟩 Update LogReader to handle `.crdtlog.zst` files
- [x] 🟩 Add compression callback to LogWriter rotate flow
- [ ] 🟥 Implement compression trigger in desktop integration
- [ ] 🟥 Implement iOS compression utilities
- [ ] 🟥 Update iOS CRDTManager for compressed logs
- [ ] 🟥 Update PLAN.md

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

### Remaining Work

**Desktop Integration:**
- Wire up zstd compression in `onRotate` callback where LogWriter is used
- Use existing `packages/desktop/src/main/utils/compression.ts`

**iOS Integration:**
- Implement zstd compression using Apple's Compression framework
- Wire up in CRDTManager

## File Changes

**Shared:**

- `log-reader.ts` - Detect and decompress .zst files
- `log-writer.ts` - Add onCompressOldLog callback parameter

**Desktop:**

- Integration code to wire up compression on rotate

**iOS:**

- New compression utilities
- CRDTManager updates

## Compression Strategy

1. **On Rollover:**
   - LogWriter writes termination sentinel
   - LogWriter creates new file
   - LogWriter calls onRotate callback
   - Callback compresses old file to temp `.crdtlog.zst.tmp`
   - Verify temp file by attempting decompression
   - Rename temp to `.crdtlog.zst`
   - Delete original `.crdtlog`

2. **On Read:**
   - LogReader detects file extension
   - If `.crdtlog.zst`, decompress entire file
   - Parse records from decompressed buffer
   - startOffset works on decompressed data

## Edge Cases

- Process crash during compression: original `.crdtlog` still exists, compression retries
- Both `.crdtlog` and `.crdtlog.zst` exist: prefer uncompressed (indicates interrupted compression)
- Very large logs: May take time to compress, run async

## Test Cases

1. Write log, rotate, verify old log compressed
2. Read compressed log, verify all records present
3. Read with startOffset from compressed log
4. Mixed compressed/uncompressed logs in same directory
5. Interrupted compression recovery
6. Round-trip: write → compress → decompress → verify identical
