---
status: active
date: 2025-11-23
tags: [ipc, electron, protocol, communication]
---

# IPC Protocol Documentation

This document describes the Inter-Process Communication (IPC) protocol between NoteCove's main process and renderer processes.

## Overview

NoteCove uses Electron's IPC system for communication between the main process (Node.js) and renderer processes (Chromium). The main process manages CRDT documents in memory, file I/O, and database operations, while renderer processes handle the UI.

## Architecture

```
┌─────────────────┐         IPC Commands            ┌──────────────────┐
│                 │ ──────────────────────────────> │                  │
│   Renderer      │                                 │  Main Process    │
│   (React UI)    │        IPC Events               │  (CRDT Manager)  │
│                 │ <────────────────────────────── │                  │
└─────────────────┘                                 └──────────────────┘
                                                            │
                                                            │
                                                            ▼
                                                    ┌──────────────────┐
                                                    │  File System     │
                                                    │  SQLite DB       │
                                                    └──────────────────┘
```

##Data Flow

### Renderer → Main (Commands)

1. User edits note in TipTap editor
2. TipTap generates Yjs update
3. Renderer sends `note:applyUpdate` command with update bytes
4. Main applies update to in-memory Yjs document
5. Main writes update to disk
6. Main broadcasts `note:updated` event to all renderers

### Main → Renderer (Events)

1. File watcher detects new update file
2. Main reads update from disk
3. Main applies update to in-memory Yjs document
4. Main broadcasts `note:updated` event
5. All renderers receive event and apply update to their local Yjs docs

## Commands (Renderer → Main)

Commands are invoked using `window.electronAPI.<namespace>.<method>()` and return Promises.

### Note Operations

#### `note:load`

Load a note's CRDT document into memory and start watching its files.

**Parameters:**

- `noteId: string` - Note ID

**Returns:** `Promise<void>`

**Usage:**

```typescript
await window.electronAPI.note.load('note-123');
```

#### `note:unload`

Unload a note from memory when no windows have it open (decrements ref count).

**Parameters:**

- `noteId: string` - Note ID

**Returns:** `Promise<void>`

**Usage:**

```typescript
await window.electronAPI.note.unload('note-123');
```

#### `note:applyUpdate`

Apply a Yjs update to a note's CRDT document.

**Parameters:**

- `noteId: string` - Note ID
- `update: Uint8Array` - Yjs update bytes
- `skipTimestampUpdate?: boolean` - If `true`, skips updating the note's modified timestamp after applying the update. Used during editor initialization (while loading) to avoid marking a note as modified when the editor is simply restoring its initial state from the CRDT.

**Returns:** `Promise<void>`

**Usage:**

```typescript
const update = Y.encodeStateAsUpdate(doc);
await window.electronAPI.note.applyUpdate('note-123', update);

// During initialization — suppress timestamp update
await window.electronAPI.note.applyUpdate('note-123', update, true);
```

#### `note:create`

Create a new note in the specified sync directory and folder.

**Parameters:**

- `sdId: string` - Sync directory ID
- `folderId: string` - Parent folder ID
- `initialContent: string` - Initial note content

**Returns:** `Promise<string>` - New note ID

**Usage:**

```typescript
const noteId = await window.electronAPI.note.create('sd-1', 'folder-inbox', 'Hello World');
```

#### `note:delete`

Mark a note as deleted in the CRDT (soft delete).

**Parameters:**

- `noteId: string` - Note ID

**Returns:** `Promise<void>`

**Usage:**

```typescript
await window.electronAPI.note.delete('note-123');
```

#### `note:move`

Move a note to a different folder.

**Parameters:**

- `noteId: string` - Note ID
- `newFolderId: string` - New parent folder ID

**Returns:** `Promise<void>`

**Usage:**

```typescript
await window.electronAPI.note.move('note-123', 'folder-work');
```

#### `note:getMetadata`

Get note metadata from SQLite cache.

**Parameters:**

