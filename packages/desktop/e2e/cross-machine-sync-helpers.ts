/**
 * Shared utilities for cross-machine sync E2E tests
 *
 * Common helpers and setup functions used across multiple test files.
 */

import * as http from 'http';
import { getSocketPath } from '@notecove/shared/constants/paths';
import type { FilterConfig, SortConfig } from '@notecove/shared';
import type { ReferenceTypeValue } from '../src/renderer/src/types/electron';
import { ElectronApplication, Page } from 'playwright';
import { FileSyncSimulator } from './utils/sync-simulator';

// ==================== CLI HTTP Helpers ====================

/**
 * Compute the Unix socket path for a test instance launched through the `launchInstance` fixture.
 * Delegates to getSocketPath() in shared/constants/paths so this always agrees with what the app
 * itself binds to (including its fallback for instanceIds too long to fit in a Unix socket path).
 *
 * The fixture suffixes INSTANCE_ID with `-w<TEST_PARALLEL_INDEX>` on workers > 0 (so parallel
 * workers don't share a socket), so the same suffix is applied here.
 */
export function getTestSocketPath(name: string): string {
  const parallelIndex = Number(process.env['TEST_PARALLEL_INDEX'] ?? '0');
  const instanceId = parallelIndex > 0 ? `${name}-w${parallelIndex}` : name;
  return getSocketPath(instanceId);
}

/**
 * Make an HTTP request to the CLI server over a Unix socket.
 * Uses the test-mode shared secret ('Bearer test-secret').
 */
export function cliRequest(
  socketPath: string,
  method: string,
  path: string,
  body?: object
): Promise<{ statusCode: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const bodyStr = body ? JSON.stringify(body) : undefined;
    const options: http.RequestOptions = {
      socketPath,
      path,
      method,
      headers: {
        Authorization: 'Bearer test-secret',
        ...(bodyStr
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(bodyStr),
            }
          : {}),
      },
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk: Buffer) => (data += chunk.toString()));
      res.on('end', () => {
        try {
          resolve({ statusCode: res.statusCode ?? 0, body: data ? JSON.parse(data) : null });
        } catch {
          resolve({ statusCode: res.statusCode ?? 0, body: data });
        }
      });
    });

    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

/**
 * Wait for file sync to complete.
 *
 * This is a simpler barrier that only ensures all files are synced between SD directories.
 * It doesn't wait for ActivitySync to process - that's handled by Playwright's retrying assertions.
 *
 * Use this when you want deterministic file sync without blocking on ActivitySync.
 */
export async function waitForFileSyncBarrier(
  simulator: FileSyncSimulator,
  options: { timeoutMs?: number; verbose?: boolean } = {}
): Promise<void> {
  const { timeoutMs = 30000, verbose = true } = options;

  const log = (msg: string) => {
    if (verbose) {
      console.log(`[FileSyncBarrier] ${msg}`);
    }
  };

  log('Flushing pending file syncs...');
  await simulator.barrier(timeoutMs);
  log('File syncs complete');
}

/**
 * Helper to get the first window with a longer timeout.
 * The default firstWindow() timeout is 30 seconds, which can be flaky on slower machines.
 */
export async function getFirstWindow(app: ElectronApplication, timeoutMs = 90000): Promise<Page> {
  return app.waitForEvent('window', { timeout: timeoutMs });
}

/**
 * Get the first SD ID from the current window
 */
export async function getFirstSdId(page: Page): Promise<string> {
  return page.evaluate<string>(async () => {
    const sds = (await window.electronAPI.sd.list()) as Array<{ id: string }>;
    if (!sds[0]) throw new Error('No SD found');
    return sds[0].id;
  });
}

/**
 * Create a note in the specified SD and folder
 * Returns the note ID (not title - set content separately)
 */
export async function createNote(
  page: Page,
  sdId: string,
  folderId: string | null = null,
  initialContent = ''
): Promise<{ id: string }> {
  const id = await page.evaluate(
    async ({ sdId, folderId, initialContent }) => {
      return window.electronAPI.note.create(sdId, folderId, initialContent);
    },
    { sdId, folderId, initialContent }
  );
  return { id };
}

/**
 * List all notes (including deleted ones) for the specified SD
 */
