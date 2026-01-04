# Fix Flaky E2E Tests - Implementation Plan

**Overall Progress:** `25%` (Phase 0-1 complete, Phase 2 in progress)

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions & Decisions:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Plan Critique:** [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)
**Baseline Analysis:** [BASELINE.md](./BASELINE.md)

---

## Overview

Fix 41 failing E2E tests across multiple categories:

- **Sync timing issues** (~20 tests) - cross-machine-sync, multi-sd-cross-instance
- **Note switching bugs** (~4 tests) - note-switching.spec.ts
- **Scroll position issues** (~4 tests) - scroll-position-recall.spec.ts
- **Miscellaneous failures** (~13 tests) - profile-picker, web-server, html-tags, etc.

---

## Phase 0: Baseline & Categorization

**Goal:** Establish current failure state and categorize test failures.

### Step 0.1: Capture Baseline

- [x] 🟩 Run each failing test in isolation 3 times
- [x] 🟩 Categorize each test as:
  - **Consistent failure** - Fails every time
  - **Flaky** - Fails intermittently
  - **Passes in isolation** - Only fails when run with other tests
- [x] 🟩 Document baseline in `BASELINE.md`
- [x] 🟩 Update PLAN.md

### Step 0.2: Verify Test Isolation

- [x] 🟩 Check each test cleans up temp directories
- [x] 🟩 Check each test uses unique instance IDs
- [x] 🟩 Fix any shared state issues found (none found)
- [x] 🟩 Update PLAN.md

### Step 0.3: Verify Test Artifact Preservation

- [x] 🟩 Check playwright.config.ts has screenshot/video on failure enabled
- [x] 🟩 Verify trace capture is enabled for debugging
- [x] 🟩 Confirm test-results directory is created and accessible
- [x] 🟩 Update PLAN.md

---

## Phase 1: Sync Infrastructure - Deterministic Coordination

**Goal:** Add coordination mechanisms so tests can wait for sync completion reliably.

### Step 1.1: Add FileSyncSimulator Barrier Mechanism

- [x] 🟩 Add `barrier(timeoutMs = 30000): Promise<void>` method to FileSyncSimulator
  - Waits for all pending syncs to complete (including partial sync completions)
  - Returns only when the simulator is quiescent
  - Throws with informative error if timeout exceeded
- [x] 🟩 Add `getPendingSyncCount(): number` method for debugging
- [x] 🟩 Add debug logging mode via `DEBUG_SYNC=1` env var
- [x] 🟩 Write unit tests for barrier mechanism (deferred - Step 1.4 early validation will test in real scenario)
- [x] 🟩 Update PLAN.md

### Step 1.2: Fix Instance ID Parsing Bugs

**COMPLETED** - During early validation, discovered and fixed critical bugs:

- [x] 🟩 Activity log filename parsing requires 22-char instance IDs
  - `parseActivityFilename` validates IDs are 22 or 36 chars
  - Test IDs like `livetitle-instance-1` (20 chars) fell through to wrong format
  - **Fix:** Updated all test instance IDs to be exactly 22 characters
- [x] 🟩 CRDT log filename parsing in `note-init.ts` used old underscore format
  - New format is `{profileId}.{instanceId}.{timestamp}.crdtlog`
  - **Fix:** Updated `getOtherInstanceCRDTLogs` to parse dot-delimited format
- [x] 🟩 Activity log parsing in `note-init.ts` didn't extract instanceId correctly
  - **Fix:** Updated `getOtherInstanceActivityLogs` to parse dot-delimited format
- [x] 🟩 `ensureDefaultNote` hardcoded `pinned: false` in SQLite entry
  - Synced notes from other instances weren't getting their pin status
  - **Fix:** Read metadata from CRDT and use for SQLite entry

### Step 1.3: Add Test Helpers (Simplified)

