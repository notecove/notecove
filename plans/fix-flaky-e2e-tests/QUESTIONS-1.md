# Flaky E2E Test Analysis - Questions & Findings

## Executive Summary

After analyzing 41 failing E2E tests, test logs, sync system architecture (ActivitySync, CRDT Manager, FileSyncSimulator), I've identified several distinct categories of failures and potential root causes. Many failures share common patterns related to timing, synchronization, and test infrastructure.

## Key Findings

### 1. Sync Timing Race Conditions

**Pattern Observed in Logs:**

```
[ActivitySync] CRDT log for instance X not ready (expected seq N), attempt 10, will retry after 15000ms
...timeout after max attempts
```

**Root Cause:** The ActivitySync has a finite retry budget (up to ~60 seconds cumulative), but cloud sync simulation can sometimes exceed this window. When CRDT files don't arrive in time:

- Activity logs sync fast (200-500ms)
- CRDT logs sync slower (500-1500ms)
- But the test's `waitForTimeout` and `waitForSDSync` don't guarantee the UI has processed the sync

**Affected Tests:** All cross-machine-sync tests, multi-sd-cross-instance tests

### 2. UI State Not Updating After Sync

**Pattern Observed:**

```
expect(locator).toBeVisible({ timeout: 5000 }) failed
Error: element(s) not found
```

**Root Cause:** Even after `waitForSDSync` confirms files are identical, the UI may not have:

1. Detected the activity log change (polling interval)
2. Loaded the CRDT files
3. Re-rendered the component

**Affected Tests:** Note title sync, notes list visibility tests

### 3. Truncated/Partial File Sync

**Pattern Observed in Logs:**

```
Truncated record: expected 4033 bytes, have 3085
CRDT Manager: Transient error loading note (attempt N/8), retrying
```

**Root Cause:** FileSyncSimulator has `partialSyncProbability` that can cause files to be written incompletely. The CRDT system retries, but:

- Retries have exponential backoff that can take too long
- Partial sync completions are scheduled with random delays

### 4. Note Content Persistence Issues

**Pattern Observed:**

```
expect(editorContent).toContain('This should persist')
...actual content was empty or different
```

**Root Cause:** Possible race between:

- Editor unmount cleanup
- Content save to CRDT
- Note switching timing
- The `loading` flag not preventing premature content extraction

**Affected Tests:** note-switching.spec.ts tests

### 5. Missing Coordination Points

**Current Architecture Problem:** Tests use `waitForTimeout` and `waitForSDSync` but lack a way to:

1. Know when the ActivitySync has processed all pending entries
2. Know when the UI has re-rendered with new data
3. Wait for a specific sync operation to complete end-to-end

---

## Questions

### Q1: Test Reliability vs Production Accuracy Trade-off

The FileSyncSimulator introduces realistic delays (500-6000ms) and partial syncs. This is great for testing real-world scenarios but makes tests flaky.

**Options:**

1. **Faster sync for tests:** Reduce sync delays to near-zero for most tests, keep slow/sloppy tests as a separate "stress test" suite
2. **Deterministic sync:** Add a "flush" mechanism to FileSyncSimulator that completes all pending syncs immediately
3. **Coordination points:** Add IPC endpoints that tests can poll/await to know when sync is complete

**Question:** Which approach do you prefer, or should we combine multiple?

The goal is to retain their faithfulness to testing production-like delays, which do you recommend?

**Recommendation:** Combine Options 2 and 3. Keep production-like delays but add:

1. A `barrier()` method on FileSyncSimulator that blocks until all pending syncs complete
2. A `waitForSyncBarrier()` test helper that:
   - Calls `barrier()` on the simulator
   - Waits for ActivitySync to finish processing
   - Returns only when the system is quiescent

This preserves realistic timing during normal operation but gives tests deterministic checkpoints.

### Q2: UI Sync Awareness

Tests often fail because they check the UI before it's updated, even though files have synced.

**Options:**

1. **Longer static timeouts:** Simple but slow and still flaky
2. **Sync status API:** Expose `pendingSyncCount` from ActivitySync to renderer and wait for it to reach 0
3. **Sync completion events:** Fire an event when a specific note has been synced and loaded
4. **Test-only hooks:** Add `window.electronAPI.testing.waitForSync(noteId)` that tests can await

**Question:** Which mechanism would best balance test reliability with minimal production code changes?

I'd rather have test reliability -- as long as we're still testing the real production-like scenarios. What do you recommend?

**Recommendation:** Combine Options 2, 3, and 4:

1. **Expose sync status** (Option 2): Add `getPendingSyncCount()` IPC endpoint so tests can poll
2. **Test-only hook** (Option 4): Add `window.electronAPI.testing.waitForNoteSync(noteId)` that:
   - Polls `getPendingSyncCount()` until 0
   - Waits for ActivitySync.waitForPendingSyncs()
   - Triggers a forced re-render check (wait for next React commit)
