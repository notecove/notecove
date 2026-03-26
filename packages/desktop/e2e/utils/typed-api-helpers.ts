/**
 * Typed API Helpers for E2E Tests
 *
 * Provides typed access to window.electronAPI inside page.evaluate() callbacks.
 * Replaces the `window as unknown as { electronAPI: { ... } }` pattern used
 * throughout e2e spec files.
 *
 * Usage in page.evaluate():
 *   // Before:
 *   const api = window as unknown as { electronAPI: { sd: { list: () => Promise<...> } } };
 *   const sds = await api.electronAPI.sd.list();
 *
 *   // After (using Page-level helpers):
 *   const sds = await listSDs(page);
 */

import { Page } from '@playwright/test';

// =============================================================================
// Type declaration for the Electron API in the browser context
// =============================================================================

/**
 * Subset of window.electronAPI used in e2e tests.
 * Duplicates the renderer type declaration but scoped to what e2e tests need.
 * Inside page.evaluate() callbacks, use `getElectronAPI()` to get a typed reference.
 */
export interface E2EElectronAPI {
  sd: {
    list: () => Promise<{ id: string; name: string; path: string }[]>;
  };
  folder: {
    list: (sdId: string) => Promise<{ id: string; name: string; parentId: string | null }[]>;
    create: (
      sdId: string,
      name: string,
      parentId: string | null
    ) => Promise<{ id: string; name: string }>;
    rename: (sdId: string, folderId: string, name: string) => Promise<void>;
    delete: (sdId: string, folderId: string) => Promise<void>;
  };
  note: {
    create: (sdId: string, folderId: string | null, initialContent: string) => Promise<string>;
    delete: (noteId: string) => Promise<void>;
    permanentDelete: (noteId: string) => Promise<void>;
    restore: (noteId: string) => Promise<void>;
    load: (noteId: string) => Promise<void>;
    unload: (noteId: string) => Promise<void>;
    getState: (noteId: string) => Promise<Uint8Array>;
    applyUpdate: (noteId: string, update: Uint8Array) => Promise<void>;
    list: (sdId: string) => Promise<{ id: string; title: string; folderId: string | null }[]>;
    getActiveNotes: (
      sdId: string
    ) => Promise<{ id: string; title: string; folderId: string | null }[]>;
    getDeletedNotes: (
      sdId: string
    ) => Promise<{ id: string; title: string; folderId: string | null }[]>;
    move: (noteId: string, targetSdId: string, targetFolderId: string | null) => Promise<void>;
    duplicate: (noteId: string) => Promise<string>;
  };
  task: {
    create: (
      sdId: string,
      projectId: string,
      title: string,
      options?: Record<string, unknown>
    ) => Promise<{ id: string }>;
    delete: (taskId: string) => Promise<void>;
    update: (taskId: string, data: Record<string, unknown>) => Promise<void>;
    get: (taskId: string) => Promise<Record<string, unknown> | null>;
    list: (sdId: string, projectId?: string) => Promise<Record<string, unknown>[]>;
    getActiveTasks: (sdId: string) => Promise<Record<string, unknown>[]>;
    moveToProject: (
      taskId: string,
      targetProjectId: string
    ) => Promise<{ task: Record<string, unknown> }>;
  };
  project: {
    list: (sdId: string) => Promise<Record<string, unknown>[]>;
    create: (
      sdId: string,
      name: string,
      slugPrefix: string,
      options?: Record<string, unknown>
    ) => Promise<Record<string, unknown>>;
    delete: (sdId: string, projectId: string) => Promise<void>;
    getStates: (sdId: string, projectId: string) => Promise<Record<string, unknown>[]>;
    getTypes: (sdId: string, projectId: string) => Promise<Record<string, unknown>[]>;
  };
}

/**
 * Get a typed reference to window.electronAPI inside a page.evaluate() callback.
 * This function is meant to be used INSIDE page.evaluate() — it casts `window`
 * once so the rest of the callback can use typed API access.
 *
 * Usage:
 *   await page.evaluate(async () => {
 *     // 'getElectronAPI' text is replaced by the cast; it won't be importable in evaluate()
 *     const api = (window as any).electronAPI;
 *     // ... use api with typed access
 *   });
 *
 * Note: Since page.evaluate() serializes functions, this type can't be imported
 * inside the callback. Use the Page-level helper functions below instead.
 */

// =============================================================================
// Page-level helper functions (use these in test files)
// =============================================================================

/**
 * Get the list of SDs from the running app.
 */
export async function listSDs(page: Page): Promise<{ id: string; name: string; path: string }[]> {
  return page.evaluate(async () => {
    return window.electronAPI.sd.list();
  });
}

/**
 * Get the first SD ID from the running app.
 */
export async function getFirstSdId(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const sds = await window.electronAPI.sd.list();
    if (!sds[0]) throw new Error('No SD found');
    return sds[0].id;
  });
}

/**
 * List folders in an SD.
 */
export async function listFolders(
  page: Page,
  sdId: string
): Promise<{ id: string; name: string; parentId: string | null }[]> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.folder.list(params.sdId);
    },
    { sdId }
  );
}

/**
 * Create a folder in an SD.
 */
export async function createFolder(
  page: Page,
  sdId: string,
  name: string,
  parentId: string | null = null
): Promise<{ id: string; name: string }> {
  const id = await page.evaluate(
    async (params) => {
      return window.electronAPI.folder.create(params.sdId, params.parentId, params.name);
    },
    { sdId, name, parentId }
  );
  return { id, name };
}

/**
 * Create a note via the API.
 */
export async function createNoteViaAPI(
  page: Page,
  sdId: string,
  folderId: string | null = null,
  initialContent = ''
): Promise<string> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.note.create(params.sdId, params.folderId, params.initialContent);
    },
    { sdId, folderId, initialContent }
  );
}

/**
 * List active notes in an SD.
 */
export async function listActiveNotes(
  page: Page,
  sdId: string
): Promise<{ id: string; title: string; folderId: string | null }[]> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.note.getActiveNotes(params.sdId);
    },
    { sdId }
  );
}

/**
 * List projects in an SD.
 */
export async function listProjects(page: Page, sdId: string): Promise<Record<string, unknown>[]> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.project.list(params.sdId);
    },
    { sdId }
  );
}

/**
 * Create a task via the API.
 */
export async function createTaskViaAPI(
  page: Page,
  sdId: string,
  projectId: string,
  title: string,
  options?: Record<string, unknown>
): Promise<{ id: string }> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.task.create(
        params.sdId,
        params.projectId,
        params.title,
        params.options
      );
    },
    { sdId, projectId, title, options }
  );
}

/**
 * Get active tasks in an SD.
 */
export async function listActiveTasks(
  page: Page,
  sdId: string
): Promise<Record<string, unknown>[]> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.task.getActiveTasks(params.sdId);
    },
    { sdId }
  );
}
