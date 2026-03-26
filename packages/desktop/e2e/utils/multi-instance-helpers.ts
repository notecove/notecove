/**
 * Multi-Instance Helpers for Cross-Platform E2E Testing
 *
 * Provides utilities for running multiple desktop instances and coordinating
 * between desktop and iOS for full matrix testing.
 */

import { _electron as electron, ElectronApplication, Page } from 'playwright';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { existsSync } from 'fs';
import { getFirstWindow } from '../cross-machine-sync-helpers';
import { clearMacOSSavedState } from '../fixtures';
import { waitForEditorReady } from './e2e-wait-helpers';

export interface DesktopInstance {
  id: string;
  app: ElectronApplication;
  window: Page;
  userDataDir: string;
  instanceId: string;
}

export interface SharedTestContext {
  sdPath: string;
  desktopInstances: DesktopInstance[];
  cleanup: () => Promise<void>;
}

/**
 * Create a shared storage directory for testing
 */
export async function createSharedSD(): Promise<string> {
  const testId = Date.now().toString();
  const sdPath = await mkdtemp(join(tmpdir(), `notecove-e2e-shared-sd-${testId}-`));
  console.log(`[Test] Created shared SD: ${sdPath}`);
  return sdPath;
}

/**
 * Launch a desktop instance with a unique user data dir but shared SD
 */
export async function launchDesktopInstance(
  sdPath: string,
  instanceName: string
): Promise<DesktopInstance> {
  const testId = Date.now().toString();
  const userDataDir = await mkdtemp(join(tmpdir(), `notecove-e2e-${instanceName}-${testId}-`));

  const instanceId = `${instanceName}-${testId.slice(-6)}`;

  console.log(`[${instanceName}] Launching with user data: ${userDataDir}`);
  console.log(`[${instanceName}] Instance ID: ${instanceId}`);

  const mainPath = join(__dirname, '..', '..', 'dist-electron', 'main', 'index.js');

  const app = await electron.launch({
    args: [mainPath, `--user-data-dir=${userDataDir}`],
    env: {
      ...process.env,
      TEST_STORAGE_DIR: sdPath,
      INSTANCE_ID: instanceId,
      NODE_ENV: 'test',
      E2E_SUPPRESS_STARTUP_TIPS: '1',
    },
    timeout: 60000,
  });

  app.on('console', (msg) => {
    console.log(`[${instanceName} App]:`, msg.text());
  });

  const window = await getFirstWindow(app);
  window.on('console', (msg) => {
    console.log(`[${instanceName} Renderer]:`, msg.text());
  });

  // Wait for app to be ready
  await waitForEditorReady(window);

  console.log(`[${instanceName}] App ready`);

  return {
    id: instanceName,
    app,
    window,
    userDataDir,
    instanceId,
  };
}

/**
 * Create a test context with multiple desktop instances sharing an SD
 */
export async function createMultiDesktopContext(instanceCount: number): Promise<SharedTestContext> {
  const sdPath = await createSharedSD();
  const desktopInstances: DesktopInstance[] = [];

  for (let i = 0; i < instanceCount; i++) {
    const instanceName = `desktop-${String.fromCharCode(65 + i)}`; // A, B, C...
    const instance = await launchDesktopInstance(sdPath, instanceName);
    desktopInstances.push(instance);
  }

  const cleanup = async () => {
    for (const instance of desktopInstances) {
      try {
        await instance.app.close();
      } catch {
        // Ignore
      }
      try {
        await rm(instance.userDataDir, { recursive: true, force: true });
      } catch {
        // Ignore
      }
    }
    try {
      await rm(sdPath, { recursive: true, force: true });
    } catch {
      // Ignore
    }
  };

  return { sdPath, desktopInstances, cleanup };
}

/**
 * Get the first SD ID from a desktop window
 */
export async function getFirstSdId(window: Page): Promise<string> {
  return await window.evaluate(async () => {
    const api = window as unknown as {
      electronAPI: {
        sd: { list: () => Promise<{ id: string }[]> };
      };
    };
    const sds = await api.electronAPI.sd.list();
    return sds[0]?.id ?? '';
  });
}

/**
 * Create a project on a desktop instance
 */
export async function createProject(
  window: Page,
  sdId: string,
  name: string,
  slugPrefix: string
): Promise<{ id: string; slugPrefix: string }> {
  return await window.evaluate(
    async ({ sdId, name, slugPrefix }) => {
      const api = window as unknown as {
        electronAPI: {
          project: {
            create: (input: {
              sdId: string;
              name: string;
              slugPrefix: string;
            }) => Promise<{ id: string; slugPrefix: string }>;
          };
        };
      };
      return api.electronAPI.project.create({ sdId, name, slugPrefix });
    },
    { sdId, name, slugPrefix }
  );
}

/**
 * Create a task on a desktop instance
 */
export async function createTask(
  window: Page,
  projectId: string,
  title: string
): Promise<{ id: string; title: string }> {
  return await window.evaluate(
    async ({ projectId, title }) => {
      const api = window as unknown as {
        electronAPI: {
          task: {
            create: (input: {
              projectId: string;
              title: string;
            }) => Promise<{ id: string; title: string }>;
          };
        };
      };
      return api.electronAPI.task.create({ projectId, title });
    },
    { projectId, title }
  );
}

/**
 * List tasks from a desktop instance
 */
