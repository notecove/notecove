# Plan Critique - Phase 3

## Ordering Analysis

**Current order:** Backend changes (steps 1-2) → Frontend changes (steps 3-6) → E2E tests → Manual testing → CI

**Issues identified:**

1. **Steps 3-6 (frontend) are independent of steps 1-2 (backend)**
   - The border fix (steps 5-6) is completely independent and trivial
   - The minimum display time removal (steps 3-4) depends on backend changes for correctness
   - Current ordering is sequential when these could be parallelized or reordered

2. **Feedback loop consideration:**
   - Border fix is simple and gives immediate visual feedback
   - Debouncing is complex and requires backend + frontend coordination
   - Better to get quick wins first, then tackle complex issues

**Recommended reordering:**

1. Fix the border issue FIRST (current steps 5-6) - immediate visual improvement
2. Then implement debouncing (current steps 1-2) - complex backend work
3. Then remove minimum display time (current steps 3-4) - depends on debouncing
4. Then E2E/manual/CI testing

This gives us something testable immediately, then builds up the complex fix.

## Debug Tools Assessment

**Current plan lacks debug tooling:**

- No visibility into when timers fire
- No logging for sync add/remove/debounce operations
- Hard to diagnose if 2-second delay is appropriate

**Recommendations:**

1. Add debug logging in `addActiveSyncs` and the debounced removal
2. Consider dev-mode UI showing:
   - Number of active syncs
   - Time until removal (countdown)
   - Whether timer is active
3. Add test instrumentation events (already have some via `test:activity-watcher-debug`)

## Missing Items

**1. Maximum timeout for continuous syncs**

- Problem: If syncs keep arriving (e.g., active editing in another instance), indicator could stay visible indefinitely
- Risk: User might think app is stuck syncing
- Recommendation: Add a maximum display duration (e.g., 30 seconds) before forcing a brief hide to show "still alive"
- Decision: **Defer to user feedback** - let's see if this is actually a problem first

**2. Implementation detail needs clarification**

- Step 2 says "modify removeActiveSyncs() to schedule removal after 2-second delay"
- But this changes the semantics: function name says "remove" but it doesn't remove immediately
- Two approaches:
  - **A**: Change call sites to not call `removeActiveSyncs` at all, rely solely on timer
  - **B**: Change `removeActiveSyncs` implementation to debounce (keep call sites the same)
- Recommendation: **Approach A** is cleaner - remove the immediate `removeActiveSyncs` calls from sync code paths
- The debounce timer should be the ONLY way syncs are removed

**3. Multi-SD interaction testing**

- What if SD A and SD B both have active syncs?
- Should they share a timer or have separate timers?
- Current implementation has per-SD sets, so separate timers make sense
- Recommendation: Add test for multiple SDs syncing simultaneously

**4. Race condition consideration**

- What if removal timer fires while new sync is being added?
- Need to ensure proper locking/ordering
- Recommendation: Ensure timer cancellation happens before adding new syncs

## Risk Assessment

**Risk 1: 2-second delay might be too long/short**

- Mitigation: Make it configurable for testing, settle on value after manual testing
- Could expose as hidden setting for power users

**Risk 2: Indicator shows stale count during debounce**

- Example: 3 notes sync, 2 complete quickly, indicator still shows "Syncing 3 notes"
- Current plan: Don't remove from active set until quiet period, so count is "correct" (accumulated)
- This is actually desired behavior - shows total activity, not instantaneous state

**Risk 3: Frontend receives stale sync counts**

- Main process broadcasts sync changes to all renderer windows
- If removal is debounced, renderer sees syncs stay in "active" state longer
- This is correct behavior - we WANT the indicator to stay visible longer
- No mitigation needed

**Risk 4: Timer cleanup on shutdown**

- If timers are running when app closes, need to clean them up
- Plan includes cleanup in `stopPollingGroup()` and `close()`
- Good!

## Design Document Compliance Audit

**Documents reviewed:**

- ✅ `ADR/storage/yjs-sync-architecture.md` - Reviewed in full

**Compliance findings:**

1. **No protocol changes** ✅
   - Plan only affects UI timing and styling
   - No changes to Y.Doc, state vectors, or CRDT operations
   - No changes to IPC protocol or sync coordination

2. **No storage format changes** ✅
   - No changes to CRDT log files
   - No changes to database schema
   - No changes to vector clocks or watermarks

3. **Respects architectural boundaries** ✅
   - Backend changes isolated to `SDWatcherManager` (main process)
   - Frontend changes isolated to React components (renderer)
   - IPC layer unchanged (uses existing `sync:activeSyncsChanged` event)

4. **No violations found** ✅

**Conclusion:** Plan fully complies with architectural tenets. Changes are UI-only and don't affect sync semantics.

## Implementation Clarifications Needed

**Question for Step 2 implementation:**

The current sync code does:

```typescript
const reloadedItems = await activitySync.syncFromOtherInstances();
if (reloadedItems.size > 0) {
  this.addActiveSyncs(sdId, reloadedItems);
}
// ... process ...
if (reloadedItems.size > 0) {
  this.removeActiveSyncs(sdId, reloadedItems); // ← THIS IS THE PROBLEM
}
```

Two implementation approaches:

**Approach A: Remove the calls to `removeActiveSyncs`**

- Don't call `removeActiveSyncs` in sync code paths at all
- Rely solely on timer to clear syncs after quiet period
- Cleaner semantics: "add when sync happens, timer removes after quiet"

**Approach B: Change `removeActiveSyncs` to debounce**

- Keep call sites the same, but change implementation
- Function becomes "schedule removal after delay" instead of "remove now"
- Weird semantics: function name says "remove" but it doesn't remove immediately

**Recommendation: Approach A**

- Clearer intent: we're not trying to remove immediately anymore
- Simpler: one path for removal (timer) instead of two (timer + explicit calls)
- Less confusing: function does what its name says

This means Step 2 should be updated to:

1. Add timeout tracking map: `Map<sdId, NodeJS.Timeout>`
2. Modify `addActiveSyncs()` to:
   - Add notes to active set
   - Clear any existing timer for this SD
   - Start new timer (2 seconds) that will call new `clearActiveSyncsForSD(sdId)`
3. Remove all calls to `removeActiveSyncs()` from sync code paths
4. Keep `removeActiveSyncs()` for external use (or remove it entirely if unused)
5. Add `clearActiveSyncsForSD(sdId)` that actually removes syncs

## Summary of Recommendations

1. **Reorder steps:** Border fix first (quick win), then debouncing (complex)
2. **Add debug logging:** Track timer lifecycle and sync add/remove operations
3. **Clarify implementation:** Use Approach A (remove `removeActiveSyncs` calls, rely on timer)
4. **Add test:** Multiple SDs syncing simultaneously
5. **Defer maximum timeout:** Wait for user feedback before adding complexity
6. **Add Step 0:** Make quiet period configurable (const at top of file)

## Design Compliance Summary

**Checked Documents:**

- ✅ `ADR/storage/yjs-sync-architecture.md` - No violations

**Compliance Status:** ✅ PASS

- No protocol changes
- No storage changes
- Respects architectural boundaries
- UI-only modifications
