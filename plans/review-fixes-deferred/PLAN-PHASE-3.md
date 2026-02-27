# Phase 3 — God File: index.ts (ARCH-2)

**Progress:** `0%`

Decompose `packages/desktop/src/main/index.ts` (1,683 lines, 22+ global variables) into focused modules.

## Steps

### 1. Write Integration Tests

- [ ] 🟥 Audit existing test coverage for main process lifecycle
- [ ] 🟥 Write tests for: app-ready initialization sequence, before-quit cleanup, powerMonitor resume, window-all-closed behavior
- [ ] 🟥 Verify tests pass against current monolithic code (RED→GREEN baseline)

### 2. Extract AppState Container

- [ ] 🟥 Create `packages/desktop/src/main/app-state.ts` — class or module holding the 22+ manager references
- [ ] 🟥 Replace global variables in index.ts with AppState usage
- [ ] 🟥 Verify tests still pass

### 3. Extract Profile Initialization

- [ ] 🟥 Create `packages/desktop/src/main/initialization/profile-init.ts` — CLI parsing, profile selection, legal acceptance, feature flags
- [ ] 🟥 Move relevant code from app-ready handler (lines ~277-367)
- [ ] 🟥 Verify tests still pass

### 4. Extract Database Initialization

- [ ] 🟥 Create `packages/desktop/src/main/initialization/database-init.ts` — database path resolution, GRDB setup
- [ ] 🟥 Move relevant code (lines ~370-600)
- [ ] 🟥 Verify tests still pass

### 5. Extract Services Initialization

- [ ] 🟥 Create `packages/desktop/src/main/initialization/services-init.ts` — CRDT manager, storage manager, watchers, IPC handlers
- [ ] 🟥 Move relevant code (lines ~600-665+)
- [ ] 🟥 Verify tests still pass

### 6. Extract Window Initialization

- [ ] 🟥 Create `packages/desktop/src/main/initialization/window-init.ts` — window restoration, background syncs
- [ ] 🟥 Move relevant code (lines ~1331-1396)
- [ ] 🟥 Verify tests still pass

### 7. Extract Lifecycle Handlers

- [ ] 🟥 Create `packages/desktop/src/main/app-lifecycle.ts` — before-quit, will-quit, window-all-closed, powerMonitor handlers
- [ ] 🟥 Move relevant code (lines ~1414-1683)
- [ ] 🟥 Verify tests still pass

### 8. Final Verification

- [ ] 🟥 Run full test suite
- [ ] 🟥 Verify index.ts is ~200 lines (setup + event registration + delegation)
- [ ] 🟥 Run E2E tests

### 9. Update Plan

- [ ] 🟥 Update PLAN.md and this file with progress