export async function listTasks(
  window: Page,
  projectId: string,
  options: { includeDeleted?: boolean } = {}
): Promise<Array<{ id: string; title: string; deleted: boolean }>> {
  const { includeDeleted = false } = options;

  return await window.evaluate(
    async ({ projectId, includeDeleted }) => {
      const api = window as unknown as {
        electronAPI: {
          task: {
            list: (opts: {
              projectId: string;
              deleted?: boolean;
            }) => Promise<Array<{ id: string; title: string; deleted: boolean }>>;
          };
        };
      };
      // If includeDeleted, we need to query both deleted and non-deleted
      // Otherwise, use default behavior (non-deleted only)
      if (includeDeleted) {
        // Get both non-deleted and deleted tasks
        const [nonDeleted, deleted] = await Promise.all([
          api.electronAPI.task.list({ projectId }),
          api.electronAPI.task.list({ projectId, deleted: true }),
        ]);
        return [...nonDeleted, ...deleted];
      }
      return api.electronAPI.task.list({ projectId });
    },
    { projectId, includeDeleted }
  );
}

/**
 * Soft delete a task on a desktop instance
 */
export async function softDeleteTask(window: Page, taskId: string): Promise<void> {
  await window.evaluate(async (taskId) => {
    const api = window as unknown as {
      electronAPI: {
        task: { delete: (taskId: string) => Promise<void> };
      };
    };
    await api.electronAPI.task.delete(taskId);
  }, taskId);
}

/**
 * Permanently delete a task on a desktop instance
 */
export async function permanentDeleteTask(window: Page, taskId: string): Promise<void> {
  await window.evaluate(async (taskId) => {
    const api = window as unknown as {
      electronAPI: {
        task: { permanentDelete: (taskId: string) => Promise<void> };
      };
    };
    await api.electronAPI.task.permanentDelete(taskId);
  }, taskId);
}

/**
 * List deleted tasks from a desktop instance
 */
export async function listDeletedTasks(
  window: Page,
  sdId: string
): Promise<Array<{ id: string; title: string }>> {
  return await window.evaluate(async (sdId) => {
    const api = window as unknown as {
      electronAPI: {
        task: {
          list: (opts: {
            sdId: string;
            deleted: boolean;
          }) => Promise<Array<{ id: string; title: string }>>;
        };
      };
    };
    return api.electronAPI.task.list({ sdId, deleted: true });
  }, sdId);
}

/**
 * Wait for a task to appear on an instance
 */
export async function waitForTask(
  window: Page,
  projectId: string,
  taskId: string,
  options: { deleted?: boolean; timeout?: number } = {}
): Promise<boolean> {
  const { deleted = false, timeout = 30000 } = options;
  const start = Date.now();

  while (Date.now() - start < timeout) {
    // When looking for deleted tasks, we need to include deleted in the query
    const tasks = await listTasks(window, projectId, { includeDeleted: deleted });
    const task = tasks.find((t) => t.id === taskId);

    if (task) {
      if (deleted && task.deleted) return true;
      if (!deleted && !task.deleted) return true;
    }

    // Polling interval inside retry loop — no condition to wait on between checks
    await window.waitForTimeout(500);
  }

  return false;
}

/**
 * Wait for a task to disappear from an instance (permanent delete)
 */
export async function waitForTaskGone(
  window: Page,
  projectId: string,
  taskId: string,
  timeout = 30000
): Promise<boolean> {
  const start = Date.now();

  while (Date.now() - start < timeout) {
    const tasks = await listTasks(window, projectId);
    const task = tasks.find((t) => t.id === taskId);

    if (!task) return true;

    // Polling interval inside retry loop — no condition to wait on between checks
    await window.waitForTimeout(500);
  }

  return false;
}

/**
 * Trigger sync on a desktop instance
 */
export async function triggerSync(window: Page): Promise<void> {
  // The activity watcher should pick up changes automatically,
  // but we can force a check by focusing the window
  await window.bringToFront();
}

/**
 * Get the sharded task path
 */
export function getShardedTaskPath(sdPath: string, taskId: string): string {
  const first = taskId.charAt(0).toLowerCase();
  const second = taskId.charAt(1).toLowerCase();
  return join(sdPath, 'tasks', first, second, taskId);
}

/**
 * Check if task files exist on disk
 */
export function taskFilesExist(sdPath: string, taskId: string): boolean {
  const taskPath = getShardedTaskPath(sdPath, taskId);
  return existsSync(join(taskPath, 'logs'));
}

/**
 * Restart an Electron app instance, preserving user data dir.
 *
 * Closes the existing app (with race vs 5s timeout), relaunches with
 * the same user data dir and env, waits for .ProseMirror readiness.
 *
 * Returns the new { app, window } pair.
 */
export async function restartApp(
  existingApp: ElectronApplication,
  userDataDir: string,
  env: Record<string, string | undefined>
): Promise<{ app: ElectronApplication; window: Page }> {
  // Close existing app with timeout
  try {
    await Promise.race([
      existingApp.close(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Close timeout during restart')), 5000)
      ),
    ]);
  } catch (err) {
    console.log(`[Restart] Close warning: ${err}`);
  }

  // Small delay to let OS release resources
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Clear macOS saved state to prevent "unexpectedly quit" dialog
  clearMacOSSavedState();

  const mainPath = join(__dirname, '..', '..', 'dist-electron', 'main', 'index.js');

  const app = await electron.launch({
    args: [mainPath, `--user-data-dir=${userDataDir}`],
    env: {
      ...process.env,
      ...env,
    },
    timeout: 60000,
  });

  const window = await getFirstWindow(app);
  await waitForEditorReady(window);

  console.log(`[Restart] App restarted successfully`);

  return { app, window };
}