export async function listNotes(
  page: Page,
  sdId: string
): Promise<{ id: string; title: string; deleted: boolean }[]> {
  return page.evaluate(async (sdId) => {
    return window.electronAPI.note.list(sdId);
  }, sdId);
}

/**
 * Delete a note
 */
export async function deleteNote(page: Page, noteId: string): Promise<void> {
  return page.evaluate(async (noteId) => {
    return window.electronAPI.note.delete(noteId);
  }, noteId);
}

/**
 * Create a folder in the specified SD
 * IPC signature: (sdId, parentId, name) -> returns folderId string
 */
export async function createFolder(
  page: Page,
  sdId: string,
  name: string,
  parentId: string | null = null
): Promise<{ id: string; name: string; parentId: string | null }> {
  const id = await page.evaluate(
    async ({ sdId, name, parentId }) => {
      return window.electronAPI.folder.create(sdId, parentId, name);
    },
    { sdId, name, parentId }
  );
  return { id, name, parentId };
}

/**
 * List folders in the specified SD
 */
export async function listFolders(
  page: Page,
  sdId: string
): Promise<{ id: string; name: string; parentId: string | null }[]> {
  return page.evaluate(async (sdId) => {
    return window.electronAPI.folder.list(sdId);
  }, sdId);
}

/**
 * Create a project in the specified SD
 */
export async function createProject(
  page: Page,
  sdId: string,
  name: string,
  slugPrefix: string,
  defaultFolderId?: string
): Promise<{ id: string; name: string; slugPrefix: string }> {
  return page.evaluate(
    async ({ sdId, name, slugPrefix, defaultFolderId }) => {
      return window.electronAPI.project.create({
        sdId,
        name,
        slugPrefix,
        ...(defaultFolderId !== undefined ? { defaultFolderId } : {}),
      });
    },
    { sdId, name, slugPrefix, defaultFolderId }
  );
}

/**
 * Create a task in the specified project
 */
export async function createTask(
  page: Page,
  projectId: string,
  title: string
): Promise<{ id: string; title: string; projectId: string }> {
  return page.evaluate(
    async ({ projectId, title }) => {
      return window.electronAPI.task.create({ projectId, title });
    },
    { projectId, title }
  );
}

/**
 * List tasks for a project
 */
export async function listTasks(
  page: Page,
  projectId: string
): Promise<{ id: string; title: string; deleted: boolean }[]> {
  return page.evaluate(async (projectId) => {
    return window.electronAPI.task.listByProject(projectId);
  }, projectId);
}

/**
 * Get a task by ID
 */
export async function getTask(
  page: Page,
  taskId: string
): Promise<{
  id: string;
  title: string;
  parentTaskId: string | null;
  stateId: string;
  priority: number;
  typeId: string | null;
  folderId: string | null;
  pinned: boolean;
  deleted: boolean;
  listPosition: string | null;
  assigneeId: string | null;
} | null> {
  return page.evaluate(async (taskId) => {
    return window.electronAPI.task.get(taskId);
  }, taskId);
}

/**
 * Add a blocker relationship
 */
export async function addBlocker(page: Page, taskId: string, blockerTaskId: string): Promise<void> {
  return page.evaluate(
    async ({ taskId, blockerTaskId }) => {
      return window.electronAPI.task.addBlocker(taskId, blockerTaskId);
    },
    { taskId, blockerTaskId }
  );
}

/**
 * Get blocker tasks for a task
 */
export async function getBlockers(
  page: Page,
  taskId: string
): Promise<{ id: string; title: string }[]> {
  return page.evaluate(async (taskId) => {
    return window.electronAPI.task.getBlockers(taskId);
  }, taskId);
}

/**
 * Add a discovered-from relationship
 */
export async function addDiscoveredFrom(
  page: Page,
  taskId: string,
  sourceTaskId: string
): Promise<void> {
  return page.evaluate(
    async ({ taskId, sourceTaskId }) => {
      return window.electronAPI.task.addDiscoveredFrom(taskId, sourceTaskId);
    },
    { taskId, sourceTaskId }
  );
}

/**
 * Get discovered-from tasks for a task
 */
export async function getDiscoveredFrom(
  page: Page,
  taskId: string
): Promise<{ id: string; title: string }[]> {
  return page.evaluate(async (taskId) => {
    return window.electronAPI.task.getDiscoveredFrom(taskId);
  }, taskId);
}

