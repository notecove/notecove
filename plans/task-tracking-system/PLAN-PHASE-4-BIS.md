# Phase 4-bis: Project CRDT Persistence

**Status:** 🟥 To Do
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** [Phase 4](./PLAN-PHASE-4.md)
**Blocks:** Phase 5 (CLI) - CLI needs to sync project data from SD

---

## Problem Statement

Projects (and their states, types, boards) are currently stored **only in SQLite**. This means:

1. Other instances cannot see projects created on this device
2. Project configuration changes don't sync across devices
3. The infrastructure exists but is unused:
   - `ProjectDoc` (packages/shared/src/crdt/project-doc.ts) - CRDT document for projects
   - `ProjectStorage` (packages/shared/src/storage/project-storage.ts) - persistence layer
   - `project_sync_state` table already in schema v12

---

## Goal

Make projects the **source of truth in the SD**, with SQLite as a cache (same pattern as notes and folders).

Files stored in: `<sd>/projects/<profileId>.<instanceId>.<timestamp>.crdtlog`

---

## Implementation Tasks

### 4-bis.1: Project Sync State Repository

Create `ProjectSyncStateRepository` implementing the `ProjectSyncStateDb` interface.

**File:** `packages/desktop/src/main/database/project-sync-state-repository.ts` (new)

```typescript
import type { ProjectSyncStateDb } from '@notecove/shared';

export class ProjectSyncStateRepository implements ProjectSyncStateDb {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async getProjectSyncState(projectId: string, sdId: string): Promise<...> {
    // SELECT from project_sync_state WHERE project_id = ? AND sd_id = ?
  }

  async upsertProjectSyncState(state: ...): Promise<void> {
    // INSERT OR REPLACE into project_sync_state
  }
}
```

- [ ] Create ProjectSyncStateRepository
- [ ] Implement getProjectSyncState
- [ ] Implement upsertProjectSyncState
- [ ] Write tests

### 4-bis.2: Project CRDT Manager

Create a manager class that coordinates between CRDT and SQLite cache.

**File:** `packages/desktop/src/main/crdt/project-crdt-manager.ts` (new)

```typescript
export class ProjectCRDTManager {
  private readonly projectDocs: Map<UUID, ProjectDoc> = new Map();
  private readonly projectStorage: ProjectStorage;

  constructor(
    fs: FileSystemAdapter,
    db: ProjectSyncStateDb,
    profileId: string,
    instanceId: string
  ) {
    this.projectStorage = new ProjectStorage(fs, db, profileId, instanceId);
  }

  /**
   * Load a project from SD (or cache), hydrating SQLite cache
   */
  async loadProject(sdId: UUID, projectId: UUID): Promise<ProjectDoc> {
    // 1. Try cache first
    // 2. Fall back to full load from SD
    // 3. Update SQLite cache from CRDT state
  }

  /**
   * Create a new project - writes to SD and SQLite
   */
  async createProject(input: CreateProjectInput): Promise<Project> {
    // 1. Create ProjectDoc via ProjectDoc.create()
    // 2. Save initial state to SD via projectStorage.saveUpdate()
    // 3. Cache in SQLite
    // 4. Keep in memory map
  }

  /**
   * Update project - mutates CRDT and persists
   */
  async updateProject(projectId: UUID, updates: ...): Promise<void> {
    // 1. Get ProjectDoc from memory or load
    // 2. Apply CRDT mutation
    // 3. Save update to SD
    // 4. Update SQLite cache
  }

  /**
   * Apply remote update (from file watcher)
   */
  async applyRemoteUpdate(sdId: UUID, projectId: UUID): Promise<void> {
    // 1. Reload from SD
    // 2. Update SQLite cache
  }

  /**
   * Scan SD for projects (initial load or discovery)
   */
  async scanForProjects(sdId: UUID, sdPath: string): Promise<Project[]> {
    // List all project directories in <sd>/projects/
    // Load each one
  }
}
```

