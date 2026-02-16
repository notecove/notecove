# iOS Sync Audit - Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Summary

This audit found a critical bug: the iOS bridge is missing `createLogFileFromUpdate` and `createLogRecordFromUpdate` functions, causing all iOS CRDT writes (notes, tasks, folders) to silently fail. This explains why iOS→desktop sync is broken. The plan fixes this, migrates Projects to use the bridge (eliminating duplicate binary encoding), and adds multiprocess iOS simulator + Electron E2E tests.

## Tasks

### Phase 1: Fix Missing Bridge Functions

- [x] 🟩 **Step 1: Add `createLogFileFromUpdate` and `createLogRecordFromUpdate` to ios-bridge**
  - [x] 🟩 Create `packages/shared/src/ios-bridge/log-format-operations.ts` with both functions
  - [x] 🟩 `createLogFileFromUpdate(updateBase64, timestamp, sequence)` → returns base64 of header + single record
  - [x] 🟩 `createLogRecordFromUpdate(updateBase64, timestamp, sequence)` → returns base64 of single record (no header)
  - [x] 🟩 Export both from `ios-bridge/index.ts` bridge object
  - [x] 🟩 Write unit test `packages/shared/src/ios-bridge/__tests__/log-format-operations.test.ts` (10 tests, all passing)
  - [x] 🟩 Rebuild ios-bridge bundle (`pnpm --filter @notecove/shared build:ios-bridge`)
  - [x] 🟩 Verify functions appear in `ios-bridge-bundle.js` (lines 14426, 14436, exported at 14556-14557)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Migrate Projects Swift code to use bridge functions**
  - [x] 🟩 Replace native binary encoding in `CRDTManager+Projects.swift:saveProjectUpdate()` with bridge calls
  - [x] 🟩 Use `appendToLogFile()` and `createNewLogFile()` from `CRDTManager+FileIO.swift` (same as folders)
  - [x] 🟩 Remove `getOrCreateProjectsLogFile()` (no longer needed—FileIO handles this)
  - [x] 🟩 iOS build succeeds; iOS unit tests pass (pre-existing failures only, unrelated to this change)
  - [x] 🟩 Update PLAN.md

### Phase 2: Unit Tests for Bridge Write Functions

- [x] 🟩 **Step 3: Cross-platform round-trip unit tests**
  - [x] 🟩 Write `packages/shared/src/ios-bridge/__tests__/cross-platform-log-format.test.ts` (12 tests)
  - [x] 🟩 Test: `createLogFileFromUpdate` output is parseable by `parseLogFile` from binary-format.ts
  - [x] 🟩 Test: `createLogRecordFromUpdate` output is parseable by `readLogRecord` from binary-format.ts
  - [x] 🟩 Test: Records written by desktop's `createLogFile` can be applied by ios-bridge `applyLogFile`
  - [x] 🟩 Test: Round-trip for notes, tasks, folders, projects (all item types, both directions)
  - [x] 🟩 Test: Multiple records in a single log file (bridge writes + desktop writes)
  - [x] 🟩 Test: Log file with termination sentinel (both directions)
  - [x] 🟩 All 12 tests pass; all 51 ios-bridge tests pass
  - [x] 🟩 Update PLAN.md

### Phase 3: Multiprocess iOS↔Desktop E2E Sync Tests

- [x] 🟩 **Step 4: Extend iOS test infrastructure for full E2E**
  - [x] 🟩 Enhance `ios-simulator.ts` with note helpers: `createNoteDoc`, `writeNoteCRDTLog`, `simulateIOSCreateNote`, `simulateIOSEditNote`, `removeNoteFiles`
  - [x] 🟩 Enhance `ios-simulator.ts` with folder helpers: `createFolderTreeDoc`, `writeFolderCRDTLog`, `simulateIOSCreateFolder`, `simulateIOSRenameFolder`, `simulateIOSSoftDeleteFolder`, `loadExistingFolderDoc` (non-sharded SD-level path: `folders/logs/`)
  - [x] 🟩 Enhance `ios-simulator.ts` with project helpers: `createProjectsDoc`, `writeProjectsCRDTLog`, `simulateIOSCreateProject`, `loadExistingProjectsDoc` (non-sharded SD-level path: `projects/logs/`)
  - [x] 🟩 Refactored shared binary format helpers: `buildCRDTLogFile`, `applyLogFileToDoc` (DRY refactor of existing code)
  - [x] 🟩 TypeScript compiles clean
  - [x] 🟩 `ios-app-controller.ts` not modified (sufficient for current needs)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 5: iOS↔Desktop folder sync E2E tests**
  - [x] 🟩 Create `packages/desktop/e2e/ios-desktop-folder-sync.spec.ts`
  - [x] 🟩 Test: Desktop creates folder → iOS reads CRDT from shared SD
  - [x] 🟩 Test: iOS simulator creates folder → Desktop syncs it
  - [x] 🟩 Test: Desktop renames folder → iOS reads updated CRDT
  - [x] 🟩 Test: iOS simulator renames folder → Desktop sees rename
  - [x] 🟩 Test: iOS simulator deletes folder → Desktop sees deletion
  - [x] 🟩 Test: Round-trip (Desktop creates → iOS renames → Desktop sees rename)
  - [x] 🟩 TypeScript compiles clean
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 6: iOS↔Desktop project sync E2E tests**
  - [x] 🟩 Create `packages/desktop/e2e/ios-desktop-project-sync.spec.ts`
  - [x] 🟩 Test: Desktop creates project → iOS reads CRDT from shared SD
  - [x] 🟩 Test: iOS simulator creates project → Desktop syncs it
  - [x] 🟩 Test: iOS creates project with custom states/types → Desktop syncs
  - [x] 🟩 Test: Round-trip (Desktop creates → iOS modifies → Desktop sees update)
  - [x] 🟩 TypeScript compiles clean
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 7: iOS↔Desktop note sync E2E tests**
  - [x] 🟩 Create `packages/desktop/e2e/ios-desktop-note-sync.spec.ts`
  - [x] 🟩 Test: Desktop creates note → CRDT files exist for iOS
  - [x] 🟩 Test: iOS simulator creates note → Desktop syncs it
  - [x] 🟩 Test: Desktop edits note → CRDT files updated
  - [x] 🟩 Test: iOS simulator edits note → Desktop sees updated title
  - [x] 🟩 Test: Note moves between folders syncs from iOS to desktop
  - [x] 🟩 TypeScript compiles clean
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 8: iOS↔Desktop task sync E2E tests**
  - [x] 🟩 Create `packages/desktop/e2e/ios-desktop-task-sync.spec.ts`
  - [x] 🟩 Test: Desktop creates task → CRDT files readable by iOS
  - [x] 🟩 Test: iOS creates task with all fields → Desktop syncs
  - [x] 🟩 Test: iOS updates task fields → Desktop sees update
  - [x] 🟩 Test: iOS soft-deletes task → Desktop sees deletion
  - [x] 🟩 Test: Desktop soft-deletes task → CRDT updated for iOS
  - [x] 🟩 TypeScript compiles clean
  - [x] 🟩 Update PLAN.md

