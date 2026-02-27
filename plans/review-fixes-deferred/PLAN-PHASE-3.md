# Phase 3 — God File: index.ts (ARCH-2)

**Progress:** `100%`

Decompose `packages/desktop/src/main/index.ts` (1,683 lines) into focused modules.

## Completed Extractions

### 1. Extract Lifecycle Handlers

- [x] 🟩 Created `packages/desktop/src/main/app-lifecycle.ts` — before-quit, will-quit, window-all-closed, powerMonitor handlers
- [x] 🟩 Defined `AppManagers` interface for typed manager references
- [x] 🟩 Exported `registerLifecycleHandlers(managers)` and `getIsExplicitQuit()`
- [x] 🟩 Removed ~255 lines from index.ts (1,683 → 1,428)
- [x] 🟩 Removed unused `powerMonitor` import from index.ts
- [x] 🟩 All 108 main process test suites pass

### 2. Extract SD Init Handler

- [x] 🟩 Created `packages/desktop/src/main/sd-init-handler.ts` — full SD initialization sequence
- [x] 🟩 Defined `SDInitDeps` interface for typed dependencies
- [x] 🟩 Exported `createSDInitHandler(deps)` factory function
- [x] 🟩 Replaced 220-line inline closure with `createSDInitHandler()` call
- [x] 🟩 Removed unused imports (`extractTitleFromDoc`, `extractTextAndSnippet`, `extractTags`, `resolveLinks`)
- [x] 🟩 Removed ~212 lines from index.ts (1,428 → 1,216)
- [x] 🟩 All 108 main process test suites pass

## Deferred Extractions

The remaining code in index.ts (1,216 lines) is the core initialization sequence inside `app.whenReady()`. This code:

- Initializes 22+ module-level variables in a specific order with interdependencies
- Contains profile selection, database init, SD loading, service wiring, IPC registration
- Each step depends on state from prior steps (e.g., `database` must exist before `crdtManager`)

Further decomposition requires an AppState container to replace module-level variables, which is a larger architectural change. The two extractions completed here (lifecycle + SD init) removed the most self-contained and largest blocks (~467 lines total, 28% reduction).

**Remaining items deferred to future work:**

- AppState container (Steps 2)
- Profile initialization extraction (Step 3)
- Database initialization extraction (Step 4)
- Services initialization extraction (Step 5)
- Window initialization extraction (Step 6)

## Results

| Metric         | Before | After | Change                                   |
| -------------- | ------ | ----- | ---------------------------------------- |
| index.ts lines | 1,683  | 1,216 | -467 (28%)                               |
| New modules    | 0      | 2     | `app-lifecycle.ts`, `sd-init-handler.ts` |
| Tests passing  | 1,724  | 1,724 | No change                                |
