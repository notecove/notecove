# Questions — Review Fixes

## Relevant Design Documents

- `ADR/storage/format-design.md` — binary log format, offset/sequence semantics
- `ADR/storage/yjs-sync-architecture.md` — vector clocks, origin markers
- `ADR/storage/activity-log-consumption.md` — activity log compaction
- `ADR/architecture/data-flow.md` — UI reads from DB, write path requirements

## Scope

The review found 6 bugs, 8 critical architecture issues, 15 medium, and 15 low items. Doing everything in one branch would be enormous. I'd like to break this into phases.

### Q1: Phasing

I'm proposing 3 phases for this branch. Each phase is independently committable and testable:

**Phase 1 — Bug fixes (small, targeted, high-value)**

- BUG-1: FolderStorageManager offset calculation (`record.bytesRead`)
- BUG-2: FolderStorageManager swallow truncation errors (add rethrow)
- BUG-3: `KNOWN_ITEM_TYPES` missing `'virtual-folder'`
- BUG-4: `loadNoteFromCache` ref counting
- BUG-5: `broadcastToAll` missing `isDestroyed()` check + consolidate ~58 direct broadcast sites to use it
- BUG-6: Misleading test name
- MED-13: Remove `console.trace` and excessive debug logging from NoteStorageManager

**Phase 2 — Storage manager consolidation (the big refactor)**

- Extract shared interfaces (`VectorClock`, `SaveUpdateResult`, `LogCompressionOptions`, `CRDTLogPaths`, `LoadResult`) to `packages/shared/src/storage/storage-types.ts`
- Extract shared utility functions (`applyLogRecords`, `getLogWriter`, `initializeSequenceFromVectorClock`, `saveUpdate`, `loadSnapshotIntoDoc`, `loadFromCacheCommon`, `finalize`) to `packages/shared/src/storage/crdt-storage-engine.ts`
- Refactor all 6 storage managers to delegate to the shared engine
- Add write queues to singleton managers (folder, projects, smart-folder) for consistency

**Phase 3 — Tag/link extraction consolidation**

- Extract `syncNoteIndexes(database, noteId, contentText)` utility
- Refactor 4 call sites to use it
- Fix missing tag extraction in sd-watcher-callbacks (sites 3 and 4)

Does this phasing work? Or would you rather I include/exclude anything?

**A:** makes sense

### Q2: BUG-5 scope — broadcast consolidation

There are ~58 sites across `sd-watcher-callbacks.ts`, `sd-watcher-manager.ts`, `ipc/events.ts`, `ipc/handlers/index.ts`, `note-discovery.ts`, and `index.ts` that do `BrowserWindow.getAllWindows().forEach(w => w.webContents.send(...))` directly.

Two options:

1. **Fix `broadcastToAll` and `IPCEvents` only** — add `isDestroyed()` guard to the 5 centralized methods. The ~50 direct sites in sd-watcher-\* and index.ts remain unfixed but are lower risk.
2. **Full consolidation** — create a `safeBroadcast()` utility, refactor all ~58 sites to use it. Bigger change but eliminates the bug class entirely.

I'd lean toward option 2 since it's mechanical and eliminates future recurrence. Thoughts?

**A:** agree

### Q3: Storage engine design — utility functions vs class

The storage manager analysis found these identical methods across all 6 managers:

- `applyLogRecords` (~100 lines each, 600 total)
- `getLogWriter` with compression callback (~35 lines each, 210 total)
- `initializeSequenceFromVectorClock` (~15 lines each, 90 total)
- `saveUpdate` (~30 lines each, two variants: queued vs direct)
- `loadSnapshotIntoDoc` (~30 lines each)
- `loadFromCache` pattern (~30 lines each)
- `finalize` (~5 lines each)

Two approaches:

**A: Standalone utility functions** (`crdt-storage-engine.ts`)
Each manager calls `applyLogRecords(doc, vectorClock, logsDir, fs, tag)` etc. The managers remain independent classes that compose these utilities. Less coupling, easier to understand.

**B: Base class** (`CRDTStorageManagerBase`)
Managers extend the base class. The base provides the common methods and abstract methods for the DB adapter. More OOP, more coupling, but enforces consistency.

I lean toward **A** (utility functions) since the managers have different public APIs and the DB adapter interfaces vary enough that an abstract base class would need awkward generics. Utility functions keep each manager in control of its own API shape while sharing the implementation. What's your preference?

**A:** Agree A

### Q4: Items I'd defer to a separate branch

These items from the review are real but belong in separate focused work:

- **ARCH-2/3/4**: God file decomposition (index.ts, App.tsx, DatabaseManager.swift) — huge scope, orthogonal to this work
- **ARCH-5**: iOS/desktop schema divergence — requires a design decision about schema sharing strategy
- **ARCH-6**: Shotgun surgery for new fields — structural problem, needs a codegen or protocol approach
- **ARCH-8**: reloadItem/reloadNote dedup — intertwined with sd-watcher-callbacks refactor
- **MED-2**: IPCHandlers 17-param constructor — trivial but unrelated
- **MED-3**: End-to-end IPC typing — needs design work
- **MED-4/5**: tsconfig/dependency version issues — unrelated
- **MED-6**: Adopt ConsoleLogger/AppError — big codebase-wide change
- **All LOW items** — individually small but collectively large

Acceptable to defer these?

**A:** yes, write me a file I can throw at /feature after the current work is complete

## Verification Strategy

This is a pure refactoring + bug fix task. No new features, no format changes, no UI changes.

- **Unit tests**: Existing storage manager tests should continue passing (they test the public API which doesn't change). Add targeted tests for each bug fix.
- **Integration**: Run full CI (`pnpm test`, typecheck, lint, iOS build)
- **No E2E needed**: Behavior doesn't change from the user's perspective
- **No iOS XCTest changes**: The iOS bridge bugs (BUG-4) are in TypeScript code tested by Jest