### Phase 4: Final Verification

- [x] 🟩 **Step 9: Run full CI and verify**
  - [x] 🟩 Run all unit tests (51 ios-bridge tests pass, all desktop unit tests pass)
  - [x] 🟩 iOS CI passed (ci-local.sh --fast: integration + UI tests, no regressions)
  - [x] 🟩 Run new E2E sync tests (20/20 pass: 6 folder, 4 project, 5 note, 5 task)
  - [x] 🟩 Fixed 3 E2E test bugs: folder activity format (`folder|0|`), note edit content update, task stateId validation
  - [x] 🟩 CI passes (format, lint, typecheck, unit tests)
  - [x] 🟩 Update PLAN.md with final status

## Plan Critique (Phase 3)

### Ordering

Steps are correctly ordered: bridge functions (1) before migration (2) before round-trip tests (3) before E2E tests (5-8). Infrastructure (4) before E2E. No circular dependencies.

### Feedback Loop

After Step 1 we can rebuild the bundle and run a targeted iOS test to verify writes work. Step 3 gives automated verification before the heavy E2E work. Good fast feedback.

### Debug Tools

Existing `CRDTInspector` utility is available for debugging sync issues in E2E tests. No new debug tools needed.

### Architecture Clarification: "Multiprocess" E2E Tests

The existing test infrastructure has two patterns:

1. **`ios-simulator.ts`** (Node.js) - Simulates iOS by writing CRDT files in the same binary format. Tests desktop's ability to read iOS-originated data. Does NOT run the actual iOS app.
2. **`ios-app-controller.ts`** (Node.js + xcrun simctl) - Launches the ACTUAL iOS app in a simulator, points it at a shared SD via symlink, and checks results on disk.

For true multiprocess iOS↔Desktop tests, we use pattern #2: the real iOS app in the simulator and a real Electron app, both pointed at the same shared SD directory. The limitation is that `ios-app-controller.ts` can only trigger coarse actions (launch, terminate, refresh) and check files on disk—it can't drive fine-grained UI actions. Tests must rely on the app's background sync polling.

However, pattern #1 (ios-simulator.ts) already covers the "iOS writes → Desktop reads" direction well, and we can extend it for notes/folders/projects. For "Desktop writes → iOS reads", we'd need the iOS app running in simulator and verifying via CRDT inspection of the SD.

The plan uses BOTH patterns:

- **Steps 5-8**: Use `ios-simulator.ts` (extended for all item types) for the iOS→Desktop direction, and `ios-app-controller.ts` for the Desktop→iOS direction where feasible
- If the iOS simulator app approach proves unreliable for verification, fall back to CRDT inspection of the shared SD (verifying the files are correct, which is what matters for sync)

### Missing Items Identified

- Step 1 should explicitly include copying the rebuilt bundle to the iOS project
- Step 2 needs to verify that the FileIO `findAppendableLogFile` approach works for Projects (Projects currently always reuses one file per instance)

### Risk Assessment

- `ios-app-controller.ts` has limited control over the iOS app. Background sync timing may be unreliable. Tests should use generous timeouts and retry assertions.
- The iOS app must be buildable for the simulator for `ios-app-controller.ts` to work. Build failures would block E2E tests.

## Design Compliance

### Documents Checked

- `ADR/storage/format-design.md` - Log file binary format (NCLG, varint, timestamps)
- `ADR/storage/supplemental.md` - File naming, directory structure
- `ADR/testing/README.md` - Testing strategy selection
- `ADR/testing/crdt-inspection.md` - CRDT file inspection
- `ADR/testing/ios-testing.md` - iOS XCTest patterns
- `ADR/testing/multi-instance.md` - Multi-instance testing patterns

### Compliance Status

- Bridge functions will use `binary-format.ts` directly, ensuring format compliance by construction
- E2E tests will use existing `ios-simulator.ts` and `ios-app-controller.ts` infrastructure
- Directory structure compliance already verified in audit (Finding 4)
- Snapshot format compliance already verified in audit (Finding 3)

## Deferred Items

- None