- `noteId: string` - Note ID

**Returns:** `Promise<NoteMetadata>`

```typescript
interface NoteMetadata {
  noteId: string;
  title: string;
  folderId: string;
  createdAt: number;
  modifiedAt: number;
}
```

**Usage:**

```typescript
const metadata = await window.electronAPI.note.getMetadata('note-123');
console.log(metadata.title);
```

### Folder Operations

#### `folder:create`

Create a new folder in the specified sync directory.

**Parameters:**

- `sdId: string` - Sync directory ID
- `parentId: string` - Parent folder ID (or root ID)
- `name: string` - Folder name

**Returns:** `Promise<string>` - New folder ID

**Usage:**

```typescript
const folderId = await window.electronAPI.folder.create('sd-1', 'root', 'Work Projects');
```

#### `folder:delete`

Delete a folder (soft delete in CRDT).

**Parameters:**

- `folderId: string` - Folder ID

**Returns:** `Promise<void>`

**Usage:**

```typescript
await window.electronAPI.folder.delete('folder-old');
```

## Events (Main → Renderer)

Events are received by registering listeners using `window.electronAPI.<namespace>.on<EventName>()`.

### Note Events

#### `note:updated`

Fired when a note's CRDT is updated (from local or remote changes).

**Payload:**

- `noteId: string` - Note ID
- `update: Uint8Array` - Yjs update bytes

**Usage:**

```typescript
const cleanup = window.electronAPI.note.onUpdated((noteId, update) => {
  if (noteId === currentNoteId) {
    Y.applyUpdate(localDoc, update);
  }
});

// Later: cleanup when component unmounts
cleanup();
```

#### `note:deleted`

Fired when a note is deleted.

**Payload:**

- `noteId: string` - Note ID

**Usage:**

```typescript
const cleanup = window.electronAPI.note.onDeleted((noteId) => {
  // Close note if currently open
  if (noteId === currentNoteId) {
    closeNote();
  }
});
```

### Folder Events

#### `folder:updated`

Fired when the folder structure changes.

**Payload:**

- `folderId: string` - Folder ID (or 'root' for entire tree)

**Usage:**

```typescript
const cleanup = window.electronAPI.folder.onUpdated((folderId) => {
  // Refresh folder tree
  refreshFolderTree();
});
```

### Sync Events

#### `sync:progress`

Fired during initial SD indexing to show progress.

**Payload:**

- `sdId: string` - Sync directory ID
- `progress: SyncProgress`

```typescript
interface SyncProgress {
  sdId: string;
  totalFiles: number;
  processedFiles: number;
  phase: 'scanning' | 'indexing' | 'complete';
}
```

**Usage:**

```typescript
const cleanup = window.electronAPI.sync.onProgress((sdId, progress) => {
  updateProgressBar(progress.processedFiles / progress.totalFiles);

  if (progress.phase === 'complete') {
    showNotification('Sync directory indexed');
  }
});
```

## Error Handling

All IPC commands return Promises that reject with an Error if the operation fails:

```typescript
try {
  await window.electronAPI.note.load('note-123');
} catch (error) {
  console.error('Failed to load note:', error);
  showErrorToast(error.message);
}
```

## Security Considerations

- The preload script uses `contextBridge` to safely expose IPC methods
- Renderer processes cannot directly access Node.js APIs
- All IPC communication goes through the preload script
- Update bytes are transferred as Uint8Array (binary data)

## Implementation Notes

### Document Lifecycle

1. **Load**: Renderer calls `note:load` → Main loads all updates from disk → Creates in-memory Yjs doc
2. **Edit**: Renderer generates update → Calls `note:applyUpdate` → Main applies to doc and writes to disk
3. **Sync**: File watcher detects remote update → Main applies to doc → Broadcasts `note:updated` event
4. **Unload**: Renderer calls `note:unload` → Main decrements ref count → Destroys doc if ref count = 0

### Reference Counting

