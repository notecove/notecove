# Phase 6: Fix Snapshot Filename Format

## Overview

Change snapshot filenames from `{instanceId}_{timestamp}.snapshot` to `{profile_id}.{instance_id}.{timestamp}.snapshot.zst` with zstd compression.

## Current State

**Current format:** `{instanceId}_{timestamp}.snapshot`

- No profile ID
- Underscore delimiter
- No compression

**Required format:** `{profile_id}.{instance_id}.{timestamp}.snapshot.zst`

- Include profile ID
- Dot delimiter
- zstd compression

## Changes Required

### 1. `snapshot-writer.ts`

- Add `profileId` parameter to `write()` method
- Change filename format to use dots and include profile ID
- Add optional `compress` function parameter for zstd compression
- Update `getUniqueTimestamp()` to match new filename pattern

### 2. `snapshot-reader.ts`

- Update `listSnapshotFiles()` to parse both old and new formats
- Extract `profileId` in addition to `instanceId` and `timestamp`
- Add optional `decompress` function parameter for zstd decompression
- Add backward compatibility for uncompressed `.snapshot` files

### 3. `SnapshotFileInfo` interface

- Add `profileId: string | null` field (null for old format)
- Keep `instanceId` as-is

## Backward Compatibility

- Reader must support both formats:
  - Old: `{instanceId}_{timestamp}.snapshot` (uncompressed)
  - New: `{profile_id}.{instance_id}.{timestamp}.snapshot.zst` (compressed)
- Writer uses new format only
- Detect compression by zstd magic number (0x28, 0xB5, 0x2F, 0xFD)

## Test Cases

### New Format Tests

- [ ] Write snapshot with profile ID and instance ID
- [ ] Filename follows `{profile}.{instance}.{timestamp}.snapshot.zst` pattern
- [ ] Content is zstd compressed
- [ ] Read compressed snapshot correctly

### Backward Compatibility Tests

- [ ] Read old format `{instanceId}_{timestamp}.snapshot` files
- [ ] Parse old format filenames correctly (profileId = null)
- [ ] Handle mixed old/new formats in same directory

### Edge Cases

- [ ] Timestamp collision handling with new format
- [ ] Empty vector clock
- [ ] Large document state

## Implementation Steps

1. Write failing tests for new filename format
2. Update `SnapshotWriter.write()` signature to accept `profileId`
3. Update filename generation in `SnapshotWriter`
4. Add compression support to `SnapshotWriter`
5. Update `SnapshotFileInfo` interface to include `profileId`
6. Update `SnapshotReader.listSnapshotFiles()` to parse new format
7. Add decompression support to `SnapshotReader`
8. Add backward compatibility for old format
9. Run all tests and fix any issues
10. Update PLAN.md to mark Phase 6 complete