/**
 * Update a task (for setting parent, etc.)
 */
export async function updateTask(
  page: Page,
  taskId: string,
  updates: {
    parentTaskId?: string | null;
    title?: string;
    folderId?: string | null;
    typeId?: string | null;
    stateId?: string;
    priority?: 1 | 2 | 3 | 4 | 5;
    assigneeId?: string | null;
  }
): Promise<{ id: string; title: string; parentTaskId: string | null }> {
  return page.evaluate(
    async ({ taskId, updates }) => {
      return window.electronAPI.task.update(taskId, updates);
    },
    { taskId, updates }
  );
}

/**
 * Get parent task
 */
export async function getParentTask(
  page: Page,
  taskId: string
): Promise<{ id: string; title: string } | null> {
  return page.evaluate(async (taskId) => {
    return window.electronAPI.task.getParent(taskId);
  }, taskId);
}

// ==================== Folder Helpers ====================

/**
 * Rename a folder
 */
export async function renameFolder(
  page: Page,
  sdId: string,
  folderId: string,
  newName: string
): Promise<void> {
  return page.evaluate(
    async ({ sdId, folderId, newName }) => {
      return window.electronAPI.folder.rename(sdId, folderId, newName);
    },
    { sdId, folderId, newName }
  );
}

/**
 * Move/reparent a folder
 */
export async function moveFolder(
  page: Page,
  sdId: string,
  folderId: string,
  newParentId: string | null
): Promise<void> {
  return page.evaluate(
    async ({ sdId, folderId, newParentId }) => {
      return window.electronAPI.folder.move(sdId, folderId, newParentId);
    },
    { sdId, folderId, newParentId }
  );
}

/**
 * Delete a folder
 */
export async function deleteFolder(
  page: Page,
  sdId: string,
  folderId: string,
  mode: 'simple' | 'cascade' | 'reparent' = 'simple'
): Promise<void> {
  return page.evaluate(
    async ({ sdId, folderId, mode }) => {
      return window.electronAPI.folder.delete(sdId, folderId, mode);
    },
    { sdId, folderId, mode }
  );
}

/**
 * Reorder a folder to a new index
 */
export async function reorderFolder(
  page: Page,
  sdId: string,
  folderId: string,
  newIndex: number
): Promise<void> {
  return page.evaluate(
    async ({ sdId, folderId, newIndex }) => {
      return window.electronAPI.folder.reorder(sdId, folderId, newIndex);
    },
    { sdId, folderId, newIndex }
  );
}

// ==================== Note Helpers ====================

/**
 * Move a note to a folder
 */
export async function moveNote(page: Page, noteId: string, newFolderId: string): Promise<void> {
  return page.evaluate(
    async ({ noteId, newFolderId }) => {
      return window.electronAPI.note.move(noteId, newFolderId);
    },
    { noteId, newFolderId }
  );
}

/**
 * Restore a note from Recently Deleted
 */
export async function restoreNote(page: Page, noteId: string): Promise<void> {
  return page.evaluate(async (noteId) => {
    return window.electronAPI.note.restore(noteId);
  }, noteId);
}

/**
 * Permanently delete a note
 */
export async function permanentDeleteNote(page: Page, noteId: string): Promise<void> {
  return page.evaluate(async (noteId) => {
    return window.electronAPI.note.permanentDelete(noteId);
  }, noteId);
}

/**
 * Toggle pin on a note
 */
export async function togglePinNote(page: Page, noteId: string): Promise<void> {
  return page.evaluate(async (noteId) => {
    return window.electronAPI.note.togglePin(noteId);
  }, noteId);
}

/**
 * Get a note by ID (returns null if not found)
 */
export async function getNoteById(
  page: Page,
  noteId: string
): Promise<{ id: string; title: string; folderId: string | null; deleted: boolean } | null> {
  return page.evaluate(async (noteId) => {
    try {
      const meta = await window.electronAPI.note.getMetadata(noteId);
      if (!meta) return null;
      return {
        id: meta.noteId,
        title: meta.title,
        folderId: meta.folderId ?? null,
        deleted: meta.deleted,
      };
    } catch {
      return null;
    }
  }, noteId);
}

// ==================== Smart Folder Helpers ====================