- [ ] Create ProjectCRDTManager class
- [ ] Implement loadProject
- [ ] Implement createProject
- [ ] Implement updateProject (project metadata)
- [ ] Implement state CRUD (addState, updateState, removeState)
- [ ] Implement type CRUD (addType, updateType, removeType)
- [ ] Implement board CRUD (addBoard, updateBoard, removeBoard)
- [ ] Implement applyRemoteUpdate
- [ ] Implement scanForProjects
- [ ] Write tests

### 4-bis.3: File Watching for Projects

Add project directory watching to detect changes from other instances.

**File:** `packages/desktop/src/main/sd-watcher-manager.ts` (modify)

```typescript
// Add to SDWatcherManager:
private watchProjects(sdId: UUID, sdPath: string): void {
  const projectsPath = path.join(sdPath, 'projects');
  // Watch for .crdtlog files
  // On change: notify ProjectCRDTManager to reload
}
```

- [ ] Add projects directory watching
- [ ] Parse project ID from filename pattern
- [ ] Emit events for project CRDT changes
- [ ] Wire up to ProjectCRDTManager.applyRemoteUpdate

### 4-bis.4: Wire Up Project Handlers

Update project handlers to use CRDT instead of direct SQLite.

**File:** `packages/desktop/src/main/ipc/handlers/project-handlers.ts` (modify)

Current (wrong):

```typescript
handle('project.create', (_, input) => db.projectRepository.createProject(input));
```

New (correct):

```typescript
handle('project.create', (_, input) => projectCRDTManager.createProject(input));
```

- [ ] Update project.create handler
- [ ] Update project.update handler
- [ ] Update project.delete handler
- [ ] Update state handlers (add, update, remove)
- [ ] Update type handlers (add, update, remove)
- [ ] Update board handlers (add, update, remove)
- [ ] Ensure reads still use SQLite cache (fast path)

### 4-bis.5: Initial Load Integration

Ensure projects are loaded from SD on startup.

**File:** `packages/desktop/src/main/database/database.ts` or startup code

- [ ] On SD registration, scan for projects in `<sd>/projects/`
- [ ] Load each project via ProjectCRDTManager
- [ ] Populate SQLite cache

### 4-bis.6: Migration for Existing Projects

Handle projects that exist only in SQLite (created before this fix).

- [ ] On startup, check for SQLite-only projects (no CRDT file)
- [ ] Create ProjectDoc from SQLite data
- [ ] Write initial CRDT state to SD
- [ ] This makes them sync-capable going forward

---

## File Summary

### New Files

1. `packages/desktop/src/main/database/project-sync-state-repository.ts`
2. `packages/desktop/src/main/crdt/project-crdt-manager.ts`
3. Test files for above

### Files to Modify

1. `packages/desktop/src/main/sd-watcher-manager.ts` - add project watching
2. `packages/desktop/src/main/ipc/handlers/project-handlers.ts` - use CRDT
3. `packages/desktop/src/main/database/database.ts` - inject new repository
4. Startup/init code - scan for projects on SD load

---

## Verification Plan

1. **Unit Tests:**
   - ProjectSyncStateRepository CRUD
   - ProjectCRDTManager operations
   - Migration logic

2. **Integration Tests:**
   - Create project -> file appears in `<sd>/projects/`
   - Update project -> file updated
   - Simulate remote change -> SQLite cache updated

3. **Manual Testing:**
   - Create project on device A
   - See it appear on device B (after sync)
   - Edit states on device B
   - See changes on device A

---

## Dependencies

This phase uses existing infrastructure:

- `ProjectDoc` - packages/shared/src/crdt/project-doc.ts
- `ProjectStorage` - packages/shared/src/storage/project-storage.ts
- `LogWriter/LogReader` - shared log format
- `project_sync_state` table - schema v12

No new shared package code needed - just desktop integration.
