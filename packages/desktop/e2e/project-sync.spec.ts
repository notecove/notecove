/**
 * Project Sync E2E Tests
 *
 * Tests project sync across multiple desktop instances.
 * Projects use a singleton CRDT doc per SD at {SD}/projects/logs/.
 *
 * - Cross-instance CRUD per field (name, description, defaultFolderId, deleted, purged)
 * - Cross-instance state and type sync
 * - Restart persistence
 */

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import { join } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  createProject,
  getProject,
  updateProject,
  deleteProject,
  restoreProject,
  purgeProject,
  listProjects,
  addProjectState,
  updateProjectState,
  removeProjectState,
  reorderProjectStates,
  getProjectStates,
  addProjectType,
  updateProjectType,
  removeProjectType,
  reorderProjectTypes,
  getProjectTypes,
  createFolder,
} from './cross-machine-sync-helpers';
import { restartApp, triggerSync } from './utils/multi-instance-helpers';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';

// Helper to launch two instances sharing one SD
async function launchPair(
  launchInstance: (
    opts?: import('./fixtures').LaunchInstanceOptions
  ) => Promise<import('./fixtures').ElectronInstance>,
  sharedStorageDir: string,
  prefix: string
) {
  const inst1 = await launchInstance({
    name: `${prefix}-01`,
    storageDir: sharedStorageDir,
  });
  const inst2 = await launchInstance({
    name: `${prefix}-02`,
    storageDir: sharedStorageDir,
  });

  await waitForEditorReady(inst1.window, { timeout: 30000 });
  await waitForEditorReady(inst2.window, { timeout: 30000 });
  // File watcher initialization -- no observable signal
  await inst1.window.waitForTimeout(CRDT_SYNC_BARRIER);
  await inst2.window.waitForTimeout(CRDT_SYNC_BARRIER);

  return { inst1, inst2 };
}

// ==================== Cross-Instance Per-Field Sync ====================