/**
 * Create a smart folder
 */
export async function createSmartFolder(
  page: Page,
  sdId: string,
  name: string,
  icon: string,
  filter: Record<string, unknown>,
  sort: Record<string, unknown>
): Promise<{ id: string; name: string }> {
  return page.evaluate(
    async ({ sdId, name, icon, filter, sort }) => {
      return window.electronAPI.smartFolder.create(
        sdId,
        name,
        icon,
        filter as unknown as FilterConfig,
        sort as unknown as SortConfig
      );
    },
    { sdId, name, icon, filter, sort }
  );
}

/**
 * List smart folders for an SD
 */
export async function listSmartFolders(
  page: Page,
  sdId: string
): Promise<Array<{ id: string; name: string; icon: string; deleted: boolean }>> {
  return page.evaluate(async (sdId) => {
    return window.electronAPI.smartFolder.list(sdId);
  }, sdId);
}

/**
 * Get a smart folder by ID
 */
export async function getSmartFolder(
  page: Page,
  id: string
): Promise<{
  id: string;
  name: string;
  icon: string;
  filterJson: string;
  sortJson: string;
} | null> {
  return page.evaluate(async (id) => {
    return window.electronAPI.smartFolder.get(id);
  }, id);
}

/**
 * Update a smart folder
 */
export async function updateSmartFolder(
  page: Page,
  id: string,
  sdId: string,
  updates: {
    name?: string;
    icon?: string;
    filter?: Record<string, unknown>;
    sort?: Record<string, unknown>;
  }
): Promise<void> {
  return page.evaluate(
    async ({ id, sdId, updates }) => {
      const { filter, sort, ...rest } = updates;
      return window.electronAPI.smartFolder.update(id, sdId, {
        ...rest,
        ...(filter && { filter: filter as unknown as FilterConfig }),
        ...(sort && { sort: sort as unknown as SortConfig }),
      });
    },
    { id, sdId, updates }
  );
}

/**
 * Delete a smart folder
 */
export async function deleteSmartFolder(page: Page, id: string, sdId: string): Promise<void> {
  return page.evaluate(
    async ({ id, sdId }) => {
      return window.electronAPI.smartFolder.delete(id, sdId);
    },
    { id, sdId }
  );
}

// ==================== Project Helpers ====================

/**
 * Get a project by ID
 */
export async function getProject(
  page: Page,
  projectId: string
): Promise<{
  id: string;
  name: string;
  description: string | null;
  defaultFolderId: string | null;
  deleted: boolean;
  purged: boolean;
} | null> {
  return page.evaluate(async (projectId) => {
    return window.electronAPI.project.get(projectId) as Promise<{
      id: string;
      name: string;
      description: string | null;
      defaultFolderId: string | null;
      deleted: boolean;
      purged: boolean;
    } | null>;
  }, projectId);
}

/**
 * Update a project
 */
export async function updateProject(
  page: Page,
  projectId: string,
  updates: { name?: string; description?: string | null; defaultFolderId?: string | null }
): Promise<{ id: string; name: string }> {
  return page.evaluate(
    async ({ projectId, updates }) => {
      return window.electronAPI.project.update(projectId, updates);
    },
    { projectId, updates }
  );
}

/**
 * Delete a project (soft delete)
 */
export async function deleteProject(page: Page, projectId: string): Promise<void> {
  return page.evaluate(async (projectId) => {
    return window.electronAPI.project.delete(projectId);
  }, projectId);
}

/**
 * Restore a deleted project
 */
export async function restoreProject(
  page: Page,
  projectId: string
): Promise<{ id: string; name: string }> {
  return page.evaluate(async (projectId) => {
    return window.electronAPI.project.restore(projectId);
  }, projectId);
}

/**
 * Purge a project (permanent delete including all tasks)
 */
export async function purgeProject(page: Page, projectId: string): Promise<number> {
  return page.evaluate(async (projectId) => {
    return window.electronAPI.project.purge(projectId);
  }, projectId);
}

/**
 * Add a state to a project
 */
export async function addProjectState(
  page: Page,
  projectId: string,
  state: { id: string; name: string; color: string; isTerminal: boolean }
): Promise<{ id: string; name: string; color: string; isTerminal: boolean; order: number }> {
  return page.evaluate(
    async ({ projectId, state }) => {
      return window.electronAPI.project.addState(projectId, state);
    },
    { projectId, state }
  );
}