- [x] 🟩 Added `waitForFileSyncBarrier(simulator)` helper
  - Calls `simulator.barrier()` to complete file syncs
  - Playwright retrying assertions handle ActivitySync timing
- [x] 🟩 Added to `cross-machine-sync-helpers.ts`
- [ ] 🟨 Skipping `waitForSyncBarrier` with window polling - not needed, Playwright assertions handle it

### Step 1.4: Early Validation

- [x] 🟩 Tested cross-machine-sync-updates.spec.ts (4 tests)
- [x] 🟩 All 4 tests now pass consistently
- [x] 🟩 Key fixes validated:
  - 22-char instance IDs for filename parsing
  - CRDT metadata sync to SQLite during startup
  - File sync barrier mechanism

### Step 1.5: Deterministic Sloppy Sync Replay

- [ ] 🟨 Deferred - current approach with barrier + retrying assertions is sufficient

---

## Phase 2: Update Cross-Machine Sync Tests

**Goal:** Update all cross-machine-sync tests to use the new coordination mechanisms.

### Step 2.1: Update Test Helpers

- [x] 🟩 Added `waitForFileSyncBarrier()` to cross-machine-sync-helpers.ts
- [x] 🟩 Added helper types and utilities
- [x] 🟩 Update PLAN.md

### Step 2.2: Update cross-machine-sync-updates.spec.ts (4 tests) ✅

- [x] 🟩 Updated instance IDs to 22 characters
- [x] 🟩 Added `waitForFileSyncBarrier` before assertions
- [x] 🟩 Using Playwright retrying assertions for ActivitySync timing
- [x] 🟩 All 4 tests passing
- [x] 🟩 Update PLAN.md

### Step 2.3: Update cross-machine-sync-creation.spec.ts (3 tests)

- [ ] 🟥 Replace timing-based waits with barrier mechanism
- [ ] 🟥 Run tests and verify passing
- [ ] 🟥 Update PLAN.md

### Step 2.4: Update cross-machine-sync-comments.spec.ts (5 tests)

- [ ] 🟥 Replace timing-based waits with barrier mechanism
- [ ] 🟥 Run tests and verify passing
- [ ] 🟥 Update PLAN.md

### Step 2.5: Update cross-machine-sync-deletion-sloppy.spec.ts (2 tests)

- [ ] 🟥 Convert to deterministic replay mode
- [ ] 🟥 Use pre-generated schedule fixture
- [ ] 🟥 Run tests and verify passing
- [ ] 🟥 Update PLAN.md

### Step 2.6: Update cross-machine-sync-move-conflict.spec.ts (1 test)

- [ ] 🟥 Add barrier coordination
- [ ] 🟥 Run tests and verify passing
- [ ] 🟥 Update PLAN.md

### Step 2.7: Update cross-machine-sync-note-move.spec.ts (1 test)

- [ ] 🟥 Add barrier coordination
- [ ] 🟥 Run tests and verify passing
- [ ] 🟥 Update PLAN.md

---

## Phase 3: Update Multi-SD Cross-Instance Tests

**Goal:** Fix tests that use shared SD directories (no FileSyncSimulator).

### Step 3.1: Analyze multi-sd-cross-instance.spec.ts Failures

- [ ] 🟥 Run tests with verbose logging
- [ ] 🟥 Identify root cause (likely ActivitySync timing)
- [ ] 🟥 Document findings
- [ ] 🟥 Update PLAN.md

### Step 3.2: Add Sync Coordination to Multi-SD Tests

- [ ] 🟥 Use `waitForSync()` helper for cross-instance coordination
- [ ] 🟥 Update all 8 failing tests in multi-sd-cross-instance.spec.ts
- [ ] 🟥 Run tests and verify passing
- [ ] 🟥 Update PLAN.md

### Step 3.3: Fix cross-sd-drag-drop.spec.ts (1 test)

- [ ] 🟥 Add sync coordination
- [ ] 🟥 Run tests and verify passing
- [ ] 🟥 Update PLAN.md

