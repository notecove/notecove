# iOS Sync Audit - Questions & Findings (Round 1)

## Relevant Design Documents

- `ADR/storage/format-design.md` - CRDT log and snapshot binary format spec
- `ADR/storage/supplemental.md` - Supplemental storage design details
- `ADR/storage/yjs-sync-architecture.md` - Yjs sync architecture
- `ADR/testing/README.md` - Testing strategy index
- `ADR/testing/crdt-inspection.md` - CRDT file inspection/validation
- `ADR/testing/ios-testing.md` - iOS XCTest patterns
- `ADR/testing/sloppy-sync.md` - FileSyncSimulator for unreliable sync
- `ADR/testing/multi-instance.md` - Multi-instance testing

## Audit Findings

### CRITICAL: Missing Bridge Functions (`createLogFileFromUpdate`, `createLogRecordFromUpdate`)

**Severity: CRITICAL - iOS writes are silently broken**

Swift code calls two bridge methods that **do not exist** in the iOS bridge bundle:

| Swift Call Site                   | Method Called                                           |
| --------------------------------- | ------------------------------------------------------- |
| `CRDTManager+FileIO.swift:361`    | `bridge.invokeMethod("createLogRecordFromUpdate", ...)` |
| `CRDTManager+FileIO.swift:390`    | `bridge.invokeMethod("createLogFileFromUpdate", ...)`   |
| `CRDTManager+Notes.swift:382`     | `bridge.invokeMethod("createLogFileFromUpdate", ...)`   |
| `CRDTManager+Notes.swift:649`     | `bridge.invokeMethod("createLogFileFromUpdate", ...)`   |
| `CRDTManager+Tasks.swift:501`     | `bridge.invokeMethod("createLogFileFromUpdate", ...)`   |
| `CRDTManager+Snapshots.swift:630` | `bridge.invokeMethod("createLogFileFromUpdate", ...)`   |

These functions are:

- Not defined in `packages/shared/src/ios-bridge/` (any file)
- Not exported in the bridge object in `ios-bridge/index.ts`
- Not present in the compiled `ios-bridge-bundle.js`

**Impact**: All iOS CRDT write operations for notes and tasks silently fail. The `guard let` in Swift returns nil from the bridge call, throws an error, and the write doesn't happen. This is the root cause of "edits from iOS do not show up on desktop."

**Exception**: Projects writes work because `CRDTManager+Projects.swift` has its own Swift-native binary encoding (lines 689-726) that doesn't use the bridge. Folder writes also use these functions (`CRDTManager+Folders.swift` calls `appendToLogFile` and `createNewLogFile` in FileIO.swift) so folder writes are also broken.

**Fix required**: Add `createLogFileFromUpdate` and `createLogRecordFromUpdate` to the ios-bridge, importing from `binary-format.ts`:

- `createLogFileFromUpdate(updateBase64, timestamp, sequence)` → create header + single record, return as base64
- `createLogRecordFromUpdate(updateBase64, timestamp, sequence)` → create single record (no header), return as base64

### Finding 2: Projects Write Path Diverges from Other Item Types

**Severity: LOW (but worth noting)**

Projects (`CRDTManager+Projects.swift`) implements its own binary format encoding in native Swift (varint encoding, timestamp encoding) rather than using the JS bridge functions used by notes, tasks, and folders.

The Swift binary encoding **appears correct** (matches the desktop spec):

- Varint: LEB128 encoding matches `encodeVarint` in binary-format.ts
- Timestamp: 64-bit big-endian matches `encodeTimestamp` in binary-format.ts
- Record structure: `[varint-length][8-byte-BE-timestamp][varint-seq][payload]` matches `writeLogRecord`

**However**: Having two separate implementations of the same binary format is a maintenance risk. If the format ever changes, the Swift implementation might not be updated. Once the bridge functions are added, Projects should be migrated to use them for consistency.

### Finding 3: Snapshot Format - FULLY COMPLIANT

iOS snapshot creation (`CRDTManager+Snapshots.swift`, `SnapshotManager.swift`) uses the JS bridge's `createSnapshotForFilesystem` function, which calls `binary-format.ts` functions. Fully compliant with ADR spec.

### Finding 4: Directory Structure - COMPLIANT

All item types use correct directory sharding:

