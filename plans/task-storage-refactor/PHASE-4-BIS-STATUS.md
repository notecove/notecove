# Phase 4-bis Status Assessment

## Executive Summary

Phase 4-bis is **90% complete**. Almost all infrastructure is in place:

- ✅ ProjectsDoc CRDT implementation
- ✅ CRDT log persistence to `{SD}/projects/`
- ✅ Activity logging (`project|0|{seq}`)
- ✅ Database sync state tracking
- ✅ All IPC handlers converted to use CRDT
- ✅ Activity-based file watching and reload callbacks
- ✅ Migration from SQLite-only projects

## What's Working

### 1. CRDT Infrastructure (100% Complete)

- **ProjectsDoc** (`packages/shared/src/crdt/projects-doc.ts`): Singleton managing all projects per SD
- **ProjectDoc** (`packages/shared/src/crdt/project-doc.ts`): Individual project CRDT (mostly unused in favor of singleton)
- Full CRUD: createProject, updateProject, deleteProject, restoreProject
- State/type/board configuration management

### 2. Storage Layer (100% Complete)

- **ProjectsStorage** (`packages/shared/src/storage/projects-storage.ts`): Handles log persistence
- **AppendLogManager** integration with `writeProjectsUpdate()` and `loadProjects()`
- Proper sharding NOT used (projects is singleton: `{SD}/projects/*.crdtlog`)
- Log rotation at 10 MB limit
- Snapshot support for fast loading

### 3. Activity Logging (100% Complete)

- Format: `project|0|{sequenceno}` (itemId is '0' for singleton)
- Logged in `{SD}/activity/{profileId}.{instanceId}.log`
- Activity recorded on every projects CRDT update

### 4. Database Integration (100% Complete)

- **Tables**: projects, project_states, project_types, kanban_boards, projects_sync_state
- **Repositories**: ProjectRepository, ProjectsSyncStateRepository, BoardRepository
- **Sync methods**: syncStatesFromCrdt, syncTypesFromCrdt, syncBoardsFromCrdt
- SQLite acts as cache, CRDT is source of truth

### 5. IPC Handlers (100% Complete)

All project handlers in `packages/desktop/src/main/ipc/handlers/project-handlers.ts` use CRDT:

- CRUD operations call `projectsDoc.createProject()`, etc.
- State/type/board config calls CRDT mutations
- Auto-sync to SQLite cache via update listener

### 6. File Watching (100% Complete)

Activity-based sync in `packages/desktop/src/main/sd-watcher-callbacks.ts`:

- Detects `'project'` activity entries
- Triggers `crdtManager.loadProjectsDoc()` to reload
- Calls `syncProjectsToCache()` to update SQLite
- Broadcasts `'project:updated'` event

### 7. Migration (100% Complete)

On first load in `crdt-manager.ts`:

- Checks if ProjectsDoc is empty
- Migrates existing SQLite projects to CRDT
- Preserves all IDs, timestamps, configurations
- One-time operation per SD

## What's NOT Working (Replication Issues)

### Issue 1: No Startup Projects Load (CRITICAL)

**Problem:** Projects are lazy-loaded only when first IPC handler is called. If an instance starts but never accesses projects UI, it won't know about projects created on another instance.

**Impact:** New projects created on Device A won't appear on Device B until Device B explicitly accesses projects UI.

**Location:** `packages/desktop/src/main/index.ts` - no `crdtManager.loadProjectsDoc()` call on startup

### Issue 2: Activity-Only Watching (MEDIUM)

**Problem:** Projects rely solely on activity log for sync triggers. If activity file sync is delayed or fails, changes won't propagate.

**Impact:** Cloud sync services (iCloud, Dropbox) that sync files incrementally might delay activity log updates, causing stale project data.

**Note:** This is consistent with notes/tasks behavior, but compounds with Issue 1.

### Issue 3: Potential Race Condition in Sync (LOW)

**Problem:** Some handler paths in `project-handlers.ts` might not explicitly await `syncProjectsToCache()` before returning.

**Impact:** IPC call might return before SQLite cache is updated, causing UI to show stale data temporarily.

**Location:** Lines that call `syncProjectsToCache()` but don't always await it.

## Remaining Tasks for Full Replication

### Critical (Blocking Replication)

1. **Load projects on startup** - Add `crdtManager.loadProjectsDoc()` for each registered SD on app startup
2. **Eagerly load on SD registration** - When new SD is added, immediately load its projects

### Optional Improvements

3. **Add explicit projects directory watching** - Watch `{SD}/projects/*.crdtlog` files directly (in addition to activity log)
4. **Ensure all sync paths await** - Audit all `syncProjectsToCache()` calls to ensure they're awaited
5. **Add integration tests** - Test cross-instance project sync scenarios

## Files That Need Changes

### 1. `packages/desktop/src/main/index.ts`

**Add:** Load projects for all registered SDs on startup

```typescript
// After loading folder tree
for (const sdId of registeredSdIds) {
  await crdtManager.loadProjectsDoc(sdId);
}
```

### 2. `packages/desktop/src/main/crdt/crdt-manager.ts` (optional)

**Add:** Explicit projects directory watching in addition to activity log

### 3. `packages/desktop/src/main/ipc/handlers/project-handlers.ts` (audit)

**Fix:** Ensure all async operations are awaited before returning

## Conclusion

Phase 4-bis implementation is **nearly complete**. The core issue is that projects aren't loaded on startup, making cross-instance discovery impossible until projects UI is accessed. The fix is straightforward - load projects eagerly on startup like we do for folder trees.

Once these remaining issues are addressed, project replication will work exactly like note/task replication.