The main process maintains a reference count for each loaded note. Multiple renderer windows can have the same note open simultaneously:

- `note:load` increments ref count
- `note:unload` decrements ref count
- Document is only destroyed when ref count reaches 0

### Event Broadcasting

All events are broadcast to all renderer windows. It's the renderer's responsibility to filter events by note/folder ID if needed.

#### Focus-based filtering (GH #72)

A second filtering axis exists for window-scoped Tools-menu commands (`MENU_CHANNELS` in `@notecove/shared`: View History, View Backlinks, Item Info, View Item JSON, Create Snapshot) plus Navigate Back/Forward. These act on "whatever note/task is showing in the currently active window" rather than a specific note/folder ID, so ID-based filtering doesn't apply — instead, `safeBroadcast` sends to every window and each renderer must ignore the event unless its own window currently has OS focus.

This is deliberately decided in the renderer via `document.hasFocus()`, not in the main process via `BrowserWindow.getFocusedWindow()`/`.isFocused()`: those main-process APIs are unreliable for single-note windows and were the root cause of the original bug (Cmd+Shift+B not opening the Backlinks pane). Renderers must wrap these handlers with `focusGuardedMenuHandler()` (`packages/desktop/src/renderer/src/utils/menu-command-guard.ts`) rather than checking `document.hasFocus()` inline. A hidden, not-yet-configured `WindowPool` window also reports `document.hasFocus() === true` (a `show: false` window never loses OS focus), so pooled windows must additionally be excluded by their own pending-configure flag — the focus check alone is not sufficient for them.

## Type Safety

The IPC contract is defined in `packages/desktop/src/main/ipc/contract.ts` and provides compile-time type safety for channel signatures.

### Key Files

- **`contract.ts`** — `IPCCommandContract` and `IPCEventContract` interfaces mapping channel names to typed params + returns
- **`typed-ipc.ts`** — `typedHandle()` wrapper for main-process handler registration
- **`src/preload/typed-invoke.ts`** — `typedInvoke()` wrapper for renderer-side invocations
- **`__tests__/ipc-contract.typetest.ts`** — Compile-time tests verifying type safety

### Migration Status

Channels are migrated incrementally to the typed contract. The note and folder namespaces are covered. New channels should be added to `IPCCommandContract` or `IPCEventContract` when created.

### Decision: Separate ADR?

No separate ADR warranted — this is an implementation detail of the existing IPC protocol, not an architectural decision. The typed contract enhances the protocol without changing its semantics.

## CLI Server (HTTP over Unix Socket)

In addition to Electron IPC, NoteCove exposes an HTTP server on a Unix socket for the `notecove` CLI tool. The socket path is derived from `instanceId` via `getSocketPath(instanceId)`.

### Task Creation Tenet: CRDT Before SQL

**Task creation MUST initialize CRDT before writing the SQL record.** Both the IPC handler (`task:create`) and the CLI `POST /cli/tasks` endpoint follow a three-phase pattern:

1. **Prepare** — validate input and resolve all defaults (project lookup, state resolution, ID generation, list position calculation) via `taskRepo.prepareTaskCreation(input)`. No writes happen in this phase.
2. **CRDT init** — initialize the task's CRDT document using the prepared data via `initializeTaskCrdt(ctx, prepared)` (IPC) or inline (CLI rich-content formats). This persists the CRDT file to disk before any SQL is written.
3. **SQL insert** — write the database record via `taskRepo.insertPreparedTask(prepared)`.

**Rationale:** CRDT is the source of truth for sync. If the SQL insert fails after CRDT initialization, the CRDT file on disk will eventually be discovered by the file watcher and re-indexed — the creation is self-healing. If CRDT were written after SQL, a CRDT init failure would leave a DB record that appears in the UI but never replicates to other instances or iOS.

**List position consistency:** The list position (fractional index) is computed during the prepare phase so that CRDT and SQL receive the same value. Previously, the IPC handler passed `null` for `listPosition` in the CRDT while SQL had the computed value — this discrepancy is now eliminated.

