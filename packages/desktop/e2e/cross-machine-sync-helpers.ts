/**
 * Shared utilities for cross-machine sync E2E tests
 *
 * Common helpers and setup functions used across multiple test files.
 */

import * as http from 'http';
import { join } from 'path';
import { homedir } from 'os';
import { ElectronApplication, Page } from 'playwright';
import { FileSyncSimulator } from './utils/sync-simulator';

// ==================== CLI HTTP Helpers ====================

/**
 * Compute the Unix socket path for a test instance launched through the `launchInstance` fixture.
 * Mirrors getSocketPath() in shared/constants/paths.
 *
 * The fixture suffixes INSTANCE_ID with `-w<TEST_PARALLEL_INDEX>` on workers > 0 (so parallel
 * workers don't share a socket), so the same suffix is applied here.
 */
export function getTestSocketPath(name: string): string {
  const parallelIndex = Number(process.env['TEST_PARALLEL_INDEX'] ?? '0');
  const instanceId = parallelIndex > 0 ? `${name}-w${parallelIndex}` : name;
  return join(
    homedir(),
    'Library',
    'Application Support',
    'Notecove',
    'sockets',
    `${instanceId}.sock`
  );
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
 * Options for waitForSyncBarrier
 */
interface WaitForSyncBarrierOptions {
  /** Timeout for file sync barrier in ms (default 30000) */
  fileSyncTimeoutMs?: number;
  /** Timeout for UI sync polling in ms (default 30000) */
  uiSyncTimeoutMs?: number;
  /** Polling interval for UI sync check in ms (default 500) */
  pollIntervalMs?: number;
  /** Whether to log progress (default true) */
  verbose?: boolean;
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
 * Wait for sync to complete end-to-end:
 * 1. Flush all pending file syncs via simulator.barrier()
 * 2. Wait for each window's ActivitySync to process changes
 * 3. Give UI time to re-render
 *
 * NOTE: This full barrier may not work reliably if ActivitySync has pending syncs
 * that can't be resolved (e.g., waiting for files from other instances that don't exist).
 * Consider using waitForFileSyncBarrier + Playwright retrying assertions instead.
 */
export async function waitForSyncBarrier(
  simulator: FileSyncSimulator,
  windows: Page[],
  options: WaitForSyncBarrierOptions = {}
): Promise<void> {
  const {
    fileSyncTimeoutMs = 30000,
    uiSyncTimeoutMs = 30000,
    pollIntervalMs = 500,
    verbose = true,
  } = options;

  const log = (msg: string) => {
    if (verbose) {
      console.log(`[SyncBarrier] ${msg}`);
    }
  };

  // Phase 1: Complete all file syncs
  log('Phase 1: Flushing pending file syncs...');
  await simulator.barrier(fileSyncTimeoutMs);
  log('Phase 1: File syncs complete');

  // Phase 2: Wait for each window's ActivitySync to finish processing
  log(`Phase 2: Waiting for ${windows.length} window(s) to process sync...`);
  for (let i = 0; i < windows.length; i++) {
    const window = windows[i]!;
    await waitForWindowSyncComplete(window, {
      timeoutMs: uiSyncTimeoutMs,
      pollIntervalMs,
      windowLabel: `Window ${i + 1}`,
      verbose,
    });
  }
  log('Phase 2: All windows synced');

  // Phase 3: Small delay for UI to settle
  log('Phase 3: Waiting for UI to settle...');
  await new Promise((resolve) => setTimeout(resolve, 200));
  log('Sync barrier complete');
}

/**
 * Wait for a single window's ActivitySync to complete
 */
async function waitForWindowSyncComplete(
  window: Page,
  options: {
    timeoutMs: number;
    pollIntervalMs: number;
    windowLabel: string;
    verbose: boolean;
  }
): Promise<void> {
  const { timeoutMs, pollIntervalMs, windowLabel, verbose } = options;
  const startTime = Date.now();

  const log = (msg: string) => {
    if (verbose) {
      console.log(`[SyncBarrier] ${windowLabel}: ${msg}`);
    }
  };

  // Poll sync status until pendingCount is 0
  let lastPendingCount = -1;
  while (Date.now() - startTime < timeoutMs) {
    try {
      // Get sync status via IPC
      const syncStatus = await window.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return await (window as any).electronAPI?.sync?.getStatus?.();
      });

      const pendingCount = syncStatus?.pendingCount ?? 0;
      const isSyncing = syncStatus?.isSyncing ?? false;

      if (pendingCount !== lastPendingCount) {
        log(`pendingCount=${pendingCount}, isSyncing=${isSyncing}`);
        lastPendingCount = pendingCount;
      }

      if (pendingCount === 0 && !isSyncing) {
        log('Sync complete');
        return;
      }
    } catch (error) {
      // Window may not have the API ready yet, or may be closed
      log(`Error getting sync status: ${error}`);
    }

    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  throw new Error(
    `${windowLabel}: Timed out waiting for sync to complete after ${timeoutMs}ms. ` +
      `Last pendingCount: ${lastPendingCount}`
  );
}

