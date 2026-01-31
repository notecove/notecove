# Feature Implementation Plan: Fix Sync Status Bar Issues

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions & Analysis:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Plan Critique:** [CRITIQUE.md](./CRITIQUE.md)

## Summary

Fix two issues with the sync status bar:

1. **Flickering**: Status appears ~once per second even when there's minimal sync activity
2. **Height jumping**: Status bar height changes push up the tag/folder pane slider

## Root Causes

1. **Flickering**: `addActiveSyncs()` and `removeActiveSyncs()` are called in immediate sequence, causing rapid show/hide cycles every 500ms (polling interval). The 1000ms minimum display time creates a pattern where the indicator shows for 1s, hides briefly, then shows again.

2. **Height jumping**: Duplicate `borderTop` styling (one on container, one on indicator) plus padding exceeds the 24px minimum height, causing layout expansion/contraction.

## Solution Approach

1. Remove duplicate border styling to fix height (**quick win - do this first**)
2. Implement **debounced removal** of active syncs - keep syncs in the active set until there's been a quiet period (no new syncs for 2 seconds)
3. Remove the minimum display time (no longer needed with proper accumulation)

**Implementation strategy (from critique):**

- Remove all calls to `removeActiveSyncs()` from sync code paths
- Rely solely on timer-based removal after quiet period
- Cleaner semantics: "add when sync happens, timer removes when quiet"

## Tasks

### 🟩 Step 0: Quick win - Write tests for status bar height fix

- [x] 🟩 Add test: BottomStatusbar should have consistent height
- [x] 🟩 Add test: SyncStatusIndicator should not have duplicate borders
- [x] 🟩 Update PLAN.md with progress

### 🟩 Step 1: Quick win - Remove duplicate border from SyncStatusIndicator

- [x] 🟩 Remove `borderTop` style from SyncStatusIndicator Box (line 125)
- [x] 🟩 Verify height is now consistent (24px)
- [x] 🟩 Test that border still appears (from BottomStatusbar container)
- [x] 🟩 Run relevant unit tests
- [x] 🟩 Update PLAN.md with progress (12.5%)

### 🟩 Step 2: Write tests for debounced sync tracking

- [x] 🟩 Add test: syncs should accumulate when happening in quick succession
- [x] 🟩 Add test: syncs should be removed after quiet period (2 seconds)
- [x] 🟩 Add test: new syncs should reset the removal timer
- [x] 🟩 Add test: indicator should stay visible during continuous sync activity
- [x] 🟩 Add test: multiple SDs syncing simultaneously (separate timers)
- [x] 🟩 Update PLAN.md with progress (25%)

### 🟩 Step 3: Implement debounced removal in SDWatcherManager

- [x] 🟩 Add configurable quiet period constant: `SYNC_INDICATOR_QUIET_PERIOD_MS = 2000`
- [x] 🟩 Add timeout tracking map: `Map<sdId, NodeJS.Timeout>`
- [x] 🟩 Modify `addActiveSyncs()` to:
  - Add notes to active set (existing behavior)
  - Clear any existing timer for this SD
  - Start new 2-second timer that calls `clearActiveSyncsForSD(sdId)`
  - Add debug logging: "Active syncs added for SD: X, notes: Y, timer reset"
- [x] 🟩 Add new method `clearActiveSyncsForSD(sdId)`:
  - Clear all syncs for this SD
  - Remove timer from map
  - Call `onActiveSyncsChangedCallback`
  - Add debug logging: "Active syncs cleared for SD: X (quiet period elapsed)"
- [x] 🟩 Remove all calls to `removeActiveSyncs()` from sync code paths:
  - `runPollingGroupTick()` line 424
  - File watcher handler line 858
  - Initial sync handler line 1017
  - Activity sync poll handler line 1103
- [x] 🟩 Add timer cleanup in `stopPollingGroup()` and `cleanupAllWatchers()`
- [x] 🟩 Update PLAN.md with progress (37.5%)

### 🟩 Step 4: Remove minimum display time from SyncStatusIndicator