3. **Use Playwright's retrying assertions** for final UI checks as defense-in-depth

The key insight: we need to wait for the entire pipeline (file sync → activity detection → CRDT reload → UI render), not just individual stages.

### Q3: Cross-Instance vs Cross-Machine Tests

I notice two patterns:

1. **Cross-instance tests:** Two Electron apps sharing the SAME SD directory (multi-sd-cross-instance.spec.ts)
2. **Cross-machine tests:** Two Electron apps with DIFFERENT SD directories + FileSyncSimulator (cross-machine-sync-\*.spec.ts)

The second pattern is more realistic but more complex. Should we:

1. Fix both patterns equally
2. Focus on one pattern first
3. Consider merging/simplifying test infrastructure

I want both. So #1

### Q4: Note-Switching Tests

These tests (note-switching.spec.ts) fail with content persistence issues that seem unrelated to sync. They test rapid note switching and content preservation.

**Question:** Are these failures related to the sync system, or is there a separate editor/CRDT bug? Should I investigate these separately?

Probably a different bug if I had to guess.

### Q5: Sloppy Sync Test Suite

The "sloppy sync" tests (cross-machine-sync-deletion-sloppy.spec.ts) intentionally use 50% partial sync probability. These are inherently flaky by design.

**Options:**

1. Mark as `test.skip()` for CI, run manually
2. Use `test.flaky()` annotation
3. Reduce partial sync probability for CI
4. Re-architect to be deterministic

**Question:** What's your expectation for these stress tests in CI?

Rearchitect to be more deterministic. Like come up with one fixed schedule that has been generated randomly (but we play that same sequence every time), that we know finishes within certain time constraints. This isn't necessarily what you want to do, but an idea of the sorts of things we might consider.

### Q6: Scroll Position Tests

Four tests fail in scroll-position-recall.spec.ts. These seem unrelated to sync.

**Question:** Are scroll position failures a known issue? Should I address them in this effort or separately?

I want to get all tests fixed, even though it is a different class of failure.

### Q7: Profile Picker and Web Server Tests

A few miscellaneous tests fail:

- `profile-picker.spec.ts:172` - --profile flag test
- `web-server.spec.ts:237` - authentication test

**Question:** Are these related to sync or separate issues?

## almost certainly separate issues, but still deal with them.

## Proposed Investigation Next Steps

1. **Categorize failures** into:
   - Sync timing issues (fixable with coordination)
   - UI update timing (fixable with sync-aware waiting)
   - Genuine bugs (need code fixes)
   - Test infrastructure issues (need test changes)

2. **For sync timing issues**, propose a coordination mechanism where:
   - Tests can "flush" the simulator to complete all pending syncs
   - Tests can await UI acknowledgment of sync completion
   - ActivitySync exposes status that tests can poll

3. **For UI timing issues**, propose:
   - Test helpers that wait for specific conditions
   - Playwright's retrying assertions (already used in some tests)
   - Custom `waitForSync` helpers that combine file sync + UI update

---

## Architecture Diagram (Current State)

```
Instance A                              Instance B
    |                                       |
    v                                       v
+--------+                            +--------+
| Editor | ---> CRDT Update           | Editor |
+--------+        |                   +--------+
    |             v                       ^
    |       +---------+                   |
    |       | Storage | (SD-A)            |
    |       | Manager |                   |
    |       +---------+                   |
    |             |                       |
    |             v                       |
    |       +----------+                  |
    |       | Activity |                  |
    |       | Logger   |                  |
    |       +----------+                  |
    |             |                       |
    |             v                       |
    |    +-----------------+              |
    |    | FileSyncSimulator|             |
    |    | (200-6000ms delay)|            |
    |    +-----------------+              |
    |             |                       |
    |             v                       |
    |       +---------+                   |
    |       | Storage | (SD-B)            |
    |       | Manager |                   |
    |       +---------+                   |
    |             |                       |
    |             v                       |
    |       +----------+                  |
    |       | Activity |                  |
    |       | Sync     | --> reloadNote --+
    |       +----------+
    |             |
    |       (100ms-30s retries with exp backoff)
```

**Problem Areas:**

1. No feedback from FileSyncSimulator to tests about completion
2. No feedback from ActivitySync to tests about sync completion
3. UI refresh timing after CRDT reload is unpredictable

---

## Summary of Decisions

| Question             | Decision                                                |
| -------------------- | ------------------------------------------------------- |
| Q1 - Sync Timing     | Combine barrier mechanism + coordination points         |
| Q2 - UI Sync         | Test-only hooks + sync status API + retrying assertions |
| Q3 - Test Patterns   | Fix both cross-instance and cross-machine equally       |
| Q4 - Note Switching  | Investigate as separate bug class                       |
| Q5 - Sloppy Sync     | Re-architect with deterministic replay schedules        |
| Q6 - Scroll Position | Include in this fix effort                              |
| Q7 - Misc Tests      | Include in this fix effort                              |

Proceeding to Phase 2: Plan Creation.