- Notes: `{SD}/notes/{first}/{second}/{noteId}/logs/` and `snapshots/`
- Tasks: `{SD}/tasks/{first}/{second}/{taskId}/logs/` and `snapshots/`
- Folders: `{SD}/folders/logs/`
- Projects: `{SD}/projects/logs/`
- Activity: `{SD}/activity/`

### Finding 5: Activity Log Watermark Persistence - COMPLIANT

Activity watermarks are properly persisted to SQLite and restored on app launch via `initActivityWatermarks()`. The lifecycle is correct:

1. App start → `CRDTManager.initialize()` → `initActivityWatermarks()` loads from DB
2. During sync → `processActivityFile()` updates in-memory map and persists via `_swiftSaveActivityWatermark()`
3. Resync → `resetWatermarks()` clears in-memory map (DB preserved for next full sync)

### Finding 6: Log File Appendability Check

iOS (`CRDTManager+FileIO.swift:219-268`) correctly checks:

- Valid NCLG header
- Version 0x01
- No 0x00 termination sentinel
- File size < 10MB rotation threshold

This matches desktop behavior.

## Questions for User

### Q1: Priority of the missing bridge functions fix

The missing `createLogFileFromUpdate`/`createLogRecordFromUpdate` is the root cause of iOS→desktop sync being broken. Should I:

- (a) Fix this as part of this audit branch (ios-sync-audit) since we need working writes to test sync
- (b) Fix this on the task-tracking-ios-support branch first, then return to the audit

My recommendation is (a) since we can't meaningfully test iOS↔desktop sync without working writes.

a - agree

### Q2: Scope of cross-platform sync tests

The request is for tests that verify iOS↔desktop sync for folders, projects, notes, and tasks. Given the existing test infrastructure:

- **Desktop↔Desktop sync tests** already exist extensively (36+ spec files in `packages/desktop/e2e/`)
- **iOS bridge unit tests** exist but are minimal (`ios-bridge-filenames.test.ts`, `task-operations.test.ts`)
- **No iOS↔Desktop cross-platform tests** exist

For iOS↔desktop sync tests, I propose:

1. **Unit tests in `packages/shared/src/__tests__/`** that test the ios-bridge functions write data readable by desktop's `parseLogFile`/`readLogRecord`
2. **Unit tests** that test desktop-written log files are readable by ios-bridge's `applyLogFile`/`applyMultipleLogFiles`
3. **Round-trip tests** that write from one side and read from the other for all item types

These would be Jest tests that exercise both platforms' code in the same Node.js process, since both the desktop and iOS bridge code are in `packages/shared/`. This is more practical and reliable than trying to coordinate an actual iOS simulator with an Electron instance.

Is this approach acceptable, or do you want actual multi-process iOS simulator + Electron tests?

I want actual multiprocess ios simulator and electron tests. This way it tests the full path.

### Q3: Projects write path - should we unify?

Should the fix include migrating `CRDTManager+Projects.swift` from native Swift binary encoding to using the bridge functions (once they exist), for consistency with notes/tasks/folders? Or defer that since it currently works?

have it use the bridge instead. I'd rather have one implementation than two when it comes to this

## Verification Strategy

### Automated Testing

| Strategy                                | Tests                                                                                                                                   | Status |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Unit Tests (ios-bridge write functions) | `ios-bridge-log-format.test.ts` - verify bridge creates correct binary format                                                           | To Do  |
| Unit Tests (cross-platform round-trip)  | `ios-desktop-sync.test.ts` - write on one side, read on other                                                                           | To Do  |
| Unit Tests (per-item-type sync)         | `ios-desktop-folder-sync.test.ts`, `ios-desktop-project-sync.test.ts`, `ios-desktop-note-sync.test.ts`, `ios-desktop-task-sync.test.ts` | To Do  |
| CRDT Inspection                         | Validate CRDT files written by ios-bridge match format spec                                                                             | To Do  |
| Existing iOS Tests                      | Run `ci-local.sh` to ensure no regressions                                                                                              | To Do  |

### Manual Verification

| Check                                       | Why Manual?                                                                                               | Status |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------ |
| End-to-end iOS↔desktop sync on real devices | Requires actual iOS device/simulator + desktop app running simultaneously, can't be fully automated in CI | To Do  |

### Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