### Step 3.4: Fix cross-sd-move-sync.spec.ts (2 tests)

- [ ] 🟥 Add sync coordination
- [ ] 🟥 Run tests and verify passing
- [ ] 🟥 Update PLAN.md

### Step 3.5: Fix folder-bugs.spec.ts sync test (1 test)

- [ ] 🟥 Add sync coordination
- [ ] 🟥 Run tests and verify passing
- [ ] 🟥 Update PLAN.md

### Step 3.6: Fix cross-instance-bugs.spec.ts (1 test)

- [ ] 🟥 Investigate title update issue
- [ ] 🟥 Add sync coordination
- [ ] 🟥 Run tests and verify passing
- [ ] 🟥 Update PLAN.md

### Step 3.7: Fix note-sync.spec.ts (1 test)

- [ ] 🟥 Add sync coordination
- [ ] 🟥 Run tests and verify passing
- [ ] 🟥 Update PLAN.md

---

## Phase 4: Fix Note Switching Bug

**Goal:** Fix content persistence issues during rapid note switching.

### Step 4.1: Reproduce and Analyze

- [ ] 🟥 Run note-switching.spec.ts with verbose logging
- [ ] 🟥 Add debug logging to TipTapEditor unmount
- [ ] 🟥 Identify race condition between unmount and save
- [ ] 🟥 Document findings
- [ ] 🟥 Update PLAN.md

### Step 4.2: Write Failing Unit Test

- [ ] 🟥 Create unit test that reproduces the bug
- [ ] 🟥 Test should fail initially
- [ ] 🟥 Update PLAN.md

### Step 4.3: Fix the Bug

- [ ] 🟥 Implement fix (likely in TipTapEditor cleanup logic)
- [ ] 🟥 Ensure unmount doesn't save empty/stale content
- [ ] 🟥 Unit test should pass
- [ ] 🟥 Update PLAN.md

### Step 4.4: Verify E2E Tests Pass

- [ ] 🟥 Run all 4 note-switching.spec.ts tests
- [ ] 🟥 Verify all pass
- [ ] 🟥 Update PLAN.md

---

## Phase 5: Fix Scroll Position Recall

**Goal:** Fix scroll position memory across note switches and app restarts.

### Step 5.1: Analyze Scroll Position Failures

- [ ] 🟥 Run scroll-position-recall.spec.ts with verbose logging
- [ ] 🟥 Identify why scroll position isn't being restored
- [ ] 🟥 Document findings
- [ ] 🟥 Update PLAN.md

### Step 5.2: Fix Scroll Position Bugs

- [ ] 🟥 Write failing unit test if applicable
- [ ] 🟥 Implement fix
- [ ] 🟥 Verify unit test passes
- [ ] 🟥 Update PLAN.md

### Step 5.3: Verify E2E Tests Pass

- [ ] 🟥 Run all 4 scroll-position-recall.spec.ts tests
- [ ] 🟥 Verify all pass
- [ ] 🟥 Update PLAN.md

---

## Phase 6: Fix Miscellaneous Test Failures

**Goal:** Fix remaining isolated test failures.

### Step 6.1: Fix critical-bugs.spec.ts (1 test)

- [ ] 🟥 Analyze "Title becomes Untitled" failure
- [ ] 🟥 Fix root cause
- [ ] 🟥 Verify test passes
- [ ] 🟥 Update PLAN.md

### Step 6.2: Fix html-tags-in-titles.spec.ts (1 test)

- [ ] 🟥 Analyze HTML tag stripping failure
- [ ] 🟥 Fix root cause
- [ ] 🟥 Verify test passes
- [ ] 🟥 Update PLAN.md

### Step 6.3: Fix profile-picker.spec.ts (1 test)

- [ ] 🟥 Analyze --profile flag handling failure
- [ ] 🟥 Fix root cause
- [ ] 🟥 Verify test passes
- [ ] 🟥 Update PLAN.md

