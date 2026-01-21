# Next Steps - Test Fixing Strategy

## What I've Done So Far

1. ✅ Analyzed 111 failing tests (43 failed + 19 flaky → failed)
2. ✅ Checked git history since v0.2.4 - tests were NOT weakened during breakage
3. ✅ Identified main pattern: empty editors when content is expected
4. ✅ Fixed one obvious bug: button selector in `crdt-persistence-debug.spec.ts`
   - Changed `button[aria-label="Create new note"]` → `button[title="Create note"]`

## Key Finding

The persistence bug (commit `73eef8aa`) was fixed on Jan 19 (commit `de1a06cd`), but tests are still failing. Since test expectations haven't been weakened, these are **legitimate failures**.

## Current Hypothesis

The empty editor failures are likely caused by one of these:

### Theory A: Timing Issues

- CRDT operations are async (debouncing, file I/O, activity logging)
- Tests don't wait long enough for persistence
- Recent storage changes (sharding, Base32 IDs, activity log format) may have increased latency

### Theory B: Snapshot Creation Timing

- Content typed in editor
- Test waits 2 seconds
- Snapshot not yet created
- Files copied/synced with incomplete state
- Instance 2 loads empty/partial content

### Theory C: ensureDefaultNote Interference

- If default note loads empty, `ensureDefaultNote()` repopulates welcome content
- This could overwrite or interfere with test content
- Explains why debug test showed welcome content mixed with test content

## Recommended Approach

### Step 1: Run One Test Locally with Logging ⬅ **DO THIS NEXT**

Run `simple-sync-test.spec.ts` locally because:

- It's the simplest failing test
- It has clear, minimal setup
- It explicitly copies all files (simulating perfect sync)
- Should work if persistence is working correctly

**What to check:**

1. Does instance 1 actually persist the content?
2. Are CRDT log files created?
3. Are snapshots created?
4. What does instance 2 actually load?
5. Are there any errors in the console?

**How to run:**

```bash
cd packages/desktop
pnpm test:e2e e2e/simple-sync-test.spec.ts
```

### Step 2: Based on Findings

**If content persists in instance 1 but not instance 2:**

- Check snapshot creation timing
- Check if files are fully written before copy
- Check if ensureDefaultNote is interfering

**If content doesn't persist in instance 1:**

- Persistence bug not fully fixed
- Need to investigate why CRDT updates aren't being saved

**If it's a timing issue:**

- Increase wait times in tests
- Add explicit wait for snapshot creation
- Add wait for CRDT file flush

### Step 3: Apply Fixes Systematically

Once we understand the root cause:

1. Fix the core issue (timing, persistence, or loading)
2. Apply same fix pattern to all failing tests
3. Run full test suite

## Open Questions

1. **When are snapshots created?**
   - After N edits?
   - On a timer?
   - On app shutdown?
   - On note switch?

2. **What's the debounce time for activity logging?**
   - Tests wait 2 seconds, is that enough?

3. **Does the 2-second wait in simple-sync-test account for:**
   - Debounced update handler
   - CRDT update writing to log
   - Snapshot creation
   - File system flush

## My Recommendation

Run the simple-sync-test locally with verbose logging to see the actual sequence of events. This will tell us if it's:

- A real persistence bug
- A timing issue
- A test infrastructure issue

Should I proceed with running that test locally?
