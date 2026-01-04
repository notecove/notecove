# Plan Critique - Staff Engineer Review

## Ordering Issues

### Issue 1: Late Feedback Loop for Infrastructure

**Problem:** Phase 1 builds ALL infrastructure (barrier, IPC, helpers, deterministic replay) before Phase 2 updates ANY tests. If the barrier approach doesn't work, we've wasted effort.

**Recommendation:** Insert a validation step after Step 1.3:

- Pick ONE simple cross-machine-sync test
- Update it to use the new helpers
- Verify it passes reliably (run 5 times)
- Only then proceed with remaining infrastructure (Step 1.4) and test updates

### Issue 2: Independent Phases Could Be Parallelized

**Problem:** Phases 4, 5, and 6 are independent of Phases 1-3 but are sequenced after them.

**Recommendation:** If time is critical, these could be worked on in parallel:

- Phases 1-3: Sync infrastructure (main effort)
- Phases 4-6: Bug fixes (can be interleaved)

However, fixing sync issues first may reveal that some Phase 4-6 failures are actually sync-related. **Suggested order is fine for a single-person effort.**

## Feedback Loop Improvements

### Improvement 1: Quick Verification First

**Add Step 0:** Before building infrastructure, verify which tests actually fail consistently:

```bash
# Run each failing test 3 times in isolation
for test in critical-bugs cross-instance-bugs ...; do
  pnpm test:e2e --grep "$test" --repeat-each=3
done
```

Some tests may:

- Pass in isolation (indicates interference between tests)
- Fail inconsistently (true flakiness)
- Fail consistently (deterministic bugs)

This categorization informs priority.

### Improvement 2: Incremental Test Verification

**Add to each Phase 2-3 step:** After updating each test file, run it 3 times to verify stability before moving to the next file. Don't batch all updates and then test.

## Debug Tools Assessment

### Missing: Enhanced Logging Mode

**Problem:** When tests fail, we need detailed logs to diagnose. Current logging may not capture enough.

**Recommendation:** Add a debug logging mode for sync infrastructure:

- Log every file sync event with timestamps
- Log every ActivitySync state change
- Log UI re-render triggers
- Make this toggleable via env var: `DEBUG_SYNC=1`

### Missing: Test Artifacts

**Problem:** Failed tests should save diagnostic artifacts.

**Recommendation:** Already handled by Playwright's built-in screenshot/video on failure. Verify this is enabled in playwright.config.ts.

## Missing Items

### Missing 1: Test Isolation Verification

Add a step to verify tests don't interfere with each other:

- Each test should clean up its temp directories
- Each test should use unique instance IDs
- Verify no shared state between tests

### Missing 2: Timeout Handling for Barrier

The barrier mechanism needs a timeout to avoid hanging tests:

```typescript
async barrier(timeoutMs: number = 30000): Promise<void>
```

### Missing 3: Website Documentation Check

Per the workflow, I should check if this affects website documentation.

**Finding:** This is a test infrastructure fix. No user-facing features are added/removed/changed. **No website documentation updates needed.**

## Risk Assessment Additions

| Risk                                         | Likelihood | Impact | Mitigation                                        |
| -------------------------------------------- | ---------- | ------ | ------------------------------------------------- |
| Barrier hangs indefinitely                   | Medium     | High   | Add timeout parameter with default 30s            |
| Tests pass individually, fail together       | Medium     | Medium | Verify test isolation, check for shared state     |
| Infrastructure changes break production sync | Low        | High   | Infrastructure is test-only; no production impact |
| Some failures are environment-specific       | Medium     | Medium | Run on fresh CI environment after local fixes     |

## Questions Arising from Plan

### Q1: Should we add timeout handling to barrier()?

The plan doesn't specify timeout behavior. If FileSyncSimulator has a bug and never completes a sync, barrier() would hang forever.

**Recommendation:** Yes, add `barrier(timeoutMs = 30000)` with informative error on timeout.

yes

### Q2: Should we run a baseline test before starting?

We should capture the current failure state precisely. The 41 failures in the log may change if we re-run today.

**Recommendation:** Yes, add Step 0 to capture baseline.

yes

### Q3: Test artifact preservation

Are test artifacts (screenshots, videos, traces) being saved for failed tests?

**Action needed:** Verify playwright.config.ts settings.

## yes

## Recommended Plan Modifications

1. **Add Phase 0: Baseline & Categorization**
   - Run each failing test in isolation 3 times
   - Categorize as: consistent failure / flaky / passes in isolation
   - Document baseline in `BASELINE.md`

2. **Add Step 1.3.5: Early Validation**
   - Pick one test, apply new helpers, verify works
   - Run 5 times to check stability
   - Only proceed if validation passes

3. **Add timeout to barrier mechanism** (Step 1.1)

4. **Add debug logging infrastructure** (new Step 1.0)

5. **Verify test isolation** as part of Phase 0

---

## Conclusion

The plan structure is solid. The main gaps are:

1. No early validation step (build everything before testing anything)
2. No timeout handling for barrier
3. No baseline capture before starting
4. No debug logging infrastructure for diagnosing failures

These should be addressed before implementation.