**Key files:**

- `task-handlers.ts` — `handleCreateTask` and `initializeTaskCrdt` helper (shared with CLI server)
- `task-repository.ts` — `prepareTaskCreation`, `insertPreparedTask`, and the `PreparedTaskCreation` type

### CLI Mutation Tenet: CRDT Before SQL

**All CLI task mutations MUST write to CRDT before SQL.** The CLI server endpoints that mutate task data must follow the same write order as the IPC handlers:

1. `crdtManager.loadNote(task.id, task.sdId, true)` — load or lazy-init CRDT document
2. Apply mutation to `noteDoc` (e.g., `noteDoc.updateMetadata(...)`, `noteDoc.markDeleted()`)
3. `crdtManager.unloadNote(task.id)` — persist CRDT bytes to disk
4. SQL update (e.g., `taskRepo.updateTask(...)`, `taskRepo.deleteTask(...)`)

**Rationale:** CRDT is the source of truth for sync. The CRDT update files written in step 3 are what propagate changes to:

- Other desktop instances (via activity log polling)
- iOS (via file sync)

If a CLI handler writes SQL only and skips CRDT, the change will appear locally but will not replicate anywhere. This was the root cause of the bug fixed in 2026-03 (CLI task mutations not syncing to iOS).

**Affected endpoints:**

| Endpoint                                             | CRDT mutation                         | SQL mutation                       |
| ---------------------------------------------------- | ------------------------------------- | ---------------------------------- |
| `PATCH /cli/tasks/:taskId`                           | `noteDoc.updateMetadata(...)`         | `taskRepo.updateTask(...)`         |
| `DELETE /cli/tasks/:taskId`                          | `noteDoc.markDeleted()`               | `taskRepo.deleteTask(...)`         |
| `POST /cli/tasks/:taskId/blockers`                   | `noteDoc.addBlocker(blockerId)`       | `taskRepo.addBlockingTask(...)`    |
| `DELETE /cli/tasks/:taskId/blockers/:blockerId`      | `noteDoc.removeBlocker(blockerId)`    | `taskRepo.removeBlockingTask(...)` |
| `POST /cli/tasks/:taskId/discovered-from`            | `noteDoc.addDiscoveredFrom(sourceId)` | `taskRepo.addDiscoveredFrom(...)`  |
| `POST /cli/tasks/:taskId/comments`                   | `noteDoc.addCommentThread(...)`       | `db.upsertCommentThread(...)`      |
| `POST /cli/tasks/:taskId/comments/:threadId/replies` | `noteDoc.addReply(threadId, ...)`     | `db.upsertCommentReply(...)`       |
| `POST /cli/notes/:noteId/comments`                   | `noteDoc.addCommentThread(...)`       | `db.upsertCommentThread(...)`      |
| `POST /cli/notes/:noteId/comments/:threadId/replies` | `noteDoc.addReply(threadId, ...)`     | `db.upsertCommentReply(...)`       |

**Implementation:** Use the `withTaskCrdt(ctx, task, fn)` helper exported from `task-handlers.ts`. It handles ref-counted load/unload and lazy initialization for legacy tasks.

**Test coverage:** `src/main/cli-server/__tests__/cli-task-crdt.test.ts` verifies CRDT-before-SQL ordering for each endpoint. `e2e/cli-task-sync.spec.ts` verifies end-to-end CRDT replication between instances.

### Authentication

The CLI server uses a shared secret for authentication. In `NODE_ENV=test`, the hardcoded token `'Bearer test-secret'` is accepted to simplify E2E testing.

## Future Enhancements

Planned additions to the IPC protocol:

- `note:pack` - Compact a note's update files
- `sd:add` - Add a new sync directory
- `sd:remove` - Remove a sync directory
- `search:query` - Full-text search
- `tag:add` - Add tag to note
- `tag:remove` - Remove tag from note
