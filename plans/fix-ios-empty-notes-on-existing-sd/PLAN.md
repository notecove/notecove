# Feature Implementation Plan

**Overall Progress:** `95%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Root Cause Analysis:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Root Cause

The JSC console polyfill only defined `console.log` — `console.warn`/`error`/`info`/`debug` were all `undefined`.

**Full chain of failure (traced from debug.log + bundle analysis):**

1. **lib0** (Yjs's utility library) has a `warn()` function (`ios-bridge-bundle.js:2286`) that calls `console.warn(...)`
2. **Yjs** has `warnPrematureAccess()` (`ios-bridge-bundle.js:4505`) which calls lib0's `warn()` — there are **16+ call sites** in Yjs that trigger this warning during type operations
3. During `Y.applyUpdate()`, Yjs sometimes accesses types before they're fully integrated into the doc. This triggers `warnPrematureAccess()` — a **harmless diagnostic warning**, not an error
4. The warning calls `console.warn(...)` which is `undefined` → **TypeError: undefined is not an object**
5. This TypeError propagates uncaught through `Y.applyUpdate`, up through `applyLogFileWithTracking`, into `applyMultipleLogFiles`'s catch block
6. The catch block itself calls `console.warn(...)` → **second TypeError** (same root cause)
7. This terminates the entire log file processing loop. No log files are applied. Notes are empty.

**Key insight:** The "underlying error" in `applyLogFileWithTracking` (Step 3/4 in original plan) is NOT a real error — it's Yjs's harmless `warnPrematureAccess` diagnostic message being transformed into a fatal crash by the missing `console.warn` polyfill. With console.warn properly defined, the warning is simply logged and execution continues normally.

**Confirmed on-device 2026-02-04:** After rebuilding with the console polyfill fix, notes load with correct titles and content. The console.warn fix alone resolved the issue — no separate fix for `applyLogFileWithTracking` was needed.

## Tasks

- [x] **Step 1: Write failing test for console.warn crash**
  - [x] Added `testConsolePolyfillIncludesWarnErrorInfoDebug` — confirms console.warn/error/info/debug all throw TypeError
  - [x] Added `testApplyMultipleLogFilesContinuesOnError` — confirms the loop terminates when console.warn crashes in the catch block
  - Both tests failed correctly with buggy polyfill, then passed with fix

- [x] **Step 2: Fix console polyfill in CRDTManager.swift**
  - [x] Replaced single `console.log` definition with full polyfill: `log`, `warn`, `error`, `info`, `debug`
  - [x] All 23 CRDTManager tests pass
  - File: `CRDTManager.swift:247-260`

- [x] **Step 3: On-device verification**
  - Diagnosed: the "underlying error" was Yjs's `warnPrematureAccess` warning (harmless) being turned fatal by missing `console.warn`
  - With console polyfill fix, warnPrematureAccess logs `[WARN] Invalid access: ...` and continues normally
  - **Verified 2026-02-04:** User rebuilt and confirmed notes load with correct titles and content

- [x] ~~**Step 4: Fix the underlying error in log file application**~~
  - **Resolved:** No separate fix needed. The "error" was Yjs's diagnostic warning, not a real error.

- [x] **Step 5: Fix iOS sharding case sensitivity (preventive)**
  - [x] Added `.lowercased()` to `getNoteDirectory` in `CRDTManager.swift:1295-1296`
  - [x] Added `.lowercased()` to `getSnapshotDirectory` in `SnapshotManager.swift:314-315`
  - Confirmed by ADR/storage/format-design.md lines 94-95: sharding uses lowercased characters

- [x] **Step 6: Fix `.crdtlog.zst` filename parsing for vector clock tracking**
  - [x] Added `.zst` suffix stripping in `parseLogFilenameHelper` (`ios-bridge.ts:500-501`)
  - [x] Updated both dot-format and underscore-format regex to use `baseName`
  - [x] Added 4 bridge-level tests via `bridge.parseLogFilename()` — all pass
  - [x] Added 2 regex-level tests — all pass
  - Total: 11 filename tests pass (was 5)

- [x] **Step 7: Fix SwiftLint CI errors in CRDTManagerTests.swift**
  - [x] Renamed `stateBase64_2` → `reloadedStateBase64`
  - [x] Renamed `updateBase64_2` → `unpinUpdateBase64`

- [x] **Step 8: Rebuild iOS bridge bundle and run tests** (partial)
  - [x] Rebuilt `ios-bridge-bundle.js` and copied to both iOS bundle locations
  - [x] 57 iOS tests pass (12 + 23 + 22), 0 failures
  - [x] 55 shared ios-bridge tests pass, 0 failures
  - [ ] 🟥 Full CI (ci-local.sh) not yet run — waiting for user approval

## Additional Fixes (not in original plan)

- [x] **Fix NoteDirectoryStructureTests.swift compilation errors**
  - `testCreateNewNoteCreatesAllSubdirectories` and `testCreateNewNoteDoesNotCreatePacksOrMeta` needed `async throws` (not just `throws`) because `createNewNote()` is now async

## Debug Log Analysis (2026-02-04)

Two debug.log files were analyzed. Both showed the same pattern — **confirming the deployed build did NOT have our fixes:**

**Evidence the deployed build is old:**

- Exception handler format: `[CRDTManager] JS Exception: TypeError: undefined is not an object` (old format, no `at ?:?:?` suffix, no stack trace line)
- No diagnostic logging: no `[ios-bridge] applyMultipleLogFiles:`, no `preparedLogs count=`, no `logsDir exists=`
- No `[WARN]` prefix from console.warn polyfill

**Pattern observed per note (113 notes, all identical):**

1. `loadNoteInfo(noteId): starting...`
2. `JS Exception: TypeError: undefined is not an object` ← 1st error (during snapshot/cache loading → Yjs warnPrematureAccess)
3. `loadNoteInfo(noteId): no cache, loading from scratch`
4. `JS Exception: TypeError: undefined is not an object` ← 2nd error (during log file application → console.warn in catch block)
5. `loadNoteInfo(noteId): note loaded, extracting metadata...`
6. Fragment length: 0, state size: 2 bytes (empty Yjs doc)
7. Title: "Untitled", preview: ""

## Deferred Items

(None — Step 4 resolved, Step 3 awaiting on-device verification)
