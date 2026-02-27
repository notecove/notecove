# NoteCove Codebase Review

## Bugs (Fix Immediately)

### BUG-1: FolderStorageManager offset calculation is wrong

**File:** `packages/shared/src/storage/folder-storage-manager.ts:301`

```typescript
lastOffset = record.offset + record.data.length + 20; // WRONG
```

Every other storage manager uses `record.offset + record.bytesRead`. The `+ 20` is a magic number that guesses the header size but ignores varint encoding. This corrupts the vector clock offset, causing re-reads or skipped records depending on record sizes.

### BUG-2: FolderStorageManager swallows truncation errors

**File:** `packages/shared/src/storage/folder-storage-manager.ts:303-308`

All other storage managers rethrow truncation errors to trigger retry in ActivitySync. FolderStorageManager `console.warn`s and continues, permanently losing updates until full reconciliation.

### BUG-3: `KNOWN_ITEM_TYPES` missing `'virtual-folder'`

**File:** `packages/shared/src/storage/activity-logger.ts:50`

The `compactActivityLogContent()` function misidentifies `virtual-folder` entries as old-format, keying them as `note|virtual-folder` instead of `virtual-folder|0`. This breaks deduplication during compaction.

### BUG-4: `loadNoteFromCache` doesn't set ref count

**File:** `packages/shared/src/ios-bridge/note-operations.ts:539-564`

Notes loaded via cache never get `noteRefCounts.set(noteId, 1)`. If `createNote` was called first (ref=1) and then `loadNoteFromCache` is called, the ref count isn't incremented. A subsequent `closeNote` prematurely destroys the doc.

### BUG-5: `broadcastToAll` missing `isDestroyed()` check

**File:** `packages/desktop/src/main/ipc/handlers/index.ts:196-207`

`BrowserWindow.getAllWindows()` can return windows being destroyed. `webContents.send()` on a destroyed window throws. This is called from async sync contexts where windows may close. Same pattern repeated in ~40 places via direct `BrowserWindow.getAllWindows().forEach(...)`.

### BUG-6: Misleading test asserts opposite of name

**File:** `packages/desktop/src/main/crdt/__tests__/crdt-manager.test.ts:687-722`

Test name: "should only write to disk **once**". Assertion: `expect(mockStorageManager.writeNoteUpdate).toHaveBeenCalledTimes(2)`. The comment explains why (content + metadata), but the test name is wrong.

---

## Critical Architecture Issues

### ARCH-1: Six storage managers with copy-pasted `applyLogRecords`

**Files:** `note-storage-manager.ts`, `task-storage-manager.ts`, `folder-storage-manager.ts`, `project-storage.ts`, `projects-storage.ts`, `smart-folder-storage.ts`

The `applyLogRecords`, `initializeSequenceFromVectorClock`, and `getLogWriter` methods are structurally identical across all six files (~300 lines each, ~1800 lines total duplication). BUG-1 and BUG-2 exist _because_ of this duplication — the FolderStorageManager copy diverged. A shared utility or base class would eliminate all three bugs simultaneously and prevent future divergence.

Also duplicated: `VectorClock`, `LogCompressionOptions`, `SaveUpdateResult` interfaces are redefined in each file. `smart-folder-storage.ts` imports them from `note-storage-manager.ts`, creating a conceptually wrong dependency.

### ARCH-2: `index.ts` (main process) is a 1695-line god file

**File:** `packages/desktop/src/main/index.ts`

Contains: app lifecycle, DB init, SD init (~200 lines), profile selection, instance registry, CLI server, SD watcher setup, power monitor (~100 lines), inline IPC handlers (~100 lines), menu creation, window restoration, and a 226-line `handleNewStorageDir` function-within-a-function.

### ARCH-3: `App.tsx` is an 1818-line god component with ~50 state variables

**File:** `packages/desktop/src/renderer/src/App.tsx`

Manages theme, panel layout, note/task selection, 8+ window modes, menu commands, SD init/shutdown/reindex, export/import, CLI auth, window title, folder selection, tag filters, tooltips. Every state change re-renders the entire tree.

### ARCH-4: `DatabaseManager.swift` is a god object

**File:** `packages/ios/NoteCove/Database/DatabaseManager.swift` (102KB+)

Handles Notes/Folders/Tags/Tasks/Projects/Comments/SmartFolders CRUD, activity log state, OEmbed/favicon/thumbnail caching, app state KV store, sync state, FTS5 search, image cache, 14 schema migrations, profile presence. Has `// swiftlint:disable:this type_body_length`.