/**
 * Update a project state
 */
export async function updateProjectState(
  page: Page,
  projectId: string,
  stateId: string,
  updates: { name?: string; color?: string; isTerminal?: boolean }
): Promise<{ id: string; name: string; color: string; isTerminal: boolean; order: number }> {
  return page.evaluate(
    async ({ projectId, stateId, updates }) => {
      return window.electronAPI.project.updateState(projectId, stateId, updates);
    },
    { projectId, stateId, updates }
  );
}

/**
 * Remove a state from a project
 */
export async function removeProjectState(
  page: Page,
  projectId: string,
  stateId: string
): Promise<void> {
  return page.evaluate(
    async ({ projectId, stateId }) => {
      return window.electronAPI.project.removeState(projectId, stateId);
    },
    { projectId, stateId }
  );
}

/**
 * Reorder project states
 */
export async function reorderProjectStates(
  page: Page,
  projectId: string,
  stateIds: string[]
): Promise<void> {
  return page.evaluate(
    async ({ projectId, stateIds }) => {
      return window.electronAPI.project.reorderStates(projectId, stateIds);
    },
    { projectId, stateIds }
  );
}

/**
 * Add a type to a project
 */
export async function addProjectType(
  page: Page,
  projectId: string,
  type: { id: string; name: string; icon?: string }
): Promise<{ id: string; name: string; icon?: string; order: number }> {
  return page.evaluate(
    async ({ projectId, type }) => {
      return window.electronAPI.project.addType(projectId, type);
    },
    { projectId, type }
  );
}

/**
 * Update a project type
 */
export async function updateProjectType(
  page: Page,
  projectId: string,
  typeId: string,
  updates: { name?: string; icon?: string }
): Promise<{ id: string; name: string; icon?: string; order: number }> {
  return page.evaluate(
    async ({ projectId, typeId, updates }) => {
      return window.electronAPI.project.updateType(projectId, typeId, updates);
    },
    { projectId, typeId, updates }
  );
}

/**
 * Remove a type from a project
 */
export async function removeProjectType(
  page: Page,
  projectId: string,
  typeId: string
): Promise<void> {
  return page.evaluate(
    async ({ projectId, typeId }) => {
      return window.electronAPI.project.removeType(projectId, typeId);
    },
    { projectId, typeId }
  );
}

/**
 * Reorder project types
 */
export async function reorderProjectTypes(
  page: Page,
  projectId: string,
  typeIds: string[]
): Promise<void> {
  return page.evaluate(
    async ({ projectId, typeIds }) => {
      return window.electronAPI.project.reorderTypes(projectId, typeIds);
    },
    { projectId, typeIds }
  );
}

/**
 * List projects for an SD
 */
export async function listProjects(
  page: Page,
  sdId: string
): Promise<Array<{ id: string; name: string; deleted: boolean }>> {
  return page.evaluate(async (sdId) => {
    return window.electronAPI.project.listBySd(sdId);
  }, sdId);
}

/**
 * Get project states
 */
export async function getProjectStates(
  page: Page,
  projectId: string
): Promise<Array<{ id: string; name: string; color: string; isTerminal: boolean; order: number }>> {
  return page.evaluate(async (projectId) => {
    return window.electronAPI.project.getStates(projectId);
  }, projectId);
}

/**
 * Get project Kanban boards (with columns)
 */
export async function addProjectBoard(
  page: Page,
  projectId: string,
  board: {
    id: string;
    name: string;
    boardType: 'state-based' | 'custom';
    columns: Array<{ id: string; name: string; order: number; sort?: string; filter?: string }>;
  }
): Promise<void> {
  await page.evaluate(
    async ({ projectId, board }) => {
      await window.electronAPI.project.addBoard(projectId, board);
    },
    { projectId, board }
  );
}

/** Update a board through the same IPC the settings dialog uses (`sort: ''` clears a sort) */
export async function updateProjectBoard(
  page: Page,
  projectId: string,
  boardId: string,
  updates: {
    name?: string;
    columns?: Array<{ id: string; name: string; order: number; sort?: string; filter?: string }>;
  }
): Promise<void> {
  await page.evaluate(
    async ({ projectId, boardId, updates }) => {
      await window.electronAPI.project.updateBoard(projectId, boardId, updates);
    },
    { projectId, boardId, updates }
  );
}

