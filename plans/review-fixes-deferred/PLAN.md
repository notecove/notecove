# Review Fixes — Deferred Items Plan

**Overall Progress:** `98%` (Phases 1-7 complete, minor docs remaining)

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Verification:** [VERIFICATION.md](./VERIFICATION.md)

## Dropped Items

| Item   | Reason                                                          |
| ------ | --------------------------------------------------------------- |
| MED-7  | ADR violation no longer exists — data comes from DB observables |
| MED-15 | `restoreTask` doesn't exist in codebase                         |
| LOW-9  | Skipped CRDT race test not found                                |
| LOW-10 | Test copying private function not found                         |
| LOW-11 | Only `date-fns` is used; `dayjs` not in any package.json        |
| LOW-12 | All `sdURL` bindings are actively used                          |
| LOW-15 | Test mock boilerplate already centralized in `test-utils.ts`    |

## Phase 1a — Safety Fixes

**Progress:** `100%` ✅ | **Details:** [PLAN-PHASE-1.md](./PLAN-PHASE-1.md)

Security and correctness fixes. Commit checkpoint after this sub-phase.

- [x] 🟩 **MED-12**: CORS `origin: true` → localhost callback validation
- [x] 🟩 **LOW-4**: Path traversal validation on note/task IDs in sharding.ts
- [x] 🟩 **LOW-2**: Vector clock JSON.parse error handling with fallback to `{}`
- [x] 🟩 **LOW-1**: `hasDeletedAncestor` O(n²d) → O(nd) with Map
- [x] 🟩 **LOW-3**: Crash recovery offset documented as acceptable (ADR-compliant)

## Phase 1b — Quality Quick Wins

**Progress:** `100%` ✅ | **Details:** [PLAN-PHASE-1.md](./PLAN-PHASE-1.md)

Low-risk quality improvements. Commit checkpoint after this sub-phase.

- [x] 🟩 **MED-5**: Created shared `tsconfig.base.json`, aligned strict flags
- [x] 🟩 **LOW-14**: Re-exported `attachment.ts` from `types/index.ts`
- [x] 🟩 **MED-14**: Deduplicated `generateBase32Id` (consolidated to shared import)
- [x] 🟩 **MED-8**: Stale closure in App.tsx SD deletion handler → uses refs + deps for cleanup
- [x] 🟩 **MED-9**: `fetchNoteMetadata` cancellation with stale flag
- [x] 🟩 **LOW-5**: Batch DB lookups — added `getNotes`, `getTasks`, `taskIdsExist`; refactored N+1 queries to JOINs

## Phase 2 — Desktop Quality Refactors

**Progress:** `100%` ✅ | **Details:** [PLAN-PHASE-2.md](./PLAN-PHASE-2.md)

Medium-risk refactors in desktop renderer and main process. Commit after this phase.

- [x] 🟩 **ARCH-8**: Deduplicated `reloadItem`/`reloadNote` — extracted `reloadNoteImpl`, fixed 3 bugs (missing sdIdFromSync, missing backlink re-indexing, missing syncNoteIndexes), added 2 features (deleted-state transitions, already-deleted broadcast)
- [x] 🟩 **MED-2**: Refactored `IPCHandlers` constructor (18 params → `HandlerDependencies` object), added `buildHandlerDeps` test helper, updated 13 call sites
- [x] 🟩 **LOW-6**: Analyzed — deferred (each hook has unique event subscription logic; generic hook adds complexity without meaningful reduction)
- [x] 🟩 **LOW-7**: Analyzed — not an issue (function is defined once, called 4 times in same scope)
- [x] 🟩 **LOW-8**: Created `arrayMove` utility with 8 tests, replaced 3 splice patterns in TaskListView.tsx
- [x] 🟩 Update PLAN.md

## Phase 3 — God File: `index.ts` (ARCH-2)

**Progress:** `100%` ✅ | **Details:** [PLAN-PHASE-3.md](./PLAN-PHASE-3.md)

Decompose 1,683-line Electron main process. Extracted self-contained modules; deferred further decomposition.

- [x] 🟩 Extract `app-lifecycle.ts` (before-quit, will-quit, window-all-closed, powerMonitor handlers) — 255 lines
- [x] 🟩 Extract `sd-init-handler.ts` (SD initialization sequence) — 212 lines
- [x] 🟩 Verify all existing tests pass (108 suites, 1,724 tests)
- [x] 🟩 Update PLAN.md
- **Deferred:** AppState container, profile/database/services/window extraction (requires larger architectural change)

## Phase 4 — God File: `App.tsx` (ARCH-3)

**Progress:** `100%` ✅ | **Details:** [PLAN-PHASE-4.md](./PLAN-PHASE-4.md)

Decompose 1,663-line React component into 8 focused hooks. App.tsx: 1,663 → 599 lines (64% reduction).

