# Data Flow Architecture

## Principle

**The UI never reads from CRDT storage directly. The database is the read layer; CRDT is the write/authority layer. The database is a write-through cache.**

This is the single most important architectural constraint for maintaining responsive UI and avoiding performance pitfalls where CRDT log replay (which grows with edit history) blocks user interactions.

## Data Flow Diagram

```
┌─────────────────────────────────────────────────────────┐
│                     User Interface                       │
│  (SwiftUI views, Electron renderer, TipTap editor)      │
│                                                          │
│   READS: always from DB ──────────┐                      │
│   WRITES: user actions ──┐        │                      │
└──────────────────────────┼────────┼──────────────────────┘
                           │        │
                           ▼        │
┌─────────────────────────────┐     │
│       Middle Layer          │     │
│  (CRDTManager, SyncService, │     │
│   IPC handlers, bridges)    │     │
│                             │     │
│   Applies writes to CRDT ───┼──┐  │
│   Updates DB (write-through) ┼──┼──┘
│   Emits DB change signals ──┼──┼───── async UI updates
└─────────────────────────────┘  │
                           │     │
                           ▼     ▼
┌──────────────────┐  ┌──────────────────┐
│   SQLite DB      │  │   CRDT Storage   │
│  (read cache)    │  │  (source of      │
│                  │  │   truth/authority)│
└──────────────────┘  └──────────────────┘
```

## The Three Data Paths

### 1. Local User Action (edit, create, delete, move)

```
UI action → Middle Layer → CRDT mutation → DB update → async UI update
```

The middle layer applies the change to the CRDT document, then extracts the relevant derived data and writes it to the database. The UI observes the database and updates reactively.

### 2. Remote Sync (incoming changes from other instances)

```
Remote CRDT logs → Middle Layer → CRDT merge → DB update → async UI update
```

The sync infrastructure detects new activity log entries, loads the relevant CRDT logs, merges them into the local CRDT state, extracts derived data, writes to the database, and the UI updates reactively via database observation.

### 3. UI Read (display data to user)

```
UI → DB query → display
```

The UI **always** reads from the database. Never from CRDT files, never by replaying logs, never by loading Yjs documents. The database is trusted for display (see [Startup Sync Strategy](../storage/startup-sync-strategy.md)).

## Rules

1. **If data isn't in the DB, add it to the DB** — don't have the UI reach into CRDT. The fix is always to populate the DB during the write/sync path, not to add a CRDT read path to the UI.

2. **DB updates trigger reactive UI** — on iOS, GRDB database observation delivers changes to SwiftUI views. On desktop, IPC events notify the renderer. The UI never polls CRDT state.

3. **CRDT replay cost grows with history** — a note with 500 edits requires replaying 500 log entries. This is acceptable during sync (background, incremental). It is never acceptable during a UI interaction (autocomplete, navigation, display).

4. **The DB is a denormalized view** — it's fine (and expected) to store derived/computed data in the DB that could theoretically be recomputed from CRDT. Examples: note titles, content previews, content text (for FTS), headings, link metadata. The cost of storage is trivial compared to the cost of CRDT replay.

5. **CRDT is authoritative** — if there's ever a conflict between DB cache and CRDT state, CRDT wins. The DB can always be rebuilt from CRDT (see tenet #4 in [Storage Implementation Tenets](../storage/Storage_Implementation_Tenets.md)). The "resync from CRDT" option in the Tools menu exists for this reason.

## Active SD Is a UI Concern

The concept of an "Active SD" — which Storage Directory the user currently has open or selected — belongs entirely to the user interface layer. **The sync system has no concept of an active SD.** It syncs all attached Storage Directories continuously and equally, regardless of which one the user is looking at.

Concretely:

- The sync poller, activity log consumer, and CRDT merge logic run on **all** attached SDs at all times.
- "Active SD" is a piece of renderer/UI state that controls what is displayed, not what is synced.
- No sync code should ever read or branch on "which SD is active". If you find yourself wanting to do that, it is a sign that logic intended for the UI layer has leaked into the sync layer.

This boundary prevents a class of bugs where switching SDs in the UI inadvertently pauses or skips sync for other SDs.

## What This Means in Practice

### Adding new displayable data

When you need to show something new in the UI that comes from document content (e.g., headings, backlinks, word count):

1. Add a column to the appropriate DB table (migration)
2. Populate it during the sync path (when CRDT state is already loaded)
3. Populate it during the local edit path (when the document is already open)
4. Query it from the DB in the UI layer
5. Subscribe to the relevant IPC update events (`note:updated`, `task:updated`, `note:external-update`, etc. — see rule #2 above) in the UI component so it refetches reactively. Querying once on mount/prop-change is not sufficient: a component that only fetches on mount will silently go stale whenever the underlying data changes somewhere else while it's open. `BacklinksPanel` subscribes to `note.onUpdated`/`task.onUpdated`/`note.onExternalUpdate` and debounces a refetch on each event, mirroring the existing pattern in `TagPanel`.

### Anti-pattern: Direct CRDT access from UI

```swift
// BAD: Loading CRDT just to extract headings for autocomplete
func handleGetHeadingsForNote(noteId: String) {
    let headings = CRDTManager.shared.extractHeadings(noteId: noteId)
    // This replays ALL log files from scratch — O(edit history)
}

// GOOD: Read from DB cache
func handleGetHeadingsForNote(noteId: String) {
    let headings = DatabaseManager.shared.getHeadingsForNote(id: noteId)
    // This is a simple SELECT — O(1)
}
```

## Relation to Existing Tenets

This ADR formalizes and elaborates on two existing tenets from [Storage Implementation Tenets](../storage/Storage_Implementation_Tenets.md):

- **Tenet #5**: _"For any structure that results from CRDTs, cache the snapshot in the database"_
- **Tenet #8**: _"The UI should only read from the database, never the raw files"_
- **Tenet #9**: _"The sync infrastructure should update the database and send appropriate signals to the UI to be able to update in real time"_

This ADR makes explicit the complete data flow that those tenets imply, and names the anti-pattern (direct CRDT access from UI) that violates them.

## Checklist for New Features

- [ ] Does the UI need to display any data derived from CRDT content?
  - [ ] Yes → Is that data already in the DB?
    - [ ] No → Add a DB column/table, populate during sync and local edit paths
    - [ ] Yes → Query from DB
- [ ] Does any UI code path call `CRDTManager` directly for reads?
  - [ ] Yes → Refactor to read from DB instead
- [ ] Are DB changes observable by the UI (GRDB observation on iOS, IPC events on desktop)?
  - [ ] Yes → UI will update reactively