### ARCH-5: iOS schema version 14 vs desktop version 26 — significant divergence

**Desktop:** `packages/shared/src/database/schema.ts` → version 26
**iOS:** `packages/ios/NoteCove/Database/Schema.swift` → version 14

Missing from iOS: `list_position` column, `attachments` table (still uses `images`), `note_moves` table, `checkboxes` table, `users` table. Different migration strategies (shared sequential numeric vs GRDB named string migrations). No compatibility matrix or shared schema generation.

### ARCH-6: Adding a task field requires 15+ file changes across 2 languages

Shotgun surgery: `task-types.ts` → `types.ts` → `note-doc.ts` → `ios-bridge/types.ts` → `task-operations.ts` → `schema.ts` → `schema-repository.ts` → `task-repository.ts` → `task-handlers.ts` → `Schema.swift` → `DatabaseManager.swift` → `Task.swift` → `CRDTManager+Tasks.swift` → `TaskDataBridge.swift` → views.

### ARCH-7: Tag/link/taskLink extraction duplicated 4+ times on desktop

**Files:** `note-handlers.ts:246-338`, `note-edit-handlers.ts:676-754`, `sd-watcher-callbacks.ts:174-194`, `sd-watcher-callbacks.ts:352-396`

Same ~40-line block: extract links, diff against DB, add/remove. Should be `syncNoteIndexes(noteId, contentText, database)`.

### ARCH-8: `reloadItem` duplicates `reloadNote` in sd-watcher-callbacks.ts

