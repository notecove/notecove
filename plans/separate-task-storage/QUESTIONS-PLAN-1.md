# Plan Critique Questions

## 1. Ordering & Dependencies

### Issue: Integration Testing Too Late

**Problem**: We can't test anything end-to-end until Phase 13. All integration tests are deferred to the end.

**Risks**:

- Integration bugs discovered late (expensive to fix)
- Difficult to debug when multiple phases are involved
- Long feedback loop (implement 12 phases before seeing if it works)

**Proposal**: Add integration test milestones after key phases:

- **After Phase 5**: Basic task creation E2E test (can we create a task and see it stored correctly?)
- **After Phase 7**: Cross-instance sync test (does activity log trigger reload?)
- **After Phase 9**: Media attachment test (can we attach media to note/task?)

**Question**: Should we add these earlier integration test milestones?

---

## 2. Missing Implementations

### 2.1 Activity Log Compaction

**Problem**: Plan mentions compaction but never implements it.

Current mentions:

- Phase 1: Activity logs use compaction
- Success criteria: "Test activity log compaction with high frequency changes"

But no phase actually implements:

- When to trigger compaction (every N entries? on startup? background thread?)
- How to compact (keep last 1000 entries)
- How to avoid compacting during sync operations

**Question**: Should we add a phase or sub-task for activity log compaction implementation?

Subtask. Activity logs should grow up to 100,000 entries, and on compaction, should retain, the highest sequence numbers
for the most recent 10,000 items.

The code below is probably not right for the way the activity log works now, but captures the intent of what I want.

```python
# assumed variables: existing_activity_file, compacted_file, profile_id
items = {}
line_no = 0
for line in existing_activity_file:
    item_id, type_name, sequence_no = line.strip().split('|')
    items[(item_id, type_name)] = (line_no, sequence_no)
    line_no += 1

uniqued_items = items.items()
line_no_items = [(v, k) for (k, v) in uniqued_items]
line_no_items.sort()
trimmed = line_no_items[-10000:]

for t in trimmed:
    ((_line_no, seq_no), (item_id, type_name)) = t
    compacted_file.write("%s|%s|%s\n" %( item_id, type_name, seq_no))
```

---

### 2.2 Vector Clock Utilities

**Problem**: We require vector clocks for deletion resurrection but don't implement utilities.

Needed:

- Vector clock comparison: `isNewer(vcA, vcB)` → bool
- Vector clock merge: `merge(vcA, vcB)` → combined VC
- Vector clock update: `increment(vc, instanceId)` → updated VC

**Question**: Should we add vector clock utilities in Phase 2 (Deletion Log) or as a separate shared infrastructure phase?

Thinking yes: I've got something I think you're looking for (but in python). isNewer() is a little bit of a challenge, as
a can dominate b and b can dominate a at the same time.

```python
def vector_clock_dominates(vc1, vc2):
    """Returns True if vc1 causally dominates vc2"""
    # vc1 dominates if it's >= on all dimensions and > on at least one
    at_least_one_greater = False
    for key in set(vc1.keys()) | set(vc2.keys()):
        v1 = vc1.get(key, 0)
        v2 = vc2.get(key, 0)
        if v1 < v2:
            return False
        if v1 > v2:
            at_least_one_greater = True
    return at_least_one_greater

def vector_clocks_concurrent(vc1, vc2):
    """Returns True if neither dominates"""
    return not vector_clock_dominates(vc1, vc2) and not vector_clock_dominates(vc2, vc1)
```

---

### 2.3 Media Garbage Collection

**Problem**: Success criteria mentions "proper GC" but we never implement it.

Scenarios needing GC:

- Media file exists but no note/task references it
- Media ordinal gaps (0, 1, 3, 5 - where are 2 and 4?)
- Orphaned metadata files

**Question**: Should we add media GC implementation, or defer to future work?

