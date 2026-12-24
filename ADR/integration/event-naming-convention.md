---
status: active
date: 2026-04-14
tags: [ipc, events, event-bus, naming, convention, broadcastToAll, renderer]
---

# Event Naming Convention: Colon-Syntax vs Dot-Syntax

## Decision

There are two event transports in the desktop main process. Each has its own naming convention:

| Transport                           | Syntax                 | Example                             | Consumer                                |
| ----------------------------------- | ---------------------- | ----------------------------------- | --------------------------------------- |
| **Electron IPC** (`broadcastToAll`) | `entity:specificEvent` | `task:updated`, `task:stateChanged` | Renderer process (React UI via preload) |
| **EventBus** (`emitLocalEvent`)     | `entity.verb`          | `task.modified`, `task.created`     | SSE stream → CLI, MCP, external tools   |

**Rule**: A given channel name belongs to exactly one transport. Never use a dot-syntax name with `broadcastToAll`, and never use a colon-syntax name with `emitLocalEvent`.

## Rationale

The colon-syntax IPC channels are the original event system. The dot-syntax EventBus was added later to support SSE streaming for CLI/MCP tools. The two systems were designed to co-exist:

- **Renderer hooks** (`useProjectTasks`, `useChildTasks`, `TaskLink`, etc.) subscribe via `window.electronAPI.task.onUpdated()` which calls `ipcRenderer.on('task:updated', ...)`. These need colon-syntax.
- **EventBus subscribers** (SSE stream, `GET /cli/events`) filter on dot-syntax type names. These need dot-syntax.

When CLI server mutations only emitted `broadcastToAll('task.modified', ...)`, the renderer never received the update — causing the kanban board and task chips to stale until reload. The renderer has no listener for `task.modified`.

## Historical Exception: task.created and task.deleted

Two channels use dot-syntax in **both** transports:

- `broadcastToAll('task.created', ...)` — renderer preload listens for `task.created` (dot)
- `broadcastToAll('task.deleted', ...)` — renderer preload listens for `task.deleted` (dot)

These predate the EventBus and were never migrated. They are consistent (same name in both handler and preload), but they are anomalous relative to the general convention. New events must NOT follow this pattern — use colon-syntax for `broadcastToAll` and dot-syntax for `emitLocalEvent`.

A future cleanup could migrate these to colon-syntax in `broadcastToAll` (renaming the preload listeners to match), but that is not required now.

## Implementation Rules

### For `broadcastToAll` calls (Electron IPC → renderer):

Use `entity:specificEvent` format:

```typescript
// ✓ Correct
broadcastToAll('task:updated', { task, projectId, updates });
broadcastToAll('task:stateChanged', { task, projectId, newStateId });
broadcastToAll('task:movedToProject', { task, oldProjectId, newProjectId });
broadcastToAll('task:blockerAdded', { taskId, blockerTaskId, task });
broadcastToAll('task:blockerRemoved', { taskId, blockerTaskId, task });
broadcastToAll('task:discoveredFromAdded', { taskId, sourceTaskId });

// ✗ Wrong — dot-syntax does not reach the renderer
broadcastToAll('task.modified', { task });
broadcastToAll('task.created', { task }); // exception: pre-existing, do not add new ones like this
```

### For `emitLocalEvent` calls (EventBus → SSE/CLI/MCP):

Use `entity.verb` format matching the event types defined in `integration/event-system.md`:

```typescript
// ✓ Correct
emitLocalEvent('task.modified', { type: 'task', id: task.id }, { projectId });
emitLocalEvent('task.created', { type: 'task', id: task.id }, { projectId });
emitLocalEvent('task.deleted', { type: 'task', id: task.id }, { projectId });

// ✗ Wrong — colon-syntax is not an EventBus event type
emitLocalEvent('task:updated', ...);
```

### When a mutation needs to notify BOTH systems:

Call both independently — they are separate operations:

```typescript
// Notify EventBus (SSE/CLI/MCP consumers):
emitLocalEvent('task.modified', { type: 'task', id: task.id }, { projectId: task.projectId });

// Notify renderer (Electron IPC):
broadcastToAll('task:updated', { task, projectId: task.projectId, updates });
if (updates.stateId !== undefined) {
  broadcastToAll('task:stateChanged', {
    task,
    projectId: task.projectId,
    newStateId: updates.stateId,
  });
}
```

## Note Channels (migrated 2026-10-02)

All renderer-bound note events use colon syntax, one payload shape per channel. Previously `note.modified` was overloaded across several shapes (Yjs update, pin, move, title), so a handler for one shape would receive the others; e.g. the breadcrumb title flipped to "Untitled" on a pin toggle (GitHub issue #23).

| Channel              | Payload                                        |
| -------------------- | ---------------------------------------------- |
| `note:updated`       | `(noteId, yjsUpdate)`                          |
| `note:title-updated` | `{ noteId, title, modified, contentPreview? }` |
| `note:pinned`        | `{ noteId, pinned }`                           |
| `note:moved`         | `{ noteId, oldFolderId, newFolderId }`         |
| `note:created`       | `{ sdId, noteId, folderId }`                   |
| `note:deleted`       | `noteId`                                       |

Never put more than one payload shape on a channel. `main/__tests__/note-channel-naming.test.ts` fails if a dot-syntax `note.*` renderer broadcast or preload listener is added.

### Remaining historical exceptions

`task.*`, `project.*`, `folder.updated` and `reference.updated` still use dot-syntax over `broadcastToAll` (preload listeners match). They are not yet migrated.

## Reference Implementation

`packages/desktop/src/main/ipc/handlers/task-handlers.ts` is the canonical reference. All IPC handlers follow this pattern correctly. The CLI server (`cli-server.ts`) and any future mutation paths must match this pattern.

## Related Documents

- `integration/event-system.md` — EventBus event types (dot-syntax), SSE endpoint, ring buffer
- `integration/ipc-protocol.md` — Electron IPC protocol, `broadcastToAll` usage