140+ lines of near-identical code that has already diverged in behavior (e.g., `reloadItem` has `wasDeletedBefore` tracking and `note:deleted` broadcast that `reloadNote` doesn't).

---

## Medium Priority

### MED-1: Missing write queues in FolderStorageManager, ProjectsStorage, SmartFolderStorage

Note and Task managers serialize writes with promise-chaining queues. The three singleton managers don't. If `appendRecord` ever becomes multi-step, these will corrupt logs.

### MED-2: `IPCHandlers` constructor takes 17 positional parameters

**File:** `packages/desktop/src/main/ipc/handlers/index.ts:119-137`

Should be a single options/dependencies object. Easy to swap two callbacks at the call site.

### MED-3: IPC types not enforced end-to-end

Channel strings are the sole link between preload and main handler types. Preload casts `ipcRenderer.invoke()` return as `Promise<T>`. Change a handler's return type and no compiler error in preload or renderer.

### MED-4: `@tiptap/suggestion` version 2.x in shared vs 3.x in desktop

Major version mismatch for the same dependency across packages.

### MED-5: No shared `tsconfig.base.json`; desktop strict flags not in shared

Desktop has `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, etc. Shared lacks them. Code compiling in shared may fail when consumed by desktop.

### MED-6: `AppError`/`ConsoleLogger` infrastructure built but unused

**Files:** `packages/shared/src/logging/error-handler.ts`, `console-logger.ts`

Built proper error categories and structured logging. Never adopted — raw `console.log` everywhere.

### MED-7: iOS ADR violations — NoteListView loads CRDT for folder breadcrumbs

**File:** `packages/ios/NoteCove/Views/NoteListView.swift:1116-1163`

Calls `folderBridge.loadFolderTreeState()` from a View to get folder names. This triggers CRDT log replay. Folder data is already in the DB.

### MED-8: Stale closure in App.tsx SD deletion handler

**File:** `packages/desktop/src/renderer/src/App.tsx:924-993`

Uses state values directly instead of refs. The note deletion handler (lines 996-1090) correctly uses `selectedNoteIdRef`, `activeSdIdRef`, `minimalModeRef`. SD deletion handler doesn't.

### MED-9: No cancellation in `fetchNoteMetadata`

**File:** `packages/desktop/src/renderer/src/App.tsx:418-438`

Rapid note changes could cause wrong title to display (stale async resolve). Other similar effects in the same file do use cancellation flags.

### MED-10: iOS CRDTManager+Tasks.swift — 12 methods × ~50 lines of identical boilerplate

Every task write operation copies the same load-if-not-open / invoke-bridge / save / update-DB / close-if-not-open pattern. ~600 lines that could be ~100.

### MED-11: iOS bridge classes are pure passthrough

`NoteDataBridge`, `TaskDataBridge`, `FolderDataBridge`, `ProjectDataBridge`, `BoardDataBridge` — 450+ lines of 1-line delegations to `CRDTManager.shared` with zero value-add.

### MED-12: CORS `origin: true` with `credentials: true` on web server

**File:** `packages/desktop/src/main/web-server/server.ts:140-143`

Any website can make authenticated requests to the local server. Token auth mitigates but `origin: true` is overly permissive.

### MED-13: Excessive production logging (both platforms)

- `console.trace` in `NoteStorageManager.saveDbSnapshot` fires on every edit
- NoteStorageManager.applyLogRecords has ~15 debug log lines never cleaned up
- iOS: ~100+ `print()` calls not gated behind `#if DEBUG`, including in computed properties called during SwiftUI body evaluation
- iOS `DebugLogger` uses `%{public}@` for all messages — sensitive data visible in device logs

### MED-14: `generateBase32Id` duplicated 3 times

Canonical in `packages/shared/src/utils/id-generation.ts`, copy in `packages/desktop/src/renderer/src/utils/id-generation.ts` (comment: "copy for renderer process"), Swift port in `packages/ios/NoteCove/Utilities/Base32IdGenerator.swift`.

### MED-15: `restoreTask` uses raw SQL bypassing DatabaseManager

**File:** `packages/ios/NoteCove/CRDT/CRDTManager+Deletion.swift:151-157`

Updates `notes` table directly with `db.execute(sql:...)` instead of using `DatabaseManager`. Also doesn't update the tasks view.

---

## Low Priority / Nitpicks

### LOW-1: `hasDeletedAncestor()` is O(n\*d) — uses `.find()` in a loop

**File:** `packages/shared/src/crdt/folder-tree-doc.ts:156-184`

Should build `Map<UUID, Folder>` once for O(1) lookups.

### LOW-2: JSON.parse of vector clocks from DB has no error handling

Six storage managers do `JSON.parse(cached.vectorClock) as VectorClock` with no try/catch. Corrupted DB value = unloadable note. Should fallback to empty `{}`.

### LOW-3: crash-recovery.ts sets offset to 0 after recovery

Forces full re-read of all log files on next sync. Safe (Yjs deduplicates) but wasteful.

### LOW-4: No path traversal validation on note/task IDs used in file paths

IDs are generated internally but a defensive `!id.includes('..')` check in storage managers would be cheap insurance.

### LOW-5: Note discovery does O(N) individual DB lookups

**File:** `packages/desktop/src/main/note-discovery.ts:135-147`

Each note checked against DB individually. Batch `WHERE id IN (...)` would be better for large SDs.

### LOW-6: `useTasks.ts` has 13 hooks with duplicated state/effect patterns

**File:** `packages/desktop/src/renderer/src/hooks/useTasks.ts` (1443 lines)

Each hook: `[data, setData]`, `[loading, setLoading]`, `[error, setError]`, same effect pattern. Generic `useAsyncResource<T>` factory would halve the file.

### LOW-7: Triple-duplicated text extraction in TipTapEditor.tsx

**File:** `packages/desktop/src/renderer/src/components/EditorPanel/TipTapEditor.tsx` — lines 780, 1099, 1129

Same `editor.state.doc.descendants()` loop. Extract to `extractContentText()`.

### LOW-8: Triple-duplicated reorder pattern in NotesListPanel.tsx

**File:** `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanel.tsx:181-499`

Smart folder, note, and task reorder logic follow identical pattern. Generic `useOptimisticReorder<T>` hook.

### LOW-9: Skipped race condition test for CRDT sequence violation

**File:** `packages/desktop/src/main/crdt/__tests__/crdt-manager.test.ts:1172`

120-line test for a critical bug fix is `.skip`'d with "needs investigation". The bug could regress.

### LOW-10: Test copies private function instead of testing real code

**File:** `packages/desktop/src/main/crdt/__tests__/adaptive-snapshot.test.ts:18-39`

Copies `calculateSnapshotThreshold` and tests the copy. Real function changes won't be caught.

### LOW-11: Dual date library usage

Desktop depends on both `date-fns` and `dayjs`.

### LOW-12: 12 unused `sdURL` bindings in CRDTManager+Tasks.swift

Every task write binds `let sdURL = activeDir.url` but never uses it.

### LOW-13: `_Concurrency.Task` instead of `Task` throughout iOS

Because model `Task` shadows Swift's `Task`. Consider renaming model to `TaskItem`.

### LOW-14: `attachment.ts` not re-exported from `types/index.ts`

Orphaned from barrel export.

### LOW-15: IPC handler test mock boilerplate duplicated across 12 files

~66 lines of identical `jest.mock()` setup in each handler test file.

---

## "Argue Against This Design"

### The CRDT-everywhere architecture is expensive for what it buys

Every piece of data in NoteCove — notes, folders, projects, tasks, smart folders — goes through a Yjs CRDT with binary log files, vector clocks, activity logs, snapshots, and compaction. This is a significant amount of machinery. The question: **does every entity type need conflict-free replicated semantics?**

- **Notes**: Yes, clearly. Concurrent text editing is the core use case.
- **Tasks/Projects/Folders/Smart Folders**: These are structured metadata where last-writer-wins would produce the same user-visible result 99.9% of the time. Two devices renaming the same folder simultaneously is vanishingly rare, and when it happens, the user would accept either result.

The cost of CRDT-for-everything is enormous: 6 storage managers, 6 activity log types, 6 DB cache layers, vector clocks per entity type, crash recovery per entity type, and BUG-1/BUG-2 existing precisely because copy-pasting the 6th storage manager introduced errors.

**Alternative**: Use CRDTs for note content (where merging matters). Use a simpler operation log with last-writer-wins for structured metadata (folders, tasks, projects). This would eliminate ~60% of the storage manager code and the associated duplication bugs.

**Counter-argument**: The CRDT approach gives you a single, proven sync mechanism for everything. Maintaining two sync strategies (CRDT for content, LWW for metadata) adds its own complexity. The current approach is "one pattern fits all" which reduces cognitive load once you understand the pattern.

**My take**: The duplication is the real problem, not the architecture. If ARCH-1 is fixed (shared base class), the marginal cost of each new entity type becomes near-zero. The architecture is sound; the implementation needs consolidation.

### The iOS bridge layer is an abstraction without purpose

The DataBridge classes (NoteDataBridge, TaskDataBridge, etc.) exist solely for ADR compliance — preventing Views from calling CRDTManager directly. But every method is a 1-line delegation. The bridge adds no validation, no caching, no error transformation, no batching. It's 450+ lines of boilerplate that creates maintenance overhead without providing any actual abstraction benefit.

**Alternative**: Make `CRDTManager` internal to the module, expose only the bridge APIs. Or, have the bridges combine CRDT + DB operations atomically (which they should be doing anyway per the data-flow ADR).

### The SQL cache is doing too much manual work

Every CRDT write must be manually followed by SQL cache updates (extract title, extract tags, extract links, update FTS, etc.). This is error-prone — miss one extraction step and the UI shows stale data. The 4x-duplicated tag/link extraction (ARCH-7) is a symptom.

**Alternative**: Treat the SQL cache as a materialized view that rebuilds from CRDT state. Have a single `materializeNoteCache(noteId, doc)` function that extracts ALL derived data (title, preview, tags, links, task links, headings, FTS) and writes it all at once. This eliminates the N separate extraction steps and makes it impossible to forget one.

---

## "What Would You Do Differently?"

### 1. Extract a `CrdtStorageManager<T>` base class (highest impact)

This single change fixes BUG-1, BUG-2, adds write queues to all managers, consolidates interfaces, and cuts ~1500 lines. The generic parameter controls the item key shape (composite vs simple) and the doc type.

### 2. Create `materializeNoteCache()` and `materializeTaskCache()`

Single functions that take a CRDT doc and write ALL derived data to the SQL cache in one pass. Called from exactly one place per write path. Eliminates the 4x-duplicated extraction code.

### 3. Decompose `index.ts`, `App.tsx`, and `DatabaseManager.swift`

These three god files are where most of the "congealed rather than designed" feeling comes from. Each should be split into focused modules/hooks/extensions.

### 4. Add a schema compatibility matrix

A markdown table or automated test that verifies iOS and desktop schemas are compatible for all shared entity types. Catches divergence like the missing `list_position` column before it hits users.

### 5. Adopt the built-in `ConsoleLogger` and `AppError`

Someone built them. Use them. Replace raw `console.log('[Tag] ...')` with structured logging that can be filtered by level and category.

### 6. Make the DataBridges earn their keep

Instead of pure passthrough, have each bridge method do: CRDT update + SQL cache materialization + activity log entry. This makes the bridge the single source of truth for the write path, eliminating the scattered extraction/caching logic.
