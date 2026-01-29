# Phase 14: Update Documentation

## Status: Complete

## Objective

Update all ADR documentation to accurately reflect the storage system as implemented after the Storage Tenets Audit (Phases 1-13). Documentation had accumulated significant drift from reality.

## Files Updated

### 1. `ADR/storage/format-design.md` (Major rewrite, v2.0 -> v3.0)

**Changes:**

- **Directory structure**: Added profileId to all filenames, two-level sharding for notes/tasks, tasks and projects directories, profiles directory, deleted directory, attachments subdirectories
- **Filename format**: Changed from `{instanceId}_{timestamp}` to `{profileId}.{instanceId}.{timestamp}` (dot-separated)
- **Path conventions**: Updated all IDs to 26-char Crockford base32 format
- **Log rotation**: Changed "(Future) Compresses old log" to "Compresses the old log to .crdtlog.zst using zstd"
- **New section**: Compressed CRDT Log File Format (.crdtlog.zst) with platform-specific details
- **Snapshot format**: Added compression (.snapshot.zst), cleanup algorithm (exponential decay)
- **Activity log**: Completely rewritten with correct format (`{itemtype}|{itemid}|{sequenceno}`), all item types, correct compaction at 100,000 entries
- **Deletion log**: New section with pipe-delimited format and file location at `{SD}/deleted/`
- **Database schema**: Added task_sync_state, projects_sync_state, project_sync_state tables
- **Implemented features**: New section documenting zstd compression, snapshot cleanup, iOS filesystem snapshots
- **Future considerations**: Removed items now implemented, kept garbage collection and activity log compaction
- **Implementation status**: Added 5 new storage managers, snapshot cleanup, updated test count to 2200+
- **Integration guide**: Updated to show compression options in AppendLogManager

### 2. `ADR/storage/sync-coordination.md` (Moderate updates)

**Changes:**

- Activity log file location: `{profileId}.{instanceId}.{timestamp}.log` (was `{instanceId}.log`)
- Media activity format: Updated to use base32 attachment IDs (not just ordinals)
- Deletion log location: `{SD}/deleted/` with pipe-delimited format (was `{SD}/deletion/` with JSONL)
- Implementation files: Added all storage managers and snapshot cleanup to shared package listing

### 3. `ADR/storage/supplemental.md` (Moderate updates)

**Changes:**

- iOS key classes: Added CRDTManager, SnapshotManager, ZstdCompression, Base32IdGenerator
- iOS file paths: Fixed from `packages/ios/Sources/` to `packages/ios/NoteCove/`
- Added JS bundle path
- Future improvements: Removed "iOS could use snapshots" (now implemented)
- Added "Completed Improvements" section documenting all Storage Tenets Audit changes

### 4. `plans/storage-tenets-audit/PLAN.md`

**Changes:**

- Updated Phase 14 paths from `website/technical_documents/` to `ADR/storage/`
- Updated Phase 14 task items to match actual work done
- Marked Phase 14 as in-progress

## Verification

- `pnpm format:check` - Verify markdown formatting
- `pnpm lint` - No code changes to lint
- All markdown links verified against filesystem structure
