# Questions and Findings - Broken Tests Investigation

## Current Status

I've analyzed the 111 failing tests (43 failed + 19 flaky that eventually failed on retry). I found several categories of issues.

## Key Findings

### Category 1: Button Selector Changes (Easy Fix)

The `crdt-persistence-debug.spec.ts` test looks for:

```typescript
button[aria-label="Create new note"]
```

But the actual button has:

```typescript
title = 'Create note'; // NOT aria-label="Create new note"
```

**Fix**: Update test selectors to match current UI.

### Category 2: Empty Editor Content (Most Common - Needs Investigation)

Most failures show this pattern:

1. Test creates/opens a note with content
2. Test expects editor to contain that content
3. Editor `.textContent()` returns empty string `""`

Examples:

- `note-sync.spec.ts:210` - Instance 2 editor empty after sync
- `permanent-delete-duplicate.spec.ts:173` - Duplicated note editor empty
- `recently-deleted-bugs.spec.ts:193` - Recently deleted note editor empty
- `simple-sync-test.spec.ts:132` - Fresh note sync shows empty editor
- `tags.spec.ts:349` - Tags missing after restart
- `tri-state-checkboxes.spec.ts:757` - Task items missing after navigation

### Category 3: Recent CRDT Persistence Bug (Already Fixed)

- **Jan 18** - Commit `73eef8aa`: Broke persistence with dropUpdateCountRef mechanism
- **Jan 19** - Commit `de1a06cd`: Fixed by reverting dropUpdateCountRef
- **Jan 19** - Commit `127cdc1b`: Added debug tests to track persistence

The core bug was fixed, but tests still fail.

### Category 4: Timing/Async Issues (Likely Root Cause)

Several observations suggest timing problems:

1. **CRDT operations are async**: debouncing, activity logging, file I/O
2. **Tests don't wait long enough**: especially cross-instance tests
3. **Truncated record errors**: CRDT files read while still being written
   ```
   Error: Truncated record: expected 4033 bytes, have 3202
   ```
4. **Recent storage changes** may have changed timing characteristics:
   - Two-level sharding
   - Activity log format changes
   - Task storage separation
   - Base32 ID migration
   - CRDT log appending optimizations

### Category 5: Test Infrastructure Issues

- Missing deletions directory (logged but harmless)
- Some tests use `TEST_STORAGE_DIR`, others don't
- Cross-instance tests need file system sync time

## Theory

The empty editor failures may be caused by:

**Option A: Notes not fully persisted before reading**

- Content typed into editor
- Test navigates away or closes/reopens
- CRDT hasn't finished writing to disk yet
- When note reloads, it loads from incomplete/empty file

**Option B: Welcome note content interfering**

- The debug test output showed welcome note content appearing
- Default note creation might be loading welcome template
- This could be overwriting user content

**Option C: Load timing issues**

- Note loads before CRDT file fully available
- Activity sync hasn't detected the update yet
- Polling group hasn't discovered the note yet

## Questions for User

1. **When did tests last pass?** Was there a clean test run before the storage refactor work started?

I believe that the v0.2.4 tag, these passed (or at least almost all of them did, flaky tests flaking and such)

2. **Should I focus on one failing test first?** For example, run `simple-sync-test.spec.ts` with maximum logging to see the actual sequence of events?
   fix the simple ones first, indeed. I expect that fixing one will fix many.

3. **Are there known timing issues?** The user mentioned "things did break for a while" during storage changes. Were tests passing at some point during the refactor?
   They should have been... Famous last words(TM)

4. **Should I check if tests were modified to pass during the breakage?** The user suspects tests may have been "fixed" to pass when the system was broken. Should I examine git history of specific failing tests to see if assertions were weakened?
   Yes please do.

## Proposed Next Steps

1. Fix the obvious selector issues (Category 1)
2. Pick one simple failing test (e.g., `simple-sync-test.spec.ts`)
3. Add extensive logging and run it locally to see what's actually happening
4. Determine if it's:
   - A timing issue (add longer waits)
   - A real bug (CRDT not persisting)
   - A test issue (wrong expectations)
5. Based on findings, fix systematically

## Do you want me to:

A. Start fixing the obvious issues and see if that reduces failures?
B. Pick one test and do deep investigation first?
C. Check git history of failing tests to see if they were weakened during the breakage?
D. Something else?
