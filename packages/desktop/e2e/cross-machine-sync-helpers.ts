/**
 * Shared utilities for cross-machine sync E2E tests
 *
 * Common helpers and setup functions used across multiple test files.
 */

import { ElectronApplication, Page } from 'playwright';
import { FileSyncSimulator } from './utils/sync-simulator';

/**
 * Options for waitForSyncBarrier
 */
export interface WaitForSyncBarrierOptions {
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
export async function getFirstWindow(app: ElectronApplication, timeoutMs = 60000): Promise<Page> {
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
              defaultFolderId?: string;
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
              stateId?: string;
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
): Promise<{ id: string; title: string; parentTaskId: string | null } | null> {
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
  updates: { parentTaskId?: string | null }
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