export async function getProjectBoards(
  page: Page,
  projectId: string
): Promise<
  Array<{
    id: string;
    name: string;
    boardType: 'state-based' | 'custom';
    columns: Array<{
      id: string;
      name: string;
      stateId?: string;
      filter?: string;
      sort?: string;
      order: number;
    }>;
  }>
> {
  return page.evaluate(async (projectId) => {
    return window.electronAPI.project.getBoards(projectId);
  }, projectId);
}

/**
 * Get project types
 */
export async function getProjectTypes(
  page: Page,
  projectId: string
): Promise<Array<{ id: string; name: string; icon?: string; order: number }>> {
  return page.evaluate(async (projectId) => {
    return window.electronAPI.project.getTypes(projectId);
  }, projectId);
}

// ==================== Extended Task Helpers ====================

/**
 * Update task state
 */
export async function updateTaskState(page: Page, taskId: string, stateId: string): Promise<void> {
  await page.evaluate(
    async ({ taskId, stateId }) => {
      await window.electronAPI.task.updateState(taskId, stateId);
    },
    { taskId, stateId }
  );
}

/**
 * Update task priority
 */
export async function updateTaskPriority(
  page: Page,
  taskId: string,
  priority: 1 | 2 | 3 | 4 | 5
): Promise<void> {
  await page.evaluate(
    async ({ taskId, priority }) => {
      await window.electronAPI.task.updatePriority(taskId, priority);
    },
    { taskId, priority }
  );
}

/**
 * Move a task to a folder (also restores if deleted)
 * Uses task:move IPC which writes to CRDT and auto-undeletes
 */
export async function moveTask(
  page: Page,
  taskId: string,
  newFolderId: string | null
): Promise<void> {
  return page.evaluate(
    async ({ taskId, newFolderId }) => {
      return window.electronAPI.task.move(taskId, newFolderId);
    },
    { taskId, newFolderId }
  );
}

/**
 * Delete a task (soft delete)
 */
export async function deleteTask(page: Page, taskId: string): Promise<void> {
  return page.evaluate(async (taskId) => {
    return window.electronAPI.task.delete(taskId);
  }, taskId);
}

/**
 * Permanently delete a task
 */
export async function permanentDeleteTask(page: Page, taskId: string): Promise<void> {
  return page.evaluate(async (taskId) => {
    return window.electronAPI.task.permanentDelete(taskId);
  }, taskId);
}

/**
 * Remove a blocker relationship
 */
export async function removeBlocker(
  page: Page,
  taskId: string,
  blockerTaskId: string
): Promise<void> {
  return page.evaluate(
    async ({ taskId, blockerTaskId }) => {
      return window.electronAPI.task.removeBlocker(taskId, blockerTaskId);
    },
    { taskId, blockerTaskId }
  );
}

/**
 * Remove a discovered-from relationship
 */
export async function removeDiscoveredFrom(
  page: Page,
  taskId: string,
  sourceTaskId: string
): Promise<void> {
  return page.evaluate(
    async ({ taskId, sourceTaskId }) => {
      return window.electronAPI.task.removeDiscoveredFrom(taskId, sourceTaskId);
    },
    { taskId, sourceTaskId }
  );
}

/**
 * Toggle pin on a task
 */
export async function togglePinTask(page: Page, taskId: string): Promise<void> {
  return page.evaluate(async (taskId) => {
    return window.electronAPI.task.togglePin(taskId);
  }, taskId);
}

// ==================== Reference Helpers ====================

interface ReferenceCacheResult {
  id: string;
  sdId: string;
  citekey: string;
  title: string;
  authorsJson: string;
  year: number | null;
  abstract: string;
  journal: string;
  doi: string;
  url: string;
  type: string;
  tagsJson: string;
  sourceFile: string;
  created: number;
  modified: number;
  deleted: boolean;
}

interface CreateReferenceOptions {
  sdId: string;
  citekey: string;
  title: string;
  authors?: string[];
  year?: number | null;
  abstract?: string;
  journal?: string;
  doi?: string;
  url?: string;
  type?: ReferenceTypeValue;
  tags?: string[];
  sourceFile?: string;
}