When we hard delete (i.e. it's in the deleted log) the note/task that owns that media, delete the media as well.
delete records for media in such a case is mostly extra, but it's ok in the event that they're not written due to a crash.
A receiving node should hard delete the media for a note/task when it receives a delete record for it

---

### 2.4 Polling Group Updates

**Problem**: Phase 7.3 mentions "extend polling group periodic scans" but doesn't address:

- Does PollingGroup class need refactoring to support multiple item types?
- How does it handle sharded directory structure?
- Does it need new callback interfaces?

**Question**: Should we add explicit polling group refactoring tasks in Phase 7?

## yes

## 3. Debug Tools & Observability

**Problem**: No debug/diagnostic tools planned. When sync fails or activity logs don't work, how do we diagnose?

**Suggested Debug Tools**:

### 3.1 Activity Log Viewer

- Command: `notecove debug activity --sd {path}`
- Shows: All activity log files, parsed entries, which instances have written
- Validates: Format correctness, detects stale entries

### 3.2 Deletion Log Viewer

- Command: `notecove debug deletions --sd {path}`
- Shows: All deletion entries, vector clocks, timestamp age
- Validates: Vector clock format, identifies resurrection candidates

### 3.3 Storage Structure Validator

- Command: `notecove debug validate --sd {path}`
- Checks: Sharding is correct, no orphaned files, all metadata files present
- Reports: Missing files, structure violations

### 3.4 Media Reference Validator

- Command: `notecove debug media --sd {path}`
- Scans: All notes/tasks for media references
- Reports: Broken references, orphaned media files, missing metadata

**Question**: Should we add a phase for debug tooling, or integrate into existing phases?

## yes, but these should be implemented in the storage inspector (accessible via tools>advanced>storage inspector)

## 4. Risk Assessment & Mitigation

### 4.1 Migration Data Loss Risk (HIGH)

**Scenario**: Migration tool fails halfway through, leaving SD in inconsistent state.

Current mitigation: User creates backup manually.

**Additional mitigations needed?**:

- Migration log file: Record each operation for resume capability
- Atomic operations: Don't delete source until target verified
- Dry-run verification: Compare hash counts before/after
- Post-migration validation: Scan all notes for broken references

**Question**: Should we add these safety features to Phase 10 (migration)?

We don't need resume, I can just restore the backup and try again
Notecove instances won't be running during migration, so atomic operation not necessary.
Dry run would be good as a quick check
post migration validation - YES

---

### 4.2 Cross-Platform Format Compatibility (HIGH)

**Scenario**: Desktop writes activity log, iOS can't parse it (or vice versa).

Current mitigation: Cross-platform tests in Phase 13.

**Problem**: This is very late. If formats are incompatible, we've implemented 11 phases.

**Proposal**: Add format compatibility tests early:

- Phase 1: Add format tests that both TypeScript and Swift can run
- Shared test fixtures: Sample activity log files that both platforms must parse identically
- CI validation: Both platform test suites must pass

**Question**: Should we add cross-platform format validation in Phase 1 (not wait until Phase 13)?

## yes

### 4.3 Directory Sharding Performance (MEDIUM)

**Scenario**: Sharding causes issues with:

- File system limits (too many directories?)
- Scanning performance (must traverse deeper hierarchy)
- Backup tools (some don't handle deep nesting well)

Current mitigation: None explicit.

**Additional testing needed**:

- Large dataset test (1000+ notes, 10,000+ media files)
- Backup/restore simulation
- File system compatibility (APFS, HFS+, ext4, NTFS)

**Question**: Should we add performance/scalability tests in Phase 3 or 13?

in cases of large sets of notes, the top level directories will create 4096 shards, so you'd need a lot of notes before the number of files in a directory became problematic
depth increases by at most 3. That should be fine, two of the directories are single character.
Interesting thought that could be interesting that just occurred to me:apple filesystems are case insensitive.. Shit. our ids make use of mixed case. the filesystem representation
of ids will need to change... Propose a way of reversibly encoding our current 22 character packed uuids to some ideally similar or only slightly longer encoding that's safe for
non case sensitive filesystems.

## but as to scalability/performance, I'm not overly concerned at the moment.

### 4.4 Media Migration Hash Mapping Failure (HIGH)

**Scenario**: Can't map hash → (noteId, ordinal) because:

- Database doesn't have media records
- Note content has been edited, removing reference
- Media file was manually added to SD

Current mitigation: Scan note content if DB mapping incomplete.

**Question for clarity**: What should happen to unmapped media files?

- **Option A**: Leave in old location (legacy fallback reads them)
- **Option B**: Move to special "orphaned" directory
- **Option C**: Delete them (dangerous!)
- **Option D**: Prompt user to map manually

## A -- there are only a handful of media files right now (like < 10 or so), so report that it happened, but don't do anything with them.

## 5. Legacy Format Handling

### 5.1 Old Activity Log Files

**Problem**: We "start fresh" with new format, but old `.log` files remain.

**Scenario**: User has `{SD}/activity/oldInstanceId.log` with 10,000 entries in old format.

**Options**:

- **A**: Leave them (they're ignored anyway)
- **B**: Archive to `{SD}/activity/.archived/`
- **C**: Delete after warning user
- **D**: Attempt to convert to new format

**Question**: What should migration tool do with old activity log files?

## C - I figure to create new profiles to attach to the SDs so they'll have to reload everything from scratch anyhow.

### 5.2 Old Deletion Log Files

Same issue as activity logs.

**Question**: Same options as above - what's preferred?

## Same answer as above.

## 6. Testing Strategy Improvements

### 6.1 Test Data Fixtures

**Observation**: We don't have a strategy for test data.

**Needed**:

- Sample SD structures (minimal, small, medium, large)
- Sample notes with media
- Sample activity logs (various formats)
- Sample deletion logs

**Proposal**: Create `test-fixtures/` directory with:

- `minimal-sd/` - 1 note, 1 folder, no media
- `small-sd/` - 10 notes, 2 folders, 5 media files
- `medium-sd/` - 100 notes, 10 folders, 50 media files
- `legacy-sd/` - Old format activity/deletion logs, un-sharded structure

**Question**: Should we create standardized test fixtures as part of Phase 1 or 2?

## 1

### 6.2 Performance Benchmarks

**Observation**: We test correctness but not performance.

**Metrics to track**:

- Activity log parsing time (1000 entries)
- Sharded path lookup time
- Media reference resolution time
- Cross-instance sync latency

**Question**: Should we add performance benchmarking, or just rely on manual testing?

## manual testing should be fine

## 7. Implementation Order Alternative

**Current order**: Foundation → Features → Migration → iOS → Testing

**Alternative order** (faster feedback):

1. Phases 1-3: Foundation (activity, deletion, storage)
2. **NEW**: Integration test milestone 1 (can we write/read activity logs?)
3. Phases 4-5: Desktop core (CRDT, tasks)
4. **NEW**: Integration test milestone 2 (can we create tasks?)
5. Phase 6-7: Sync infrastructure
6. **NEW**: Integration test milestone 3 (cross-instance sync)
7. Phases 8-9: Media
8. **NEW**: Integration test milestone 4 (media attachment)
9. Phase 10: Migration
10. **NEW**: Migration validation tests
11. Phases 11-12: iOS, Markdown export
12. Phases 13-15: Final E2E, docs, cleanup

**Benefits**:

- Earlier feedback (catch bugs sooner)
- Incremental validation (each milestone proves progress)
- Better morale (see working features earlier)

**Costs**:

- More test writing upfront
- Slightly more time overall (but less debugging time)

**Question**: Should we adopt this alternative ordering with integration milestones?

## yes

## 8. Documentation Gaps

### 8.1 Migration Guide for Users

**Missing**: User-facing documentation for migration process.

**Needed**:

- When to run migration (before upgrading? after?)
- How long it takes (estimates based on data size)
- What to do if migration fails
- How to verify migration succeeded

**Question**: Should Phase 14 (website docs) include user migration guide?

## no

### 8.2 Developer Guide for New Item Types

**Missing**: Future developers may want to add new item types (e.g., "templates").

**Needed**:

- How to add new item type to activity log
- How to implement storage manager for new type
- How to add to polling group scans
- Testing checklist

**Question**: Should Phase 14 include developer extensibility guide?

## yes

## Summary of Recommendations

### Critical (Should Address)

1. **Add cross-platform format tests in Phase 1** (not Phase 13)
2. **Add vector clock utilities in Phase 2**
3. **Add migration safety features** (logging, verification, atomicity)
4. **Define behavior for unmapped media files** (Q 4.4)
5. **Add integration test milestones** after Phases 5, 7, 9

### Important (Should Consider)

6. Add activity log compaction implementation
7. Add polling group refactoring explicit tasks
8. Add debug tooling (activity/deletion log viewers)
9. Create standardized test fixtures
10. Add migration guide for users

### Nice to Have (Can Defer)

11. Media garbage collection implementation
12. Performance benchmarking infrastructure
13. Developer extensibility guide
14. Storage structure validator

### Questions Needing User Input

- **Q 4.4**: What to do with unmapped media files during migration?
- **Q 5.1/5.2**: What to do with old activity/deletion log files?
- **Q 7**: Should we adopt integration milestone approach?