/**
 * Helper to get the first window with a longer timeout.
 * The default firstWindow() timeout is 30 seconds, which can be flaky on slower machines.
 */
export async function getFirstWindow(app: ElectronApplication, timeoutMs = 90000): Promise<Page> {
  return app.waitForEvent('window', { timeout: timeoutMs });
}

/**
 * Type content in chunks with pauses to simulate human typing and trigger multiple sync operations.
 *
 * From QUESTIONS-1.md Q5: The goal is "ensuring that multiple sync operations have occurred on the note,
 * not that icloud syncs all the edits in one go."
 *
 * This function types content in chunks with pauses between them to trigger multiple
 * file sync operations, simulating how iCloud might sync a note incrementally rather than
 * all at once.
 */
export async function typeWithMultipleSyncs(window: Page, text: string): Promise<void> {
  // Split text into words
  const words = text.split(' ');

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const wordToType = i === 0 ? word! : ' ' + word!;

    // Type the word using keyboard input
    await window.keyboard.type(wordToType!);

    // Wait after each word (except the last one) to trigger multiple sync operations
    if (i < words.length - 1) {
      // 3-5 second pause to allow sync to trigger
      const pause = 3000 + Math.random() * 2000;
      console.log(`[Human Typing] Pausing for ${(pause / 1000).toFixed(1)}s to allow sync...`);
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
}

/**
 * Get the first SD ID from the current window
 */
export async function getFirstSdId(window: Page): Promise<string> {
  return window.evaluate(async () => {
    const api = window as unknown as {
      electronAPI: {
        sd: { list: () => Promise<{ id: string }[]> };
      };
    };
    const sds = await api.electronAPI.sd.list();
    if (!sds[0]) throw new Error('No SD found');
    return sds[0].id;
  });
}

/**
 * Create a note in the specified SD and folder
 * Returns the note ID (not title - set content separately)
 */
export async function createNote(
  window: Page,
  sdId: string,
  folderId: string | null = null,
  initialContent = ''
): Promise<{ id: string }> {
  const id = await window.evaluate(
    async ({ sdId, folderId, initialContent }) => {
      const api = window as unknown as {
        electronAPI: {
          note: {
            create: (
              sdId: string,
              folderId: string | null,
              initialContent: string
            ) => Promise<string>;
          };
        };
      };
      return api.electronAPI.note.create(sdId, folderId, initialContent);
    },
    { sdId, folderId, initialContent }
  );
  return { id };
}

/**
 * List all notes (including deleted ones) for the specified SD
 */
export async function listNotes(
  window: Page,
  sdId: string
): Promise<{ id: string; title: string; deleted: boolean }[]> {
  return window.evaluate(async (sdId) => {
    const api = window as unknown as {
      electronAPI: {
        note: {
          list: (sdId: string) => Promise<{ id: string; title: string; deleted: boolean }[]>;
        };
      };
    };
    return api.electronAPI.note.list(sdId);
  }, sdId);
}

/**
 * Delete a note
 */
export async function deleteNote(window: Page, noteId: string): Promise<void> {
  return window.evaluate(async (noteId) => {
    const api = window as unknown as {
      electronAPI: {
        note: { delete: (noteId: string) => Promise<void> };
      };
    };
    return api.electronAPI.note.delete(noteId);
  }, noteId);
}

/**
 * Create a folder in the specified SD
 * IPC signature: (sdId, parentId, name) -> returns folderId string
 */
export async function createFolder(
  window: Page,
  sdId: string,
  name: string,
  parentId: string | null = null
): Promise<{ id: string; name: string; parentId: string | null }> {
  const id = await window.evaluate(
    async ({ sdId, name, parentId }) => {
      const api = window as unknown as {
        electronAPI: {
          folder: {
            create: (sdId: string, parentId: string | null, name: string) => Promise<string>;
          };
        };
      };
      return api.electronAPI.folder.create(sdId, parentId, name);
    },
    { sdId, name, parentId }
  );
  return { id, name, parentId };
}

/**
 * List folders in the specified SD
 */
export async function listFolders(
  window: Page,
  sdId: string
): Promise<{ id: string; name: string; parentId: string | null }[]> {
  return window.evaluate(async (sdId) => {
    const api = window as unknown as {
      electronAPI: {
        folder: {
          list: (sdId: string) => Promise<{ id: string; name: string; parentId: string | null }[]>;
        };
      };
    };
    return api.electronAPI.folder.list(sdId);
  }, sdId);
}

/**
 * Create a project in the specified SD
 */
export async function createProject(
  window: Page,
  sdId: string,
  name: string,
  slugPrefix: string,
  defaultFolderId?: string
): Promise<{ id: string; name: string; slugPrefix: string }> {
  return window.evaluate(
    async ({ sdId, name, slugPrefix, defaultFolderId }) => {
      const api = window as unknown as {
        electronAPI: {
          project: {
            create: (input: {
              sdId: string;
              name: string;
              slugPrefix: string;
              defaultFolderId?: string | undefined;
            }) => Promise<{ id: string; name: string; slugPrefix: string }>;
          };
        };
      };
      return api.electronAPI.project.create({ sdId, name, slugPrefix, defaultFolderId });
    },
    { sdId, name, slugPrefix, defaultFolderId }
  );
}

/**
 * Create a task in the specified project
 */
export async function createTask(
  window: Page,
  projectId: string,
  title: string,
  stateId?: string
): Promise<{ id: string; title: string; projectId: string }> {
  return window.evaluate(
    async ({ projectId, title, stateId }) => {
      const api = window as unknown as {
        electronAPI: {
          task: {
            create: (input: {
              projectId: string;
              title: string;
              stateId?: string | undefined;
            }) => Promise<{ id: string; title: string; projectId: string }>;
          };
        };
      };
      return api.electronAPI.task.create({ projectId, title, stateId });
    },
    { projectId, title, stateId }
  );
}

/**
 * List tasks for a project
 */
export async function listTasks(
  window: Page,
  projectId: string
): Promise<{ id: string; title: string; deleted: boolean }[]> {
  return window.evaluate(async (projectId) => {
    const api = window as unknown as {
      electronAPI: {
        task: {
          listByProject: (
            projectId: string
          ) => Promise<{ id: string; title: string; deleted: boolean }[]>;
        };
      };
    };
    return api.electronAPI.task.listByProject(projectId);
  }, projectId);
}

/**
 * Get a task by ID
 */
export async function getTask(
  window: Page,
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
  return window.evaluate(async (taskId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.task.get(taskId);
  }, taskId);
}

/**
 * Add a blocker relationship
 */
export async function addBlocker(
  window: Page,
  taskId: string,
  blockerTaskId: string
): Promise<void> {
  return window.evaluate(
    async ({ taskId, blockerTaskId }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.task.addBlocker(taskId, blockerTaskId);
    },
    { taskId, blockerTaskId }
  );
}

/**
 * Get blocker tasks for a task
 */
export async function getBlockers(
  window: Page,
  taskId: string
): Promise<{ id: string; title: string }[]> {
  return window.evaluate(async (taskId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.task.getBlockers(taskId);
  }, taskId);
}

/**
 * Add a discovered-from relationship
 */
export async function addDiscoveredFrom(
  window: Page,
  taskId: string,
  sourceTaskId: string
): Promise<void> {
  return window.evaluate(
    async ({ taskId, sourceTaskId }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.task.addDiscoveredFrom(taskId, sourceTaskId);
    },
    { taskId, sourceTaskId }
  );
}

/**
 * Get discovered-from tasks for a task
 */
export async function getDiscoveredFrom(
  window: Page,
  taskId: string
): Promise<{ id: string; title: string }[]> {
  return window.evaluate(async (taskId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.task.getDiscoveredFrom(taskId);
  }, taskId);
}

/**
 * Update a task (for setting parent, etc.)
 */
export async function updateTask(
  window: Page,
  taskId: string,
  updates: {
    parentTaskId?: string | null;
    title?: string;
    folderId?: string | null;
    typeId?: string | null;
    stateId?: string;
    priority?: number;
    assigneeId?: string | null;
  }
): Promise<{ id: string; title: string; parentTaskId: string | null }> {
  return window.evaluate(
    async ({ taskId, updates }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.task.update(taskId, updates);
    },
    { taskId, updates }
  );
}

/**
 * Get parent task
 */
export async function getParentTask(
  window: Page,
  taskId: string
): Promise<{ id: string; title: string } | null> {
  return window.evaluate(async (taskId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.task.getParent(taskId);
  }, taskId);
}

// ==================== Folder Helpers ====================

/**
 * Rename a folder
 */
export async function renameFolder(
  window: Page,
  sdId: string,
  folderId: string,
  newName: string
): Promise<void> {
  return window.evaluate(
    async ({ sdId, folderId, newName }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.folder.rename(sdId, folderId, newName);
    },
    { sdId, folderId, newName }
  );
}

/**
 * Move/reparent a folder
 */
export async function moveFolder(
  window: Page,
  sdId: string,
  folderId: string,
  newParentId: string | null
): Promise<void> {
  return window.evaluate(
    async ({ sdId, folderId, newParentId }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.folder.move(sdId, folderId, newParentId);
    },
    { sdId, folderId, newParentId }
  );
}

/**
 * Delete a folder
 */
export async function deleteFolder(
  window: Page,
  sdId: string,
  folderId: string,
  mode: 'simple' | 'cascade' | 'reparent' = 'simple'
): Promise<void> {
  return window.evaluate(
    async ({ sdId, folderId, mode }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.folder.delete(sdId, folderId, mode);
    },
    { sdId, folderId, mode }
  );
}

/**
 * Reorder a folder to a new index
 */
export async function reorderFolder(
  window: Page,
  sdId: string,
  folderId: string,
  newIndex: number
): Promise<void> {
  return window.evaluate(
    async ({ sdId, folderId, newIndex }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.folder.reorder(sdId, folderId, newIndex);
    },
    { sdId, folderId, newIndex }
  );
}

// ==================== Note Helpers ====================

/**
 * Move a note to a folder
 */
export async function moveNote(window: Page, noteId: string, newFolderId: string): Promise<void> {
  return window.evaluate(
    async ({ noteId, newFolderId }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.note.move(noteId, newFolderId);
    },
    { noteId, newFolderId }
  );
}

/**
 * Restore a note from Recently Deleted
 */
export async function restoreNote(window: Page, noteId: string): Promise<void> {
  return window.evaluate(async (noteId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.note.restore(noteId);
  }, noteId);
}

/**
 * Permanently delete a note
 */
export async function permanentDeleteNote(window: Page, noteId: string): Promise<void> {
  return window.evaluate(async (noteId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.note.permanentDelete(noteId);
  }, noteId);
}

/**
 * Toggle pin on a note
 */
export async function togglePinNote(window: Page, noteId: string): Promise<void> {
  return window.evaluate(async (noteId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.note.togglePin(noteId);
  }, noteId);
}

/**
 * Update a note's title (metadata)
 */
export async function updateNoteTitle(window: Page, noteId: string, title: string): Promise<void> {
  return window.evaluate(
    async ({ noteId, title }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.note.updateTitle(noteId, title);
    },
    { noteId, title }
  );
}

/**
 * Get a note by ID (returns null if not found)
 */
export async function getNoteById(
  window: Page,
  noteId: string
): Promise<{ id: string; title: string; folderId: string | null; deleted: boolean } | null> {
  return window.evaluate(async (noteId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    try {
      const meta = await api.electronAPI.note.getMetadata(noteId);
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
  window: Page,
  sdId: string,
  name: string,
  icon: string,
  filter: Record<string, unknown>,
  sort: Record<string, unknown>
): Promise<{ id: string; name: string }> {
  return window.evaluate(
    async ({ sdId, name, icon, filter, sort }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.smartFolder.create(sdId, name, icon, filter, sort);
    },
    { sdId, name, icon, filter, sort }
  );
}

/**
 * List smart folders for an SD
 */
export async function listSmartFolders(
  window: Page,
  sdId: string
): Promise<Array<{ id: string; name: string; icon: string; deleted: boolean }>> {
  return window.evaluate(async (sdId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.smartFolder.list(sdId);
  }, sdId);
}

/**
 * Get a smart folder by ID
 */
export async function getSmartFolder(
  window: Page,
  id: string
): Promise<{
  id: string;
  name: string;
  icon: string;
  filterJson: string;
  sortJson: string;
} | null> {
  return window.evaluate(async (id) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.smartFolder.get(id);
  }, id);
}

/**
 * Update a smart folder
 */
export async function updateSmartFolder(
  window: Page,
  id: string,
  sdId: string,
  updates: {
    name?: string;
    icon?: string;
    filter?: Record<string, unknown>;
    sort?: Record<string, unknown>;
  }
): Promise<void> {
  return window.evaluate(
    async ({ id, sdId, updates }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.smartFolder.update(id, sdId, updates);
    },
    { id, sdId, updates }
  );
}

/**
 * Delete a smart folder
 */
export async function deleteSmartFolder(window: Page, id: string, sdId: string): Promise<void> {
  return window.evaluate(
    async ({ id, sdId }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.smartFolder.delete(id, sdId);
    },
    { id, sdId }
  );
}

// ==================== Project Helpers ====================

/**
 * Get a project by ID
 */
export async function getProject(
  window: Page,
  projectId: string
): Promise<{
  id: string;
  name: string;
  description: string | null;
  defaultFolderId: string | null;
  deleted: boolean;
  purged: boolean;
} | null> {
  return window.evaluate(async (projectId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.project.get(projectId);
  }, projectId);
}

/**
 * Update a project
 */
export async function updateProject(
  window: Page,
  projectId: string,
  updates: { name?: string; description?: string | null; defaultFolderId?: string | null }
): Promise<{ id: string; name: string }> {
  return window.evaluate(
    async ({ projectId, updates }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.project.update(projectId, updates);
    },
    { projectId, updates }
  );
}

/**
 * Delete a project (soft delete)
 */
export async function deleteProject(window: Page, projectId: string): Promise<void> {
  return window.evaluate(async (projectId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.project.delete(projectId);
  }, projectId);
}

/**
 * Restore a deleted project
 */
export async function restoreProject(
  window: Page,
  projectId: string
): Promise<{ id: string; name: string }> {
  return window.evaluate(async (projectId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.project.restore(projectId);
  }, projectId);
}

/**
 * Purge a project (permanent delete including all tasks)
 */
export async function purgeProject(window: Page, projectId: string): Promise<number> {
  return window.evaluate(async (projectId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.project.purge(projectId);
  }, projectId);
}

/**
 * Add a state to a project
 */
export async function addProjectState(
  window: Page,
  projectId: string,
  state: { id?: string; name: string; color: string; isTerminal: boolean }
): Promise<{ id: string; name: string; color: string; isTerminal: boolean; order: number }> {
  return window.evaluate(
    async ({ projectId, state }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.project.addState(projectId, state);
    },
    { projectId, state }
  );
}

/**
 * Update a project state
 */
export async function updateProjectState(
  window: Page,
  projectId: string,
  stateId: string,
  updates: { name?: string; color?: string; isTerminal?: boolean }
): Promise<{ id: string; name: string; color: string; isTerminal: boolean; order: number }> {
  return window.evaluate(
    async ({ projectId, stateId, updates }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.project.updateState(projectId, stateId, updates);
    },
    { projectId, stateId, updates }
  );
}

/**
 * Remove a state from a project
 */
export async function removeProjectState(
  window: Page,
  projectId: string,
  stateId: string
): Promise<void> {
  return window.evaluate(
    async ({ projectId, stateId }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.project.removeState(projectId, stateId);
    },
    { projectId, stateId }
  );
}

/**
 * Reorder project states
 */
export async function reorderProjectStates(
  window: Page,
  projectId: string,
  stateIds: string[]
): Promise<void> {
  return window.evaluate(
    async ({ projectId, stateIds }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.project.reorderStates(projectId, stateIds);
    },
    { projectId, stateIds }
  );
}

/**
 * Add a type to a project
 */
export async function addProjectType(
  window: Page,
  projectId: string,
  type: { id?: string; name: string; icon?: string }
): Promise<{ id: string; name: string; icon?: string; order: number }> {
  return window.evaluate(
    async ({ projectId, type }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.project.addType(projectId, type);
    },
    { projectId, type }
  );
}

/**
 * Update a project type
 */
export async function updateProjectType(
  window: Page,
  projectId: string,
  typeId: string,
  updates: { name?: string; icon?: string }
): Promise<{ id: string; name: string; icon?: string; order: number }> {
  return window.evaluate(
    async ({ projectId, typeId, updates }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.project.updateType(projectId, typeId, updates);
    },
    { projectId, typeId, updates }
  );
}

/**
 * Remove a type from a project
 */
export async function removeProjectType(
  window: Page,
  projectId: string,
  typeId: string
): Promise<void> {
  return window.evaluate(
    async ({ projectId, typeId }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.project.removeType(projectId, typeId);
    },
    { projectId, typeId }
  );
}

/**
 * Reorder project types
 */
export async function reorderProjectTypes(
  window: Page,
  projectId: string,
  typeIds: string[]
): Promise<void> {
  return window.evaluate(
    async ({ projectId, typeIds }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.project.reorderTypes(projectId, typeIds);
    },
    { projectId, typeIds }
  );
}

/**
 * List projects for an SD
 */
export async function listProjects(
  window: Page,
  sdId: string
): Promise<Array<{ id: string; name: string; deleted: boolean }>> {
  return window.evaluate(async (sdId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.project.list(sdId);
  }, sdId);
}

/**
 * Get project states
 */
export async function getProjectStates(
  window: Page,
  projectId: string
): Promise<Array<{ id: string; name: string; color: string; isTerminal: boolean; order: number }>> {
  return window.evaluate(async (projectId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.project.getStates(projectId);
  }, projectId);
}

/**
 * Get project Kanban boards (with columns)
 */
export async function addProjectBoard(
  window: Page,
  projectId: string,
  board: {
    id: string;
    name: string;
    boardType: 'state-based' | 'custom';
    columns: Array<{ id: string; name: string; order: number; sort?: string; filter?: string }>;
  }
): Promise<void> {
  await window.evaluate(
    async ({ projectId, board }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      await api.electronAPI.project.addBoard(projectId, board);
    },
    { projectId, board }
  );
}

/** Update a board through the same IPC the settings dialog uses (`sort: ''` clears a sort) */
export async function updateProjectBoard(
  window: Page,
  projectId: string,
  boardId: string,
  updates: {
    name?: string;
    columns?: Array<{ id: string; name: string; order: number; sort?: string; filter?: string }>;
  }
): Promise<void> {
  await window.evaluate(
    async ({ projectId, boardId, updates }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      await api.electronAPI.project.updateBoard(projectId, boardId, updates);
    },
    { projectId, boardId, updates }
  );
}

export async function getProjectBoards(
  window: Page,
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
  return window.evaluate(async (projectId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.project.getBoards(projectId);
  }, projectId);
}

/**
 * Get project types
 */
export async function getProjectTypes(
  window: Page,
  projectId: string
): Promise<Array<{ id: string; name: string; icon?: string; order: number }>> {
  return window.evaluate(async (projectId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.project.getTypes(projectId);
  }, projectId);
}

// ==================== Extended Task Helpers ====================

/**
 * Update task state
 */
export async function updateTaskState(
  window: Page,
  taskId: string,
  stateId: string
): Promise<void> {
  return window.evaluate(
    async ({ taskId, stateId }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.task.updateState(taskId, stateId);
    },
    { taskId, stateId }
  );
}

/**
 * Update task priority
 */
export async function updateTaskPriority(
  window: Page,
  taskId: string,
  priority: number
): Promise<void> {
  return window.evaluate(
    async ({ taskId, priority }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.task.updatePriority(taskId, priority);
    },
    { taskId, priority }
  );
}

/**
 * Move a task to a folder (also restores if deleted)
 * Uses task:move IPC which writes to CRDT and auto-undeletes
 */
export async function moveTask(
  window: Page,
  taskId: string,
  newFolderId: string | null
): Promise<void> {
  return window.evaluate(
    async ({ taskId, newFolderId }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.task.move(taskId, newFolderId);
    },
    { taskId, newFolderId }
  );
}

/**
 * Delete a task (soft delete)
 */
export async function deleteTask(window: Page, taskId: string): Promise<void> {
  return window.evaluate(async (taskId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.task.delete(taskId);
  }, taskId);
}

/**
 * Permanently delete a task
 */
export async function permanentDeleteTask(window: Page, taskId: string): Promise<void> {
  return window.evaluate(async (taskId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.task.permanentDelete(taskId);
  }, taskId);
}

/**
 * Remove a blocker relationship
 */
export async function removeBlocker(
  window: Page,
  taskId: string,
  blockerTaskId: string
): Promise<void> {
  return window.evaluate(
    async ({ taskId, blockerTaskId }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.task.removeBlocker(taskId, blockerTaskId);
    },
    { taskId, blockerTaskId }
  );
}

/**
 * Remove a discovered-from relationship
 */
export async function removeDiscoveredFrom(
  window: Page,
  taskId: string,
  sourceTaskId: string
): Promise<void> {
  return window.evaluate(
    async ({ taskId, sourceTaskId }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.task.removeDiscoveredFrom(taskId, sourceTaskId);
    },
    { taskId, sourceTaskId }
  );
}

/**
 * Toggle pin on a task
 */
export async function togglePinTask(window: Page, taskId: string): Promise<void> {
  return window.evaluate(async (taskId) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.task.togglePin(taskId);
  }, taskId);
}

/**
 * Set task board position (kanban)
 */
export async function setTaskBoardPosition(
  window: Page,
  taskId: string,
  projectId: string,
  boardId: string,
  columnId: string,
  position: number
): Promise<void> {
  return window.evaluate(
    async ({ taskId, projectId, boardId, columnId, position }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.task.setBoardPosition({
        taskId,
        projectId,
        boardId,
        columnId,
        position,
      });
    },
    { taskId, projectId, boardId, columnId, position }
  );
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
  type?: string;
  tags?: string[];
  sourceFile?: string;
}

/**
 * Create a reference via IPC (uses CRDT path, returns cache entry)
 */
export async function createReference(
  window: Page,
  referenceId: string,
  options: CreateReferenceOptions
): Promise<ReferenceCacheResult | null> {
  return window.evaluate(
    async ({ referenceId, options }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.reference.create(options.sdId, {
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
  window: Page,
  referenceId: string
): Promise<ReferenceCacheResult | null> {
  return window.evaluate(async (id) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = window as any;
    return api.electronAPI.reference.get(id);
  }, referenceId);
}

/**
 * List references for an SD from SQLite cache
 */
export async function listReferences(
  window: Page,
  sdId: string,
  options?: { includeDeleted?: boolean }
): Promise<ReferenceCacheResult[]> {
  return window.evaluate(
    async ({ sdId, options }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.reference.listBySD(sdId, options);
    },
    { sdId, options }
  );
}

/**
 * Update a reference via IPC
 */
export async function updateReference(
  window: Page,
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
    type?: string;
    tags?: string[];
    sourceFile?: string;
  }
): Promise<void> {
  return window.evaluate(
    async ({ sdId, referenceId, updates }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.reference.update(sdId, referenceId, updates);
    },
    { sdId, referenceId, updates }
  );
}

/**
 * Delete (soft) a reference via IPC
 */
export async function deleteReference(
  window: Page,
  sdId: string,
  referenceId: string
): Promise<void> {
  return window.evaluate(
    async ({ sdId, referenceId }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.reference.delete(sdId, referenceId);
    },
    { sdId, referenceId }
  );
}

/**
 * Get a reference by citekey from SQLite cache
 */
export async function getReferenceByCitekey(
  window: Page,
  sdId: string,
  citekey: string
): Promise<ReferenceCacheResult | null> {
  return window.evaluate(
    async ({ sdId, citekey }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.reference.getByCitekey(sdId, citekey);
    },
    { sdId, citekey }
  );
}