/**
 * Create a reference via IPC (uses CRDT path, returns cache entry)
 */
export async function createReference(
  page: Page,
  referenceId: string,
  options: CreateReferenceOptions
): Promise<ReferenceCacheResult | null> {
  return page.evaluate(
    async ({ referenceId, options }) => {
      return window.electronAPI.reference.create(options.sdId, {
        id: referenceId,
        sdId: options.sdId,
        citekey: options.citekey,
        title: options.title,
        authors: options.authors ?? [],
        year: options.year ?? null,
        abstract: options.abstract ?? '',
        journal: options.journal ?? '',
        doi: options.doi ?? '',
        url: options.url ?? '',
        type: options.type ?? 'misc',
        tags: options.tags ?? [],
        sourceFile: options.sourceFile ?? '',
      });
    },
    { referenceId, options }
  );
}

/**
 * Get a reference by ID from SQLite cache
 */
export async function getReference(
  page: Page,
  referenceId: string
): Promise<ReferenceCacheResult | null> {
  return page.evaluate(async (id) => {
    return window.electronAPI.reference.get(id);
  }, referenceId);
}

/**
 * List references for an SD from SQLite cache
 */
export async function listReferences(
  page: Page,
  sdId: string,
  options?: { includeDeleted?: boolean }
): Promise<ReferenceCacheResult[]> {
  return page.evaluate(
    async ({ sdId, options }) => {
      return window.electronAPI.reference.listBySD(sdId, options);
    },
    { sdId, options }
  );
}

/**
 * Update a reference via IPC
 */
export async function updateReference(
  page: Page,
  sdId: string,
  referenceId: string,
  updates: {
    citekey?: string;
    title?: string;
    authors?: string[];
    year?: number | null;
    abstract?: string;
    journal?: string;
    doi?: string;
    url?: string;
    type?: ReferenceTypeValue;
    tags?: string[];
    sourceFile?: string;
  }
): Promise<void> {
  return page.evaluate(
    async ({ sdId, referenceId, updates }) => {
      return window.electronAPI.reference.update(sdId, referenceId, updates);
    },
    { sdId, referenceId, updates }
  );
}

/**
 * Delete (soft) a reference via IPC
 */
export async function deleteReference(
  page: Page,
  sdId: string,
  referenceId: string
): Promise<void> {
  return page.evaluate(
    async ({ sdId, referenceId }) => {
      return window.electronAPI.reference.delete(sdId, referenceId);
    },
    { sdId, referenceId }
  );
}

/**
 * Get a reference by citekey from SQLite cache
 */
export async function getReferenceByCitekey(
  page: Page,
  sdId: string,
  citekey: string
): Promise<ReferenceCacheResult | null> {
  return page.evaluate(
    async ({ sdId, citekey }) => {
      return window.electronAPI.reference.getByCitekey(sdId, citekey);
    },
    { sdId, citekey }
  );
}

// ==================== Chat Channel Helpers ====================
//
// Channel creation has no IPC handler (the plan deliberately routes channel
// creation only through the CLI/REST surface - see chat-channel-api.ts's
// header), so `createChatChannel` below goes over the CLI's Unix socket via
// `cliRequest` using a *sender* instance's socket. Posting messages/replies/
// reactions and all reads, by contrast, do have IPC handlers and are
// exercised through `window.electronAPI.chatChannel.*` like the reference
// helpers above, so these tests cover that path too.

/**
 * Create a chat channel via the CLI REST endpoint (no IPC equivalent exists).
 * `senderSocketPath` is the Unix socket of the instance that should perform
 * the creation - use `getTestSocketPath(instanceName)`.
 */
export async function createChatChannel(
  senderSocketPath: string,
  sdId: string,
  name: string,
  participants: string[] = []
): Promise<{ channelId: string }> {
  const result = await cliRequest(senderSocketPath, 'POST', '/cli/channels', {
    sdId,
    name,
    participants,
  });
  if (result.statusCode !== 200) {
    throw new Error(
      `createChatChannel failed: ${result.statusCode} ${JSON.stringify(result.body)}`
    );
  }
  return { channelId: (result.body as { channelId: string }).channelId };
}

/**
 * List chat channels for an SD via IPC
 */
