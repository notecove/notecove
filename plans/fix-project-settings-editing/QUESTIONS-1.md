# Questions - Phase 1

## Root Cause Analysis

I've identified **two distinct bugs**, both stemming from a CRDT-to-SQLite sync race condition:

### Bug 1: State/Type edits don't visually update

**Root cause**: Race condition in IPC handlers. When a state/type is added, updated, removed, or reordered:

1. Handler calls `projectsDoc.addState()` (synchronous CRDT update)
2. CRDT fires an `update` event, which triggers `handleProjectsUpdate()` **asynchronously** (fire-and-forget)
3. Handler reads from SQLite **immediately** (before async sync completes) and broadcasts event
4. Renderer receives broadcast, calls `getStates()` which reads from SQLite — still stale

The fix is already demonstrated by `handleUpdateBoard` (line 769 in project-handlers.ts): add `await crdtManager.syncProjectsToCache(project.sdId)` before reading from SQLite.

**Affected handlers** (all in `project-handlers.ts`):

- `handleAddState` (line 436 — no sync before read)
- `handleUpdateState` (line 474 — no sync before read)
- `handleRemoveState` (line 509 — no sync before broadcast)
- `handleReorderStates` (line 539 — no sync before broadcast)
- `handleAddType` (line 582 — no sync before read)
- `handleUpdateType` (line 620 — no sync before read)
- `handleRemoveType` (line 655 — no sync before broadcast)
- `handleReorderTypes` (line 687 — no sync before broadcast)

### Bug 2: Board config edits create new boards

**Root cause**: In `ProjectKanbanView.tsx` line 256, when saving an existing board:

```typescript
const { id, columns, ...updates } = board;
await updateBoard(board.id, updates);
```

This destructures away **both** `id` and `columns`, so `updateBoard` only receives `{ name, boardType }` — **columns are never sent**. The board appears to "reset" or behave as if a new board was created because its columns are unchanged/lost.

Additionally, `handleAddBoard` (line 736) also lacks the `syncProjectsToCache` call, so newly added boards may not show up immediately either.

## Questions for You

1. **Scope confirmation**: The fix involves adding `await crdtManager.syncProjectsToCache()` to all the affected handlers listed above, and fixing the destructure in `handleSaveBoard` to include `columns`. Is there anything else you're seeing beyond these two issues?

Those are what I noticed. It is possible there's more

2. **Board columns stripping**: The comment in the code says "exclude id and columns which are handled separately" — but I don't see where columns _are_ handled separately. Do you know if there was an intent to handle column updates through a different mechanism, or is this just a bug?

very Probably a bug

## Relevant Design Documents

- `ADR/storage/` — CRDT sync architecture (relevant for understanding the sync pattern)
- `ADR/integration/ipc-protocol.md` — IPC handler patterns

## Verification Strategy

1. **Unit tests**: Test that handlers call `syncProjectsToCache` before reading/broadcasting
2. **Unit tests**: Test that board update includes columns in the payload
3. **E2E tests**: Test that adding/editing/reordering states, types, and boards reflects in the UI immediately

Since these are primarily backend race condition bugs and a data-flow bug, the most effective verification is:

- Unit tests for the IPC handlers (mock the CRDT manager and verify sync is called)
- A targeted E2E test for the board settings dialog save flow
