# Plan Critique Decisions

## Critical Changes Incorporated

### 1. Integration Test Milestones (ADDED)

**Decision**: Add integration test phases after key development milestones

**New Phases**:

- **Phase 6**: Integration Milestone 1 - Basic Task Creation (after Phase 5)
- **Phase 8**: Integration Milestone 2 - Cross-Instance Sync (after Phase 7)
- **Phase 10**: Integration Milestone 3 - Media Attachment (after Phase 9)

**Rationale**: Catch integration bugs early rather than waiting until Phase 13. Earlier feedback loop reduces debugging complexity.

### 2. Vector Clock Utilities (ADDED)

**Decision**: Implement vector clock utilities in Phase 2

**Added to Phase 2.1**:

- `VectorClock` type definition
- `incrementVectorClock()` - Update VC for an instance
- `mergeVectorClocks()` - Combine two VCs
- `compareVectorClocks()` - Determine ordering
- `isNewerOrConcurrent()` - For resurrection detection

**Rationale**: Required for deletion resurrection detection in cross-SD moves. Must be implemented before deletion log format.

### 3. Cross-Platform Format Tests (ADDED)

**Decision**: Add format compatibility tests in Phase 1, not Phase 13

**Added to Phase 1.4**:

- Shared test fixtures (sample activity log files)
- Desktop and iOS must parse identically
- CI validation for both platforms

**Rationale**: Format incompatibility discovered late (Phase 13) is expensive to fix after implementing 11 phases. Early validation prevents cascade failures.

### 4. Activity Log Compaction (ADDED)

**Decision**: Implement compaction details in Phase 1

**Added to Phase 1.2**:

- Trigger on app startup if log > 1000 entries
- Keep last 1000 entries, delete older
- Atomic file operations (write to temp, rename)
- Compaction tests

**Rationale**: Activity logs must be compactable to prevent unbounded growth. Implementation details were missing from original plan.

### 5. Polling Group Refactoring (ADDED)

**Decision**: Add explicit refactoring tasks in Phase 9

**Added to Phase 9.3**:

- Review PollingGroup API and callbacks
- Handle sharded directory structures
- Support multiple item types (notes, tasks, folders, projects, deleted)
- Add item type detection
- Write tests

**Rationale**: Original plan mentioned "extend polling groups" but didn't address the architectural changes needed for multiple item types.

### 6. Migration Safety Features (ADDED)

**Decision**: Add safety features to Phase 13.1

**Added**:

- Migration logging (`.migration-log.jsonl` for resume capability)
- Atomic operations (copy, verify, delete pattern)
- Pre-migration validation (disk space, file count estimates)
- Post-migration validation (broken reference scanning)

**Rationale**: Migration is high-risk (data loss potential). Safety features reduce risk and provide recovery options.

### 7. Unmapped Media Files (DECIDED)

**Decision**: Leave unmapped media files in old location

**Approach**: Option A - Legacy fallback reads them

**Rationale**: Safest approach. No data loss. If migration can't map a media file (no DB record, no content reference), leave it in `{SD}/media/{hash}.{ext}` and legacy code continues to read it.

### 8. Old Activity/Deletion Logs (DECIDED)

**Decision**: Leave old log files in place, ignore them

**Approach**: Option A - Leave them (they're ignored anyway)

**Rationale**: New format parser ignores old format. No migration needed. Simplest and safest.

### 9. Phase Count Update

**Total Phases**: 20 (up from 15)

- Added 3 integration milestone phases (6, 8, 10)
- Added Phase 17: Debug & Observability Tools
- Added Phase 18: Media Garbage Collection

### 10. Debug & Observability Tools (ADDED)

**Decision**: Add as Phase 17, not defer to future work

**Added Tools**:

- Activity Log Viewer (CLI)
- Deletion Log Viewer (CLI)
- Storage Structure Validator (CLI)
- Media Reference Validator (CLI)

**Rationale**: Storage system debugging is ESSENTIAL, not "nice to have". When sync fails or files go missing, diagnostic tools are critical for troubleshooting.

### 11. Media Garbage Collection (ADDED)

**Decision**: Add as Phase 18, not defer to future work

**Features**:

- Scan for orphaned media files
- Dry-run and interactive modes
- Safety checks (age threshold, lock files)
- GC logging for recovery

**Rationale**: Disk space management is important for long-term storage health. GC prevents unbounded media directory growth.

## Deferred to Future Work

### Not Included in Initial Implementation:

1. **Performance Benchmarking**: Infrastructure not critical for initial release
2. **Activity Log Archival**: Archive old logs to cold storage (can be manual for now)
3. **Developer Extensibility Guide**: Documentation for adding new item types

**Rationale**: These are truly "nice to have" features that don't impact core functionality or debugging capability.

## Plan Structure Changes

**Before (15 phases)**:

```
Phase 1-7: Core implementation
Phase 8-9: Media
Phase 10: Migration
Phase 11-12: iOS, Markdown
Phase 13-15: Testing, Docs, Cleanup
```

**After (20 phases)**:

```
Phase 1-5: Core implementation
Phase 6: Integration Milestone 1 ← NEW
Phase 7: Activity Sync
Phase 8: Integration Milestone 2 ← NEW
Phase 9: File Watching
Phase 10: Integration Milestone 3 ← NEW
Phase 11-12: Media
Phase 13: Migration (with safety features)
Phase 14-15: iOS, Markdown
Phase 16: E2E Testing
Phase 17: Debug & Observability Tools ← NEW
Phase 18: Media Garbage Collection ← NEW
Phase 19: Website Documentation
Phase 20: Final Verification & Cleanup
```

## Success Metrics

### Early Validation Points:

- **After Phase 6**: Can create tasks, they're stored separately from notes
- **After Phase 8**: Cross-instance sync works for all item types
- **After Phase 10**: Media attachment and sync works correctly

### Final Validation (Phase 16):

- All E2E tests pass
- Cross-platform sync works (Desktop ↔ iOS)
- Migration tool verified with test data

## Critical Files Updated

- `/plans/separate-task-storage/PLAN.md` - Updated with all decisions
- `/plans/separate-task-storage/CRITIQUE-DECISIONS.md` - This file

## Next Steps

1. User reviews updated plan
2. User answers any remaining questions
3. Proceed to Phase 1 implementation