test.describe.serial('project cross-instance field sync', () => {
  test.setTimeout(300000);

  test('name: create project on A -> appears on B', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-sync-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-sync');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Cross Proj', 'CRP');

      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        const found = projects.find((p) => p.id === project.id);
        expect(found).toBeTruthy();
        expect(found!.name).toBe('Cross Proj');
      }).toPass({ timeout: 30000 });

      console.log('[Proj Sync] create synced to B');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('name: rename on A -> B sees new name', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-sync-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-sync');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Old Proj Name', 'OPN');

      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        expect(projects.find((p) => p.id === project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateProject(inst1.window, project.id, { name: 'New Proj Name' });

      await expect(async () => {
        const p = await getProject(inst2.window, project.id);
        expect(p).toBeTruthy();
        expect(p!.name).toBe('New Proj Name');
      }).toPass({ timeout: 30000 });

      console.log('[Proj Sync] rename synced to B');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('defaultFolderId: change default folder on A -> B reflects', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-sync-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-sync');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Folder Proj', 'FPJ');

      // Wait for project to sync to instance 2 before creating folder
      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        expect(projects.find((p) => p.id === project.id)).toBeTruthy();
      }).toPass({ timeout: 60000 });

      const folder = await createFolder(inst1.window, sdId, 'Default Folder');

      // Wait for folder activity log to flush before writing project update,
      // otherwise the project CRDT write can race with folder watcher events on B
      // eslint-disable-next-line playwright/no-wait-for-timeout -- cross-instance file watcher poll; no observable signal
      await inst1.window.waitForTimeout(CRDT_SYNC_BARRIER);

      await updateProject(inst1.window, project.id, { defaultFolderId: folder.id });

      // Wait for project activity log to flush before checking B
      // eslint-disable-next-line playwright/no-wait-for-timeout -- cross-instance file watcher poll; no observable signal
      await inst1.window.waitForTimeout(CRDT_SYNC_BARRIER);

      await expect(async () => {
        await triggerSync(inst2.window);
        const p = await getProject(inst2.window, project.id);
        expect(p).toBeTruthy();
        expect(p!.defaultFolderId).toBe(folder.id);
      }).toPass({ timeout: 60000 });

      console.log('[Proj Sync] defaultFolderId synced to B');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('deleted: delete project on A -> disappears from B', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-sync-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-sync');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Delete Proj', 'DPJ');

      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        expect(projects.find((p) => p.id === project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await deleteProject(inst1.window, project.id);

      await expect(async () => {
        const p = await getProject(inst2.window, project.id);
        expect(!p || p.deleted).toBe(true);
      }).toPass({ timeout: 30000 });

      console.log('[Proj Sync] delete synced to B');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('restore: restore project on A -> reappears on B', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-sync-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-sync');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Restore Proj', 'RPJ');

      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        expect(projects.find((p) => p.id === project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await deleteProject(inst1.window, project.id);
      await restoreProject(inst1.window, project.id);

      await expect(async () => {
        const p = await getProject(inst2.window, project.id);
        expect(p).toBeTruthy();
        expect(p!.deleted).toBe(false);
      }).toPass({ timeout: 30000 });

      console.log('[Proj Sync] restore synced to B');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('purge: purge project on A -> gone from B', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-sync-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-sync');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Purge Proj', 'PPJ');

      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        expect(projects.find((p) => p.id === project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await deleteProject(inst1.window, project.id);
      await purgeProject(inst1.window, project.id);

      await expect(async () => {
        const p = await getProject(inst2.window, project.id);
        expect(!p || p.purged).toBe(true);
      }).toPass({ timeout: 30000 });

      console.log('[Proj Sync] purge synced to B');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('window: open project window on B -> closes automatically when project deleted on A', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-sync-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-sync');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Window Close Proj', 'WCP');

      // Wait for the project to sync to Instance B
      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        expect(projects.find((p) => p.id === project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      // Open a project window on Instance B
      const baseWindowCount = inst2.app.windows().length;
      await inst2.window.evaluate(async (projectId: string) => {
        const api = window as any;
        await api.electronAPI.project.openWindow(projectId);
      }, project.id);

      // Verify the project window opened on Instance B
      await expect(async () => {
        expect(inst2.app.windows().length).toBeGreaterThan(baseWindowCount);
      }).toPass({ timeout: 10000 });

      console.log('[Proj Sync] project window opened on B');

      // Delete the project on Instance A
      await deleteProject(inst1.window, project.id);

      // Verify the project window on Instance B closes
      await expect(async () => {
        expect(inst2.app.windows().length).toBe(baseWindowCount);
      }).toPass({ timeout: 30000 });

      console.log('[Proj Sync] project window closed on B after remote deletion from A');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });
});

// ==================== Cross-Instance State Sync ====================

test.describe.serial('project state cross-instance sync', () => {
  test.setTimeout(300000);

  test('add state on A -> B project shows new state', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-state-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-state');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'State Proj', 'STP');

      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        expect(projects.find((p) => p.id === project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await addProjectState(inst1.window, project.id, {
        id: 'testing-' + Date.now().toString(36),
        name: 'Testing',
        color: '#FF5733',
        isTerminal: false,
      });

      await expect(async () => {
        const states = await getProjectStates(inst2.window, project.id);
        expect(states.find((s) => s.name === 'Testing')).toBeTruthy();
      }).toPass({ timeout: 30000 });

      console.log('[Proj State] add state synced to B');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('update state name on A -> B reflects new name', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-state-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-state');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'State Name', 'STN');

      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        expect(projects.find((p) => p.id === project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      // Get initial states to find the first one
      const states = await getProjectStates(inst1.window, project.id);
      expect(states.length).toBeGreaterThan(0);
      const firstState = states[0]!;

      await updateProjectState(inst1.window, project.id, firstState.id, {
        name: 'Renamed State',
      });

      await expect(async () => {
        const s = await getProjectStates(inst2.window, project.id);
        expect(s.find((st) => st.id === firstState.id && st.name === 'Renamed State')).toBeTruthy();
      }).toPass({ timeout: 30000 });

      console.log('[Proj State] update state name synced to B');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('remove state on A -> B no longer shows state', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-state-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-state');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Remove State', 'RMS');

      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        expect(projects.find((p) => p.id === project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      // Add a state, wait for sync, then remove it
      const addResult = await addProjectState(inst1.window, project.id, {
        id: 'temporary-' + Date.now().toString(36),
        name: 'Temporary',
        color: '#333333',
        isTerminal: false,
      });

      await expect(async () => {
        const states = await getProjectStates(inst2.window, project.id);
        expect(states.find((s) => s.name === 'Temporary')).toBeTruthy();
      }).toPass({ timeout: 30000 });

      // Find the state ID
      const states = await getProjectStates(inst1.window, project.id);
      const tempState = states.find((s) => s.name === 'Temporary');
      expect(tempState).toBeTruthy();

      await removeProjectState(inst1.window, project.id, tempState!.id);

      await expect(async () => {
        const s = await getProjectStates(inst2.window, project.id);
        expect(s.find((st) => st.name === 'Temporary')).toBeUndefined();
      }).toPass({ timeout: 30000 });

      console.log('[Proj State] remove state synced to B');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });
});

// ==================== Cross-Instance Type Sync ====================

test.describe.serial('project type cross-instance sync', () => {
  test.setTimeout(300000);

  test('add type on A -> B project shows new type', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-type-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-type');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Type Proj', 'TPJ');

      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        expect(projects.find((p) => p.id === project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await addProjectType(inst1.window, project.id, {
        id: 'epic-' + Date.now().toString(36),
        name: 'Epic',
        icon: '🏔️',
      });

      await expect(async () => {
        const types = await getProjectTypes(inst2.window, project.id);
        expect(types.find((t) => t.name === 'Epic')).toBeTruthy();
      }).toPass({ timeout: 30000 });

      console.log('[Proj Type] add type synced to B');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('update type name on A -> B reflects new name', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-type-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-type');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Type Name', 'TPN');

      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        expect(projects.find((p) => p.id === project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      const types = await getProjectTypes(inst1.window, project.id);
      expect(types.length).toBeGreaterThan(0);
      const firstType = types[0]!;

      await updateProjectType(inst1.window, project.id, firstType.id, {
        name: 'Renamed Type',
      });

      await expect(async () => {
        const t = await getProjectTypes(inst2.window, project.id);
        expect(t.find((ty) => ty.id === firstType.id && ty.name === 'Renamed Type')).toBeTruthy();
      }).toPass({ timeout: 30000 });

      console.log('[Proj Type] update type name synced to B');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('remove type on A -> B no longer shows type', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-type-'));
    try {
      const { inst1, inst2 } = await launchPair(launchInstance, sharedStorageDir, 'proj-type');
      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Remove Type', 'RMT');

      await expect(async () => {
        const projects = await listProjects(inst2.window, sdId);
        expect(projects.find((p) => p.id === project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await addProjectType(inst1.window, project.id, {
        id: 'temp-type-' + Date.now().toString(36),
        name: 'Temp Type',
        icon: '🔥',
      });

      await expect(async () => {
        const types = await getProjectTypes(inst2.window, project.id);
        expect(types.find((t) => t.name === 'Temp Type')).toBeTruthy();
      }).toPass({ timeout: 30000 });

      const types = await getProjectTypes(inst1.window, project.id);
      const tempType = types.find((t) => t.name === 'Temp Type');
      expect(tempType).toBeTruthy();

      await removeProjectType(inst1.window, project.id, tempType!.id);

      await expect(async () => {
        const t = await getProjectTypes(inst2.window, project.id);
        expect(t.find((ty) => ty.name === 'Temp Type')).toBeUndefined();
      }).toPass({ timeout: 30000 });

      console.log('[Proj Type] remove type synced to B');
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });
});

// ==================== Restart Persistence ====================

test.describe.serial('project restart persistence', () => {
  test.setTimeout(300000);

  test('create project -> restart -> project in list', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-restart-'));
    try {
      const inst = await launchInstance({
        name: 'proj-restart-test',
        storageDir: sharedStorageDir,
        env: { INSTANCE_ID: 'proj-restart-test' },
      });
      await waitForEditorReady(inst.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst.window);
      const project = await createProject(inst.window, sdId, 'Persist Proj', 'PPR');

      const launchEnv = {
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'proj-restart-test',
      };

      const restarted = await restartApp(inst.app, inst.userDataDir, launchEnv);

      const projects = await listProjects(restarted.window, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();

      console.log('[Proj Restart] project persists after restart');

      // Close restarted app
      await restarted.app.close().catch(() => {});
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('create with custom states/types -> restart -> preserved', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-restart-'));
    try {
      const inst = await launchInstance({
        name: 'proj-restart-test',
        storageDir: sharedStorageDir,
        env: { INSTANCE_ID: 'proj-restart-test' },
      });
      await waitForEditorReady(inst.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst.window);
      const project = await createProject(inst.window, sdId, 'Custom Persist', 'CPR');

      await addProjectState(inst.window, project.id, {
        id: 'qa-' + Date.now().toString(36),
        name: 'QA',
        color: '#9933FF',
        isTerminal: false,
      });
      await addProjectType(inst.window, project.id, {
        id: 'story-' + Date.now().toString(36),
        name: 'Story',
        icon: '📖',
      });

      const launchEnv = {
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'proj-restart-test',
      };

      const restarted = await restartApp(inst.app, inst.userDataDir, launchEnv);

      const states = await getProjectStates(restarted.window, project.id);
      expect(states.find((s) => s.name === 'QA')).toBeTruthy();

      const types = await getProjectTypes(restarted.window, project.id);
      expect(types.find((t) => t.name === 'Story')).toBeTruthy();

      console.log('[Proj Restart] custom states/types persist after restart');

      await restarted.app.close().catch(() => {});
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('delete project -> restart -> not in list', async ({ launchInstance }) => {
    const sharedStorageDir = await mkdtemp(join(tmpdir(), 'notecove-proj-restart-'));
    try {
      const inst = await launchInstance({
        name: 'proj-restart-test',
        storageDir: sharedStorageDir,
        env: { INSTANCE_ID: 'proj-restart-test' },
      });
      await waitForEditorReady(inst.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst.window);
      const project = await createProject(inst.window, sdId, 'Delete Persist', 'DPR');
      await deleteProject(inst.window, project.id);

      const launchEnv = {
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'proj-restart-test',
      };

      const restarted = await restartApp(inst.app, inst.userDataDir, launchEnv);

      const p = await getProject(restarted.window, project.id);
      expect(!p || p.deleted).toBe(true);

      console.log('[Proj Restart] deleted project stays gone after restart');

      await restarted.app.close().catch(() => {});
    } finally {
      await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    }
  });
});
