# Storage Tenets Audit & Remediation Plan

**Overall Progress:** `100%` (15/15 phases defined; 15 complete)

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md)

**Plan Critique:** [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

---

## Summary

This plan addresses discrepancies between the Storage Implementation Tenets (`ADR/Storage_Implementation_Tenets.md`) and the actual iOS/desktop implementations, along with documentation updates.

### Key Issues Found

1. **Cross-platform incompatibilities** (iOS vs Desktop)
2. **Both platforms deviating from tenets**
3. **Documentation out of sync with tenets**
4. **Missing implementations** (snapshots, compaction, compression)

---

## Phases

### Phase 1: Update Tenets Document

🟩 **Status:** Complete

Fix the tenets document itself based on clarifications:

- [x] 🟩 Remove the "FUCK" comment (line 53) and document attachment ID format (Crockford base32, not ordinals)
- [x] 🟩 Clarify profile storage distinction (SD announcements vs app-data config)
- [x] 🟩 Document single vs multiple item types (notes/tasks: multiple; folders/projects: single)
- [x] 🟩 Remove `updates/` subdirectory reference (N/A - wasn't in doc, code cleanup in Phase 11)
- [x] 🟩 Clarify projects structure (`{SD}/projects/logs/` for CRDT logs)
- [x] 🟩 Add deletion log format detail: `{type}|{type_id}|{timestamp}|{vector_clock_json}`
- [x] 🟩 Add snapshot cleanup/decay algorithm description (exponential decay, deterministic selection)
- [x] 🟩 Update PLAN.md

**Detailed plan:** [PLAN-PHASE-1.md](./PLAN-PHASE-1.md)

---

### Phase 2: Fix iOS CRDT Log Filename Format

🟩 **Status:** Complete

Change iOS from `{profile_id}_{instance_id}_{timestamp}.crdtlog` to `{profile_id}.{instance_id}.{timestamp}.crdtlog`

- [x] 🟩 Write tests for dot-separated filename format (`ios-bridge-filenames.test.ts`)
- [x] 🟩 Update `ios-bridge.ts` to use dots
- [x] 🟩 Update iOS `CRDTManager.swift` comment (filename generated via JS bridge)
- [x] 🟩 Add backward compatibility to read underscore-separated files (already existed in `parseLogFilenameHelper`)
- [x] 🟩 **VERIFICATION:** Log-reader tests verify both formats can be parsed
- [x] 🟩 Updated `BackgroundSyncService.swift` comment
- [x] 🟩 Rebuilt ios-bridge-bundle.js
- [x] 🟩 Update PLAN.md

**Detailed plan:** [PLAN-PHASE-2.md](./PLAN-PHASE-2.md)

---

### Phase 3: Fix Instance ID Prefix

🟩 **Status:** Complete

Remove `ios-` prefix from iOS instance IDs. New IDs use 26-char Crockford base32.

- [x] 🟩 Updated `InstanceID.swift` to use `generateBase32Id()` (26-char Crockford base32)
- [x] 🟩 Existing `ios-` prefixed IDs continue to work (no migration needed - they're just strings)
- [x] 🟩 New installations get compliant IDs
- [x] 🟩 Update PLAN.md

**Note:** No explicit migration logic needed. Old IDs remain valid as they're just identifiers embedded in filenames. The parser already accepts any string as instanceId.

**Detailed plan:** [PLAN-PHASE-3.md](./PLAN-PHASE-3.md)

---

### Phase 4: Fix Activity Log Filename Format

🟩 **Status:** Complete

Both platforms: Add timestamp to activity log filenames (`{profile_id}.{instance_id}.{timestamp}.log`)

- [x] 🟩 Write tests for timestamped activity log filenames (activity-sync.test.ts, activity-logger.test.ts)
- [x] 🟩 Update desktop `activity-logger.ts` to include timestamp via `findOrCreateLogFile()`
- [x] 🟩 Update iOS `ActivityLogger.swift` to include timestamp via `findOrCreateLogFile()`
- [x] 🟩 Add backward compatibility to read non-timestamped files (both platforms prefer existing non-timestamped files)
- [x] 🟩 Rollover handled by `findOrCreateLogFile()` - creates new timestamped file when needed
- [x] 🟩 Update PLAN.md

**Detailed plan:** [PLAN-PHASE-4.md](./PLAN-PHASE-4.md)

---

### Phase 5: Fix Deletion Log Location and Format

🟩 **Status:** Complete

Standardize deletion logs at `{SD}/deleted/` with format `{type}|{type_id}|{timestamp}|{vector_clock_json}`

- [x] 🟩 Write tests for standardized deletion log format (JSONL parsing, mixed formats)
- [x] 🟩 Desktop already uses `{SD}/deleted/` directory - now also reads from `deletion/`
- [x] 🟩 Update iOS to use `{SD}/deleted/` directory and pipe-delimited format
- [x] 🟩 iOS now uses `.log` extension instead of `.deletions`
- [x] 🟩 Added backward compatibility: both platforms read from legacy locations/formats
- [x] 🟩 Update PLAN.md

**Changes:**

- iOS `DeletionLogger.swift`: Changed directory from `deletion` to `deleted`, file extension from `.deletions` to `.log`, format from JSONL to pipe-delimited
- Desktop `deletion-sync.ts`: Added JSONL format parsing, added `.deletions` extension support, added `deletion/` directory fallback
- Both platforms maintain full backward compatibility with legacy formats

**Detailed plan:** [PLAN-PHASE-5.md](./PLAN-PHASE-5.md)

---

### Phase 6: Fix Snapshot Filename Format

🟩 **Status:** Complete

Change snapshot filenames to `{profile_id}.{instance_id}.{timestamp}.snapshot.zst` (zstd compressed)

- [x] 🟩 Write tests for new snapshot filename format (added 8 tests)
- [x] 🟩 Update desktop `snapshot-writer.ts` to include profile_id with dot separators
- [x] 🟩 Add zstd compression support to snapshot writing (via compress option)
- [x] 🟩 Update desktop `snapshot-reader.ts` to parse new format and decompress
- [x] 🟩 Add backward compatibility for old format (uncompressed, missing profile_id)
- [x] 🟩 Update PLAN.md

**Changes:**

- `snapshot-writer.ts`: Added `SnapshotWriteOptions` interface with `profileId` and `compress` parameters. New format: `{profileId}.{instanceId}.{timestamp}.snapshot.zst`. Old format still used when `profileId` not provided.
- `snapshot-reader.ts`: Added `SnapshotReadOptions` interface with `decompress` parameter. Parses both old (`{instanceId}_{timestamp}.snapshot`) and new (`{profileId}.{instanceId}.{timestamp}.snapshot.zst`) formats. Added `profileId` field to `SnapshotFileInfo` (null for old format).
- Both platforms maintain full backward compatibility for reading old format files.

**Detailed plan:** [PLAN-PHASE-6.md](./PLAN-PHASE-6.md)

---

### Phase 7: Implement iOS Filesystem Snapshots

🟩 **Status:** Complete

iOS currently only stores snapshots in database. Add filesystem snapshots.

- [x] 🟩 Write tests for iOS filesystem snapshot writing (ios-bridge-snapshot.test.ts)
- [x] 🟩 Implement snapshot writer in iOS (SnapshotManager.swift)
- [x] 🟩 Implement snapshot reader in iOS (SnapshotManager.swift + CRDTManager integration)
- [ ] 🟥 Add zstd compression support (deferred to Phase 13)
- [x] 🟩 Update PLAN.md

**Detailed plan:** [PLAN-PHASE-7.md](./PLAN-PHASE-7.md)

---

### Phase 8: Fix Attachment ID Format

🟩 **Status:** Complete

Change from ordinals (0, 1, 2) to Crockford base32 IDs.

- [x] 🟩 Write tests for base32 attachment IDs (17 new tests + updated existing)
- [x] 🟩 Update desktop `media-storage.ts` to use base32 IDs for new attachments
- [x] 🟩 Update iOS `MediaStorage.swift` to use base32 IDs for new attachments
- [x] 🟩 Maintain backward compatibility for reading ordinal-based attachments
- [x] 🟩 Update iOS `ImageSchemeHandler.swift` for base32 URL support
- [x] 🟩 Created iOS `Base32IdGenerator.swift` shared utility
- [x] 🟩 Update PLAN.md

**Detailed plan:** [PLAN-PHASE-8.md](./PLAN-PHASE-8.md)

---

### Phase 9: Enforce 26-char Crockford Base32 for New IDs

🟩 **Status:** Complete

Ensure all new IDs use the 26-char Crockford base32 format.

- [x] 🟩 Comprehensive audit of all ID generation code paths
- [x] 🟩 iOS Profile IDs changed from compact UUID to Base32
- [x] 🟩 Documented acceptable deviations (SD UUIDs, comments, heading IDs)
- [x] 🟩 Backward compatibility maintained for existing IDs
- [x] 🟩 Update PLAN.md

**Detailed plan:** [PLAN-PHASE-9.md](./PLAN-PHASE-9.md)

---

### Phase 10: Fix iOS UI Database Reading

🟩 **Status:** Complete

iOS reads CRDT data directly in UI (especially at startup). Should read from database.

- [x] 🟩 Audit iOS code for direct CRDT file reading from UI
- [x] 🟩 Fix FolderTreeView.loadAllFolders() to read from database
- [x] 🟩 Fix NoteListView.loadAvailableFolders() to read from database
- [x] 🟩 Update PLAN.md

**Note:** Note list already read from database (compliant). Note editing reads CRDT files (correct - Yjs state needed for editing). Fixed folder loading to read from database instead of CRDT files.

**Detailed plan:** [PLAN-PHASE-10.md](./PLAN-PHASE-10.md)

---

### Phase 11: Remove `updates/` Subdirectory and yjson Files

🟩 **Status:** Complete

The `updates/` directory and `.yjson` files are legacy and should be removed.

- [x] 🟩 Audit code for `updates/` directory usage
- [x] 🟩 Audit code for `.yjson` file usage
- [x] 🟩 Remove `updates/` directory creation (now creates `logs/`)
- [x] 🟩 Add deprecation comments to legacy code
- [x] 🟩 Migration code kept for backward compatibility
- [x] 🟩 Update PLAN.md

**Detailed plan:** [PLAN-PHASE-11.md](./PLAN-PHASE-11.md)

---

### Phase 12: Implement Snapshot Cleanup/Decay

🟩 **Status:** Complete

Implement exponential decay cleanup for snapshots (deterministic algorithm).

- [x] 🟩 Design deterministic cleanup algorithm
- [x] 🟩 Write tests for cleanup algorithm (14 tests)
- [x] 🟩 Implement on desktop (`snapshot-cleanup.ts`)
- [x] 🟩 Implement on iOS via JS bridge (`SnapshotManager.cleanupSnapshotsWithDecay()`)
- [x] 🟩 Update PLAN.md

**Changes:**

- New `snapshot-cleanup.ts` with `selectSnapshotsForRetention()` and `cleanupSnapshotsWithDecay()`
- Algorithm is fully deterministic: same inputs → same outputs (uses earliest snapshot per bucket)
- Retention: most recent per instance, weekly (4 weeks), monthly (12 months), yearly (older)
- iOS cleanup triggered automatically after snapshot write
- Deprecated old `cleanupOldSnapshots()` method (now delegates to new implementation)

**Detailed plan:** [PLAN-PHASE-12.md](./PLAN-PHASE-12.md)

---

### Phase 13: Implement zstd Compression for CRDT Log Rollover

🟩 **Status:** Complete (Desktop + iOS)

When rolling to new CRDT log, compress the old one with zstd.

- [x] 🟩 Write tests for CRDT log compression (8 tests)
- [x] 🟩 LogReader: Detect and decompress `.crdtlog.zst` files
- [x] 🟩 LogWriter: Pass old file path to `onRotate` callback
- [x] 🟩 Wire up compression in all 5 storage managers via `LogCompressionOptions`
- [x] 🟩 Wire up `AppendLogManager` to pass compression options to sub-managers
- [x] 🟩 Desktop main process passes zstd compress/decompress to `AppendLogManager`
- [x] 🟩 iOS: `ZstdCompression.swift` via `zstd.swift` SPM package
- [x] 🟩 iOS: CRDTManager reads `.crdtlog.zst`, compresses on rotation
- [x] 🟩 iOS: Fixed `ios-bridge.ts` (removed broken `compressZstd`, kept `decompressZstd`)
- [x] 🟩 Update PLAN.md

**Changes:**

- `log-reader.ts`: Added `LogReadOptions` with `decompress` function, handles `.crdtlog.zst` files
- `log-writer.ts`: `onRotate` callback now receives `oldFilePath` for compression
- New test file: `log-compression.test.ts` with 8 tests
- All storage managers (`NoteStorageManager`, `TaskStorageManager`, `FolderStorageManager`, `ProjectStorage`, `ProjectsStorage`): Accept `LogCompressionOptions`, compress on rotate, decompress on read
- `AppendLogManager`: Accepts and propagates `LogCompressionOptions` to all sub-managers
- Desktop `index.ts`: Passes zstd compress/decompress from `utils/compression.ts`
- `ios-bridge.ts`: Removed broken `compressZstd`, kept `decompressZstd` via fzstd
- iOS `ZstdCompression.swift`: Native zstd compress/decompress via zstd.swift SPM package
- iOS `CRDTManager.swift`: All 8 read paths handle `.crdtlog.zst`, 2 write paths trigger compression
- iOS `project.pbxproj`: Added zstd.swift SPM dependency

**Detailed plan:** [PLAN-PHASE-13.md](./PLAN-PHASE-13.md)

---

### Phase 14: Update Documentation

🟩 **Status:** Complete

Updated ADR docs and other documentation to match tenets and implementation reality.

- [x] 🟩 Update `ADR/storage/format-design.md` (major rewrite to v3.0)
- [x] 🟩 Update `ADR/storage/sync-coordination.md` (activity/deletion log formats, file locations)
- [x] 🟩 Update `ADR/storage/supplemental.md` (iOS paths, key classes, completed improvements)
- [x] 🟩 Update PLAN.md

**Detailed plan:** [PLAN-PHASE-14.md](./PLAN-PHASE-14.md)

---

### Phase 15: Implement Activity Log Compaction

🟩 **Status:** Complete

Implement automatic compaction at 100,000 entries per the tenets algorithm.

- [x] 🟩 Extract `compactActivityLogContent()` as shared pure function
- [x] 🟩 Add auto-compaction to desktop `ActivityLogger` (lineCount tracking, threshold trigger)
- [x] 🟩 Add `compactActivityLog()` to iOS JS bridge
- [x] 🟩 Add compaction to iOS `ActivityLogger.swift` (lineCount tracking, bridge call)
- [x] 🟩 Remove 5-minute periodic compaction timer from desktop
- [x] 🟩 Write tests (42 total: 33 desktop + 9 bridge)
- [x] 🟩 Rebuild iOS bridge bundle
- [x] 🟩 Update PLAN.md

**Changes:**

- `activity-logger.ts`: Extracted `compactActivityLogContent()` pure function; added `lineCount`, `compacting`, `compactionThreshold`/`compactionMaxEntries` options; `appendLine()` triggers compaction at threshold
- `ios-bridge.ts`: Added `compactActivityLog()` bridge function wrapping the pure function
- `ActivityLogger.swift`: Added `lineCount`, `isCompacting`, `compactionThreshold`; `recordActivity()` triggers `compact()` via bridge at threshold
- `index.ts`: Removed 5-minute `setInterval` compaction timer (replaced by count-based auto-trigger)

**Detailed plan:** [PLAN-PHASE-15.md](./PLAN-PHASE-15.md)

---

## Deferred Items

(Items moved here only with user approval)

- ~~**Activity Log Compaction** - Moved to Phase 15 (end of list) per user request~~ → Completed in Phase 15

---

## Cross-Cutting Concerns

### Backward Compatibility

All changes must maintain backward compatibility:

- Read old formats
- Write new formats
- No data loss during transition

### Testing Strategy

- Write failing tests first (TDD)
- Unit tests for format changes
- Integration tests for cross-platform scenarios
- Manual testing with existing SDs

### Migration Strategy

- Changes should be transparent to users
- No explicit migration step required
- Old files read on demand, new files written in new format

---

## Design Compliance

**Documents Audited:**

- `ADR/Storage_Implementation_Tenets.md` - Primary specification

**Compliance Matrix:**

| Tenet                                                      | Plan Coverage                     | Phase |
| ---------------------------------------------------------- | --------------------------------- | ----- |
| File path sharding `{SD}/{type}/{first}/{second}/{id}/`    | ✅ Already compliant              | -     |
| CRDT log format `{profile}.{instance}.{timestamp}.crdtlog` | Fix iOS underscores               | 2     |
| Activity log `{profile}.{instance}.{timestamp}.log`        | Add timestamps to both            | 4     |
| Attachment `{attachment_id}.meta.json`                     | Change to base32 IDs              | 8     |
| Snapshot `{profile}.{instance}.{timestamp}.snapshot.zst`   | Add profile_id, dots, zstd        | 6     |
| Deletion tombstones at `{SD}/deleted/`                     | Move location, standardize format | 5     |
| No dot-prefixed files                                      | ✅ Already compliant              | -     |
| 26-char Crockford base32 IDs                               | Enforce for new IDs               | 9     |
| No ID prefixes (`ios-`, `android-`)                        | Remove from iOS                   | 3     |
| Single writer per file                                     | Deterministic snapshot cleanup    | 12    |
| UI reads from database only                                | Fix iOS                           | 10    |
| Profiles in `{SD}/profiles`                                | Clarify distinction in tenets     | 1     |
| Compress old CRDT logs on rollover                         | Implement zstd                    | 13    |
| Activity log compaction at 100k entries                    | Implement algorithm               | 15    |

---

## Progress Tracking

| Phase | Description                                      | Status      |
| ----- | ------------------------------------------------ | ----------- |
| 1     | Update Tenets Document                           | 🟩 Complete |
| 2     | Fix iOS CRDT Log Filename Format                 | 🟩 Complete |
| 3     | Fix Instance ID Prefix                           | 🟩 Complete |
| 4     | Fix Activity Log Filename Format                 | 🟩 Complete |
| 5     | Fix Deletion Log Location and Format             | 🟩 Complete |
| 6     | Fix Snapshot Filename Format                     | 🟩 Complete |
| 7     | Implement iOS Filesystem Snapshots               | 🟩 Complete |
| 8     | Fix Attachment ID Format                         | 🟩 Complete |
| 9     | Enforce 26-char Crockford Base32 for New IDs     | 🟩 Complete |
| 10    | Fix iOS UI Database Reading                      | 🟩 Complete |
| 11    | Remove updates/ and yjson Files                  | 🟩 Complete |
| 12    | Implement Snapshot Cleanup/Decay                 | 🟩 Complete |
| 13    | Implement zstd Compression for CRDT Log Rollover | 🟩 Complete |
| 14    | Update Documentation                             | 🟩 Complete |
| 15    | Implement Activity Log Compaction                | 🟩 Complete |