- [x] 🟩 Extract `useProgressDialogs` hook (SD init, shutdown, reindex progress)
- [x] 🟩 Extract `useThemeMode` hook (theme persistence and broadcast sync)
- [x] 🟩 Extract `useWindowMode` hook (16 window mode states + URL parsing)
- [x] 🟩 Extract `useAppMetadata` hook (app title info, note title, metadata)
- [x] 🟩 Extract `usePanelLayout` hook (9 states, 8 effects, layout handlers)
- [x] 🟩 Extract `useSelectionState` hook (selection, folders, SD tracking, deletion handlers, callbacks)
- [x] 🟩 Extract `useDialogState` hook (dialog booleans, CLI auth lifecycle)
- [x] 🟩 Extract `useMenuHandlers` hook (all menu commands, keyboard shortcuts)
- [x] 🟩 Verify all desktop tests pass (108 suites)
- [x] 🟩 Update PLAN.md

## Phase 5 — iOS Consolidation

**Progress:** `100%` ✅ | **Details:** [PLAN-PHASE-5.md](./PLAN-PHASE-5.md)

iOS-specific cleanup. LOW-13 first (unblocks cleaner Swift code), then decomposition. Separate commit.

- [x] 🟩 **LOW-13**: Renamed `Task` model → `NCTask`, replaced 120+ `_Concurrency.Task` with plain `Task`
- [x] 🟩 **ARCH-4**: Decomposed `DatabaseManager.swift` into 6 extensions (2,210 → 89 lines, 96% reduction)
- [x] 🟩 **MED-10**: Reduced `CRDTManager+Tasks.swift` boilerplate with `performTaskUpdate` + `withOpenTask` helpers (1,491 → 1,002 lines, 33% reduction)
- [x] 🟩 **MED-11**: Evaluated — bridges kept (custom lint enforces Views → Bridge → CRDTManager separation)
- [x] 🟩 iOS build passes (xcodebuild exit 0)
- [x] 🟩 Update PLAN.md

## Phase 6 — Tooling & Infrastructure

**Progress:** `100%` ✅ | **Details:** [PLAN-PHASE-6.md](./PLAN-PHASE-6.md)

Cross-cutting improvements. Commit after this phase.

- [x] 🟩 **MED-4**: Upgraded `@tiptap/suggestion` 2.11.5 → 3.14.0 (same API surface, matches desktop)
- [x] 🟩 **MED-6**: Adopted `AppError`/`ConsoleLogger` — Logger interface on storage managers + 64 IPC handler calls, `mainLogger` singleton, structured error context
- [x] 🟩 **MED-3**: End-to-end IPC type safety — `IPCCommandContract` (32 channels), `IPCEventContract` (11 events), `typedHandle`/`typedInvoke` wrappers, compile-time type test with 6 `@ts-expect-error` assertions
- [x] 🟩 Update PLAN.md

## Phase 7 — Cross-Platform Alignment

**Progress:** `95%` | **Details:** [PLAN-PHASE-7.md](./PLAN-PHASE-7.md)

Biggest design work — done last after codebase is cleaner. Separate commits per item.

- [x] 🟩 **ARCH-6**: Field propagation codegen — Created `field-registry.ts` with `NOTE_METADATA_FIELDS` array driving `getMetadata()`, `updateMetadata()`, `initializeNote()` automatically. Reduced field addition from ~12+ touch points to 2-5.
- [x] 🟩 **ARCH-5**: Unify iOS/desktop schemas — Migrations v15-v19 (11 missing tables, kanban renames, tasks PK id→note_id, order→sort_order, UNIQUE constraint). Updated 25 source/test files.
- [x] 🟩 Update PLAN.md

## Design Compliance Audit

| Document                              | Items        | Status                   | Notes                                                                                                                                  |
| ------------------------------------- | ------------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `ADR/storage/format-design.md`        | LOW-2, LOW-3 | ✅ Compliant             | LOW-2: fallback to `{}` on parse error is safe. LOW-3: plan evaluates offset=0 against ADR "after last record" rule.                   |
| `ADR/architecture/data-flow.md`       | MED-7        | ✅ N/A                   | Dropped — already compliant                                                                                                            |
| `ADR/integration/ipc-protocol.md`     | MED-3, MED-2 | ✅ Plan addresses        | MED-3 must encode Promise returns, Uint8Array transfers, ref counting, `on<EventName>` pattern. MED-2 preserves existing IPC contract. |
| `ADR/testing/sync-test-guardrails.md` | ARCH-6       | ✅ Plan extends          | ARCH-6 will extend entity registry with field metadata + update guardrails checklist.                                                  |
| Sharding convention (single chars)    | ARCH-5       | ✅ Plan notes constraint | iOS migrations must respect single-char sharding.                                                                                      |

No violations found in the plan. Compliance will be re-audited during each phase's implementation.