export async function listChatChannels(
  page: Page,
  sdId: string
): Promise<Array<{ id: string; name: string; participants: string[]; deleted: boolean }>> {
  return page.evaluate(async (sdId) => {
    return window.electronAPI.chatChannel.list(sdId);
  }, sdId);
}

/**
 * Get a single chat channel's metadata via IPC
 */
export async function getChatChannel(
  page: Page,
  channelId: string
): Promise<{ id: string; name: string; participants: string[]; deleted: boolean } | null> {
  return page.evaluate(async (channelId) => {
    return window.electronAPI.chatChannel.get(channelId);
  }, channelId);
}

/**
 * Extract the plain text of a chat message/reply's ProseMirror `contentJson` (the
 * same convention comments use: the response's `content` field is always `""` -
 * the actual text lives in `contentJson` - see `handlePostMessage` in
 * chat-channel-handlers.ts, which always passes `content: ''` to `addMessage`).
 */
export function plainTextFromContentJson(contentJson: string | null): string {
  if (!contentJson) return '';
  const walk = (node: unknown): string => {
    if (!node || typeof node !== 'object') return '';
    const n = node as { text?: string; content?: unknown[] };
    if (typeof n.text === 'string') return n.text;
    if (Array.isArray(n.content)) return n.content.map(walk).join('');
    return '';
  };
  return walk(JSON.parse(contentJson));
}

/**
 * Get a channel's messages (oldest-first) via IPC
 */
export async function getChatChannelMessages(
  page: Page,
  channelId: string
): Promise<
  Array<{
    id: string;
    content: string;
    contentJson: string | null;
    replies: Array<{ id: string; content: string; contentJson: string | null }>;
    reactions: Array<{ id: string; emoji: string }>;
  }>
> {
  const result = await page.evaluate(async (channelId) => {
    return window.electronAPI.chatChannel.getMessages(channelId);
  }, channelId);
  return result.messages;
}

/**
 * Post a message to a chat channel via IPC
 */
export async function postChatMessage(
  page: Page,
  channelId: string,
  content: string,
  authorName = 'E2E User'
): Promise<{ messageId: string }> {
  const result = await page.evaluate(
    async ({ channelId, content, authorName }) => {
      return window.electronAPI.chatChannel.postMessage(channelId, {
        authorId: 'e2e-' + authorName.toLowerCase().replace(/\s+/g, '-'),
        authorName,
        authorHandle: authorName.toLowerCase().replace(/\s+/g, '-'),
        content,
      });
    },
    { channelId, content, authorName }
  );
  if (!result.success || !result.messageId) {
    throw new Error(`postChatMessage failed: ${JSON.stringify(result)}`);
  }
  return { messageId: result.messageId };
}

/**
 * Add a reply to a chat message via IPC
 */
export async function addChatReply(
  page: Page,
  channelId: string,
  messageId: string,
  content: string,
  authorName = 'E2E User'
): Promise<{ replyId: string }> {
  const result = await page.evaluate(
    async ({ channelId, messageId, content, authorName }) => {
      return window.electronAPI.chatChannel.addReply(channelId, messageId, {
        authorId: 'e2e-' + authorName.toLowerCase().replace(/\s+/g, '-'),
        authorName,
        authorHandle: authorName.toLowerCase().replace(/\s+/g, '-'),
        content,
      });
    },
    { channelId, messageId, content, authorName }
  );
  if (!result.success || !result.replyId) {
    throw new Error(`addChatReply failed: ${JSON.stringify(result)}`);
  }
  return { replyId: result.replyId };
}

/**
 * Add a reaction to a chat message via IPC
 */
export async function addChatReaction(
  page: Page,
  channelId: string,
  messageId: string,
  emoji: string,
  authorName = 'E2E User'
): Promise<{ reactionId: string }> {
  const result = await page.evaluate(
    async ({ channelId, messageId, emoji, authorName }) => {
      return window.electronAPI.chatChannel.addReaction(channelId, messageId, {
        emoji,
        authorId: 'e2e-' + authorName.toLowerCase().replace(/\s+/g, '-'),
        authorName,
      });
    },
    { channelId, messageId, emoji, authorName }
  );
  if (!result.success || !result.reactionId) {
    throw new Error(`addChatReaction failed: ${JSON.stringify(result)}`);
  }
  return { reactionId: result.reactionId };
}
