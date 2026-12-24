---
status: active
date: 2026-03-29
tags: [storage, crdt, sync, activity-log, creation, mutation, invariant]
---

# Object Creation & Mutation Lifecycle

## Summary

Every mutation to shared state — creation, update, soft-delete, restore, and permanent delete — must follow a strict write sequence to ensure cross-instance sync. This ADR documents the required sequence, per-entity-type details, and violations found during a March 2026 audit.

## The Invariant

**All mutations to CRDT-backed entities MUST follow this sequence:**

```
1. CRDT write (source of truth)
       ↓
2. Activity log entry (enables fast cross-instance discovery)
       ↓
3. SQL cache update (read-only projection for UI)
```

**Permanent deletes** have a variant sequence:

```
1. Capture vector clock from CRDT
       ↓
2. Record in deletion log (with vector clock)
       ↓
3. Delete filesystem directory
       ↓
4. Delete from SQL cache
```

## Why This Order Matters

- **CRDT first**: CRDT is authoritative (see `ADR/storage/Storage_Implementation_Tenets.md`, tenet #4). If the app crashes between steps, the CRDT has the data and the SQL cache can be rebuilt.
- **Activity log second**: Other instances discover changes via the activity log fast path. Without it, they must rely on file watching (unreliable over cloud sync) or the 30-minute full repoll. This is the difference between sub-second sync and multi-minute sync.
- **SQL last**: The database is a write-through cache. It must never contain data that isn't in the CRDT.

## Per-Entity-Type Details

### Notes (per-item, sharded)

**Storage**: `{SD}/notes/{first}/{second}/{noteId}/logs/`

| Operation        | CRDT                                                                                    | Activity Log                          | SQL                   | Notes                                                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------- | ------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Create           | `initializeNote()` via NoteDoc                                                          | **REQUIRED** — record after CRDT init | `upsertNote()`        | Desktop was missing activity log on create                                                                               |
| Update content   | `applyUpdate()` via CRDTManager                                                         | Automatic via `handleUpdate`          | `upsertNote()`        |                                                                                                                          |
| Update metadata  | `updateMetadata()` via NoteDoc                                                          | Automatic via `handleUpdate`          | `upsertNote()`        |                                                                                                                          |
| Soft delete      | `markDeleted()` via NoteDoc                                                             | Automatic via `handleUpdate`          | `upsertNote()`        |                                                                                                                          |
| Restore          | `markRestored()` via NoteDoc                                                            | Automatic via `handleUpdate`          | `upsertNote()`        |                                                                                                                          |
| Permanent delete | Capture vector clock, unload                                                            | Deletion log entry                    | Delete directory + DB |                                                                                                                          |
| Duplicate        | `initializeNote()` + apply source state as one update (fresh log; never copy log files) | **REQUIRED** — record after init      | `upsertNote()`        | Desktop was missing activity log; copying the source's CRDT directory duplicated its log names and sequences (issue #12) |

### Tasks (per-item, sharded)

**Storage**: `{SD}/tasks/{first}/{second}/{taskId}/logs/`

Same pattern as notes. Task metadata (projectId, stateId, priority, etc.) is stored in the task's own CRDT, not in the project singleton. The project singleton stores only project-level configuration (states, types, boards).

### Folders (singleton)

**Storage**: `{SD}/folders/logs/`

All folder mutations (create, rename, move, reorder, delete) modify the single FolderTree CRDT doc. The `FolderTreeManager.handleFolderUpdate()` callback handles activity log and SQL sync automatically.

### Projects (singleton)

**Storage**: `{SD}/projects/logs/`

All project mutations modify the single ProjectsDoc CRDT. The `ProjectsManager.handleProjectsUpdate()` callback handles activity log and SQL sync automatically. This includes state/type/board sub-entity operations.

### Smart Folders (singleton)

**Storage**: `{SD}/virtual-folders/logs/`

All smart folder mutations modify the single SmartFolderDoc CRDT. The `SmartFolderManager.handleSmartFolderUpdate()` callback handles activity log and SQL sync automatically.

## Documented Exceptions

The following paths intentionally deviate from the CRDT → activity log → SQL invariant. Each is fully documented in its own ADR.

| Path                        | Deviation                                                                                                                                                              | ADR                                                              |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Peer-received updates (MPC) | Updates from peer devices are stored in `peer_pending_updates` DB, not written to SD `.crdtlog` files. Applied to Y.Doc immediately; SD file arrives via iCloud later. | [`storage/peer-received-updates.md`](./peer-received-updates.md) |

## Anti-Patterns

### SQL-Only Writes

Writing to SQL without CRDT means:

- The change exists only on the local instance
- It will never sync to other instances
- If the SQL cache is rebuilt from CRDT, the change is lost

### CRDT Without Activity Log

Writing CRDT without an activity log entry means:

- The change will eventually sync, but slowly
- Other instances must discover it via file watching or 30-minute repoll
- User perception: "new things take forever to show up"

### Direct SQL Bypass

Some operations write directly to SQL tables, bypassing the entire CRDT layer:

- `handleSetTimestamps()` — updates created/modified directly in SQL
- CLI project operations — all CRUD via SQL repositories only

## Audit Results (March 2026)

| #   | Platform | Issue                                       | Severity | Status   |
| --- | -------- | ------------------------------------------- | -------- | -------- |
| 1   | Desktop  | Note CREATE: no activity log                | HIGH     | Fixing   |
| 2   | Desktop  | Task CREATE: no activity log for task CRDT  | HIGH     | Fixing   |
| 3   | Desktop  | Note duplicate: no activity log             | HIGH     | Fixing   |
| 4   | CLI      | Projects: ALL ops SQL-only, no CRDT         | CRITICAL | Fixing   |
| 5   | CLI      | Task soft delete: SQL-only                  | CRITICAL | Fixing   |
| 6   | CLI      | Note soft delete: SQL-only                  | CRITICAL | Fixing   |
| 7   | CLI      | Task field updates (except title): SQL-only | CRITICAL | Fixing   |
| 8   | Desktop  | Comments: SQL-only (iOS uses CRDT)          | MEDIUM   | Deferred |
| 9   | Desktop  | handleSetTimestamps: direct SQL, no CRDT    | LOW      | Deferred |