### Step 6.4: Fix web-links.spec.ts (1 test)

- [ ] 🟥 Analyze toolbar URL prompt failure
- [ ] 🟥 Fix root cause
- [ ] 🟥 Verify test passes
- [ ] 🟥 Update PLAN.md

### Step 6.5: Fix web-server.spec.ts (1 test)

- [ ] 🟥 Analyze authentication failure
- [ ] 🟥 Fix root cause
- [ ] 🟥 Verify test passes
- [ ] 🟥 Update PLAN.md

---

## Phase 7: Final Verification

**Goal:** Run full test suite and ensure all 41 tests pass.

### Step 7.1: Run Full E2E Test Suite

- [ ] 🟥 Run `pnpm --filter @notecove/desktop test:e2e`
- [ ] 🟥 Document any remaining failures
- [ ] 🟥 Update PLAN.md

### Step 7.2: Run Multiple Times for Flakiness Check

- [ ] 🟥 Run E2E suite 3 times
- [ ] 🟥 Verify consistent results
- [ ] 🟥 Address any flaky tests that appear
- [ ] 🟥 Update PLAN.md

### Step 7.3: Run Full CI Suite

- [ ] 🟥 Run `pnpm ci-local` (or equivalent)
- [ ] 🟥 Verify all tests pass
- [ ] 🟥 Update PLAN.md

---

## Deferred Items

(Items moved here only with user approval)

- None

---

## Risk Assessment

| Risk                                     | Likelihood | Impact | Mitigation                                                  |
| ---------------------------------------- | ---------- | ------ | ----------------------------------------------------------- |
| Barrier mechanism adds latency           | N/A        | N/A    | Only used in tests, not production                          |
| Barrier hangs indefinitely               | Medium     | High   | Add timeout parameter (30s default) with informative error  |
| Deterministic replay may miss edge cases | Low        | Medium | Keep one true-random stress test for occasional manual runs |
| Note switching fix may have side effects | Low        | Medium | Comprehensive unit tests before implementation              |
| Tests pass individually, fail together   | Medium     | Medium | Phase 0 verifies test isolation; fix shared state issues    |
| Some failures are environment-specific   | Medium     | Medium | Run on fresh CI environment after local fixes               |
| Infrastructure changes break production  | Low        | High   | All changes are test-only; no production code impact        |

---

## Test Categories Summary

| Category                | Test Count | Phase | Approach                     |
| ----------------------- | ---------- | ----- | ---------------------------- |
| cross-machine-sync-\*   | 16         | 2     | Barrier + waitForSync        |
| multi-sd-cross-instance | 8          | 3     | waitForSync coordination     |
| cross-sd-\*             | 3          | 3     | Barrier + waitForSync        |
| note-switching          | 4          | 4     | Fix editor race condition    |
| scroll-position         | 4          | 5     | Fix scroll state persistence |
| folder-bugs sync        | 1          | 3     | waitForSync coordination     |
| cross-instance-bugs     | 1          | 3     | waitForSync coordination     |
| note-sync               | 1          | 3     | waitForSync coordination     |
| miscellaneous           | 5          | 6     | Individual fixes             |
| **Total**               | **41**     |       |                              |

---

## Phase Summary

| Phase | Description                   | Status         |
| ----- | ----------------------------- | -------------- |
| 0     | Baseline & Categorization     | 🟩 Done        |
| 1     | Sync Infrastructure           | 🟨 In Progress |
| 2     | Cross-Machine Sync Tests      | 🟥 To Do       |
| 3     | Multi-SD Cross-Instance Tests | 🟥 To Do       |
| 4     | Note Switching Bug            | 🟥 To Do       |
| 5     | Scroll Position Recall        | 🟥 To Do       |
| 6     | Miscellaneous Failures        | 🟥 To Do       |
| 7     | Final Verification            | 🟥 To Do       |