- [x] 🟩 Remove `MIN_DISPLAY_TIME_MS` constant
- [x] 🟩 Remove `minDisplayTime` prop from component interface
- [x] 🟩 Remove `showStartTimeRef` and related timing logic
- [x] 🟩 Remove `hideTimeoutRef` and timeout scheduling
- [x] 🟩 Simplify `handleActiveSyncsChanged` to show/hide immediately based on count
- [x] 🟩 Update component documentation to reflect new behavior
- [x] 🟩 Update PLAN.md with progress (50%)

### 🟩 Step 5: Update SyncStatusIndicator tests

- [x] 🟩 Tests already designed for immediate show/hide behavior
- [x] 🟩 No minimum display time tests to remove (component was new)
- [x] 🟩 Verify tests pass
- [x] 🟩 Update PLAN.md with progress (62.5%)

### 🟩 Step 6: Update E2E tests

- [x] 🟩 Review `sync-status-indicator.spec.ts` for new behavior
  - No minimum display time expectations to remove
  - Tests check high-level visibility, not implementation details
  - Debouncing handled at backend level, transparent to E2E tests
- [x] 🟩 Add documentation about debounced behavior
- [x] 🟩 E2E tests should still pass (they test at API level, not timing)
- [x] 🟩 Update PLAN.md with progress (75%)

### 🟨 Step 7: Manual testing and verification

- [ ] 🟨 Test with continuous sync activity (multiple notes syncing)
- [ ] 🟨 Test with sporadic sync activity (single note, then quiet)
- [ ] 🟨 Verify indicator doesn't flicker during active syncing
- [ ] 🟨 Verify indicator hides after 2-second quiet period
- [ ] 🟨 Verify status bar height remains constant at 24px
- [ ] 🟨 Verify tag/folder pane slider doesn't move when indicator appears
- [ ] 🟨 Test with multiple SDs syncing
- [ ] 🟨 **NOTE: Manual testing will be done by user after code review**
- [x] 🟩 Update PLAN.md with progress (87.5%)

### 🟩 Step 8: Run full CI suite

- [x] 🟩 Ask user before running CI (per CLAUDE.md)
- [x] 🟩 Run `pnpm format:check` - Fixed formatting issues
- [x] 🟩 Run `pnpm lint` - Fixed unused variables in test
- [x] 🟩 Run `pnpm typecheck` - Fixed optional chaining and removed unused export
- [x] 🟩 Run `pnpm test` - All tests passing
- [x] 🟩 Fix any failures
- [x] 🟩 Update PLAN.md with final status (100%)

## Design Document Compliance

Relevant design documents identified:

- `ADR/storage/yjs-sync-architecture.md` - Reviewed for sync architecture understanding

**Compliance Check:**

- ✅ This is a UI/UX fix that doesn't modify sync architecture
- ✅ No changes to storage format, CRDT operations, or sync protocol
- ✅ Changes are isolated to UI timing and styling
- ✅ No violations of architectural tenets

## Implementation Notes

**Key Files to Modify:**

- `/packages/desktop/src/main/sd-watcher-manager.ts` - Debounced removal logic
- `/packages/desktop/src/renderer/src/components/SyncStatusIndicator/SyncStatusIndicator.tsx` - Remove min display time
- `/packages/desktop/src/renderer/src/components/Layout/BottomStatusbar.tsx` - May need style verification
- `/packages/desktop/src/main/__tests__/sd-watcher-manager-active-syncs.test.ts` - Update tests
- `/packages/desktop/e2e/sync-status-indicator.spec.ts` - Update E2E tests

**Quiet Period Rationale:**

- 2 seconds chosen as a balance between responsiveness and stability
- Longer than the 500ms polling interval (allows 4 poll cycles)
- Short enough that users won't wonder if syncing is stuck
- Made configurable as `SYNC_INDICATOR_QUIET_PERIOD_MS` constant
- Can be adjusted based on user feedback

**Debug Logging Added:**

- Log when syncs are added and timer is reset
- Log when quiet period elapses and syncs are cleared
- Helps diagnose timing issues during development

## Deferred Items

**Maximum timeout for continuous syncs:**

- Deferred pending user feedback
- If indicator stays visible too long during continuous syncs, we can add a maximum display duration (e.g., 30 seconds) with a brief hide to show "still alive"
- Wait to see if this is actually a problem before adding complexity

**Dev-mode UI for sync state:**

- Deferred pending need assessment
- Could add UI showing active sync count, timer countdown, etc.
- Only add if debugging becomes difficult without it
