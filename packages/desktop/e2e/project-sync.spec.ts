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

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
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

// ==================== Cross-Instance Per-Field Sync ====================

test.describe.serial('project cross-instance field sync', () => {
  test.setTimeout(300000);

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-proj-sync-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-ps-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-ps-u2-${testId}-`));

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'proj-sync-01',
      },
      timeout: 120000,
    });
    instance1.on('console', (msg) => console.log('[I1]:', msg.text()));

    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'proj-sync-02',
      },
      timeout: 120000,
    });
    instance2.on('console', (msg) => console.log('[I2]:', msg.text()));

    window1 = await instance1.firstWindow({ timeout: 120000 });
    window1.on('console', (msg) => console.log('[I1 R]:', msg.text()));
    window2 = await instance2.firstWindow({ timeout: 120000 });
    window2.on('console', (msg) => console.log('[I2 R]:', msg.text()));

    await waitForEditorReady(window1, { timeout: 30000 });
    await waitForEditorReady(window2, { timeout: 30000 });
    // File watcher initialization — no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await window2.waitForTimeout(CRDT_SYNC_BARRIER);
  });

  test.afterEach(async () => {
    const closeWithTimeout = async (inst: ElectronApplication | undefined) => {
      if (!inst) return;
      try {
        await Promise.race([
          inst.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
        ]);
      } catch {
        /* ignore */
      }
    };
    await closeWithTimeout(instance1);
    await closeWithTimeout(instance2);
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir1, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir2, { recursive: true, force: true }).catch(() => {});
  });

  test('name: create project on A → appears on B', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Cross Proj', 'CRP');

    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      const found = projects.find((p) => p.id === project.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('Cross Proj');
    }).toPass({ timeout: 30000 });

    console.log('[Proj Sync] create synced to B');
  });

  test('name: rename on A → B sees new name', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Old Proj Name', 'OPN');

    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    await updateProject(window1, project.id, { name: 'New Proj Name' });

    await expect(async () => {
      const p = await getProject(window2, project.id);
      expect(p).toBeTruthy();
      expect(p!.name).toBe('New Proj Name');
    }).toPass({ timeout: 30000 });

    console.log('[Proj Sync] rename synced to B');
  });

  test('defaultFolderId: change default folder on A → B reflects', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Folder Proj', 'FPJ');

    // Wait for project to sync to instance 2 before creating folder
    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    const folder = await createFolder(window1, sdId, 'Default Folder');

    // Wait for folder activity log to flush before writing project update,
    // otherwise the project CRDT write can race with folder watcher events on B
    // eslint-disable-next-line playwright/no-wait-for-timeout -- cross-instance file watcher poll; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);

    await updateProject(window1, project.id, { defaultFolderId: folder.id });

    // Wait for project activity log to flush before checking B
    // eslint-disable-next-line playwright/no-wait-for-timeout -- cross-instance file watcher poll; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);

    await expect(async () => {
      await triggerSync(window2);
      const p = await getProject(window2, project.id);
      expect(p).toBeTruthy();
      expect(p!.defaultFolderId).toBe(folder.id);
    }).toPass({ timeout: 60000 });

    console.log('[Proj Sync] defaultFolderId synced to B');
  });

  test('deleted: delete project on A → disappears from B', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Delete Proj', 'DPJ');

    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    await deleteProject(window1, project.id);

    await expect(async () => {
      const p = await getProject(window2, project.id);
      expect(!p || p.deleted).toBe(true);
    }).toPass({ timeout: 30000 });

    console.log('[Proj Sync] delete synced to B');
  });

  test('restore: restore project on A → reappears on B', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Restore Proj', 'RPJ');

    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    await deleteProject(window1, project.id);
    await restoreProject(window1, project.id);

    await expect(async () => {
      const p = await getProject(window2, project.id);
      expect(p).toBeTruthy();
      expect(p!.deleted).toBe(false);
    }).toPass({ timeout: 30000 });

    console.log('[Proj Sync] restore synced to B');
  });

  test('purge: purge project on A → gone from B', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Purge Proj', 'PPJ');

    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    await deleteProject(window1, project.id);
    await purgeProject(window1, project.id);

    await expect(async () => {
      const p = await getProject(window2, project.id);
      expect(!p || p.purged).toBe(true);
    }).toPass({ timeout: 30000 });

    console.log('[Proj Sync] purge synced to B');
  });

  test('window: open project window on B → closes automatically when project deleted on A', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Window Close Proj', 'WCP');

    // Wait for the project to sync to Instance B
    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Open a project window on Instance B
    const baseWindowCount = instance2.windows().length;
    await window2.evaluate(async (projectId: string) => {
      const api = window as any;
      await api.electronAPI.project.openWindow(projectId);
    }, project.id);

    // Verify the project window opened on Instance B
    await expect(async () => {
      expect(instance2.windows().length).toBeGreaterThan(baseWindowCount);
    }).toPass({ timeout: 10000 });

    console.log('[Proj Sync] project window opened on B');

    // Delete the project on Instance A
    await deleteProject(window1, project.id);

    // Verify the project window on Instance B closes
    await expect(async () => {
      expect(instance2.windows().length).toBe(baseWindowCount);
    }).toPass({ timeout: 30000 });

    console.log('[Proj Sync] project window closed on B after remote deletion from A');
  });
});

// ==================== Cross-Instance State Sync ====================

test.describe.serial('project state cross-instance sync', () => {
  test.setTimeout(300000);

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-proj-state-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-pst-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-pst-u2-${testId}-`));

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'proj-state-01',
      },
      timeout: 120000,
    });
    instance1.on('console', (msg) => console.log('[I1]:', msg.text()));

    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'proj-state-02',
      },
      timeout: 120000,
    });
    instance2.on('console', (msg) => console.log('[I2]:', msg.text()));

    window1 = await instance1.firstWindow({ timeout: 120000 });
    window1.on('console', (msg) => console.log('[I1 R]:', msg.text()));
    window2 = await instance2.firstWindow({ timeout: 120000 });
    window2.on('console', (msg) => console.log('[I2 R]:', msg.text()));

    await waitForEditorReady(window1, { timeout: 30000 });
    await waitForEditorReady(window2, { timeout: 30000 });
    // File watcher initialization — no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await window2.waitForTimeout(CRDT_SYNC_BARRIER);
  });

  test.afterEach(async () => {
    const closeWithTimeout = async (inst: ElectronApplication | undefined) => {
      if (!inst) return;
      try {
        await Promise.race([
          inst.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
        ]);
      } catch {
        /* ignore */
      }
    };
    await closeWithTimeout(instance1);
    await closeWithTimeout(instance2);
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir1, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir2, { recursive: true, force: true }).catch(() => {});
  });

  test('add state on A → B project shows new state', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'State Proj', 'STP');

    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    await addProjectState(window1, project.id, {
      id: 'testing-' + Date.now().toString(36),
      name: 'Testing',
      color: '#FF5733',
      isTerminal: false,
    });

    await expect(async () => {
      const states = await getProjectStates(window2, project.id);
      expect(states.find((s) => s.name === 'Testing')).toBeTruthy();
    }).toPass({ timeout: 30000 });

    console.log('[Proj State] add state synced to B');
  });

  test('update state name on A → B reflects new name', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'State Name', 'STN');

    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Get initial states to find the first one
    const states = await getProjectStates(window1, project.id);
    expect(states.length).toBeGreaterThan(0);
    const firstState = states[0]!;

    await updateProjectState(window1, project.id, firstState.id, {
      name: 'Renamed State',
    });

    await expect(async () => {
      const s = await getProjectStates(window2, project.id);
      expect(s.find((st) => st.id === firstState.id && st.name === 'Renamed State')).toBeTruthy();
    }).toPass({ timeout: 30000 });

    console.log('[Proj State] update state name synced to B');
  });

  test('remove state on A → B no longer shows state', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Remove State', 'RMS');

    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Add a state, wait for sync, then remove it
    const addResult = await addProjectState(window1, project.id, {
      id: 'temporary-' + Date.now().toString(36),
      name: 'Temporary',
      color: '#333333',
      isTerminal: false,
    });

    await expect(async () => {
      const states = await getProjectStates(window2, project.id);
      expect(states.find((s) => s.name === 'Temporary')).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Find the state ID
    const states = await getProjectStates(window1, project.id);
    const tempState = states.find((s) => s.name === 'Temporary');
    expect(tempState).toBeTruthy();

    await removeProjectState(window1, project.id, tempState!.id);

    await expect(async () => {
      const s = await getProjectStates(window2, project.id);
      expect(s.find((st) => st.name === 'Temporary')).toBeUndefined();
    }).toPass({ timeout: 30000 });

    console.log('[Proj State] remove state synced to B');
  });
});

// ==================== Cross-Instance Type Sync ====================

test.describe.serial('project type cross-instance sync', () => {
  test.setTimeout(300000);

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-proj-type-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-pty-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-pty-u2-${testId}-`));

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'proj-type-01',
      },
      timeout: 120000,
    });
    instance1.on('console', (msg) => console.log('[I1]:', msg.text()));

    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'proj-type-02',
      },
      timeout: 120000,
    });
    instance2.on('console', (msg) => console.log('[I2]:', msg.text()));

    window1 = await instance1.firstWindow({ timeout: 120000 });
    window1.on('console', (msg) => console.log('[I1 R]:', msg.text()));
    window2 = await instance2.firstWindow({ timeout: 120000 });
    window2.on('console', (msg) => console.log('[I2 R]:', msg.text()));

    await waitForEditorReady(window1, { timeout: 30000 });
    await waitForEditorReady(window2, { timeout: 30000 });
    // File watcher initialization — no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await window2.waitForTimeout(CRDT_SYNC_BARRIER);
  });

  test.afterEach(async () => {
    const closeWithTimeout = async (inst: ElectronApplication | undefined) => {
      if (!inst) return;
      try {
        await Promise.race([
          inst.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
        ]);
      } catch {
        /* ignore */
      }
    };
    await closeWithTimeout(instance1);
    await closeWithTimeout(instance2);
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir1, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir2, { recursive: true, force: true }).catch(() => {});
  });

  test('add type on A → B project shows new type', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Type Proj', 'TPJ');

    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    await addProjectType(window1, project.id, {
      id: 'epic-' + Date.now().toString(36),
      name: 'Epic',
      icon: '🏔️',
    });

    await expect(async () => {
      const types = await getProjectTypes(window2, project.id);
      expect(types.find((t) => t.name === 'Epic')).toBeTruthy();
    }).toPass({ timeout: 30000 });

    console.log('[Proj Type] add type synced to B');
  });

  test('update type name on A → B reflects new name', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Type Name', 'TPN');

    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    const types = await getProjectTypes(window1, project.id);
    expect(types.length).toBeGreaterThan(0);
    const firstType = types[0]!;

    await updateProjectType(window1, project.id, firstType.id, {
      name: 'Renamed Type',
    });

    await expect(async () => {
      const t = await getProjectTypes(window2, project.id);
      expect(t.find((ty) => ty.id === firstType.id && ty.name === 'Renamed Type')).toBeTruthy();
    }).toPass({ timeout: 30000 });

    console.log('[Proj Type] update type name synced to B');
  });

  test('remove type on A → B no longer shows type', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Remove Type', 'RMT');

    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    await addProjectType(window1, project.id, {
      id: 'temp-type-' + Date.now().toString(36),
      name: 'Temp Type',
      icon: '🔥',
    });

    await expect(async () => {
      const types = await getProjectTypes(window2, project.id);
      expect(types.find((t) => t.name === 'Temp Type')).toBeTruthy();
    }).toPass({ timeout: 30000 });

    const types = await getProjectTypes(window1, project.id);
    const tempType = types.find((t) => t.name === 'Temp Type');
    expect(tempType).toBeTruthy();

    await removeProjectType(window1, project.id, tempType!.id);

    await expect(async () => {
      const t = await getProjectTypes(window2, project.id);
      expect(t.find((ty) => ty.name === 'Temp Type')).toBeUndefined();
    }).toPass({ timeout: 30000 });

    console.log('[Proj Type] remove type synced to B');
  });
});

// ==================== Restart Persistence ====================

test.describe.serial('project restart persistence', () => {
  test.setTimeout(300000);

  let app: ElectronApplication;
  let win: Page;
  let sharedStorageDir: string;
  let userDataDir: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  const launchEnv = () => ({
    NODE_ENV: 'test',
    TEST_STORAGE_DIR: sharedStorageDir,
    INSTANCE_ID: 'proj-restart-test',
  });

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-proj-restart-${testId}-`));
    userDataDir = await mkdtemp(join(tmpdir(), `notecove-pr-user-${testId}-`));

    app = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir}`],
      env: { ...process.env, ...launchEnv() },
      timeout: 120000,
    });
    app.on('console', (msg) => console.log('[App]:', msg.text()));
    win = await app.firstWindow({ timeout: 120000 });
    win.on('console', (msg) => console.log('[R]:', msg.text()));
    await waitForEditorReady(win, { timeout: 30000 });
  });

  test.afterEach(async () => {
    try {
      await Promise.race([
        app.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
      ]);
    } catch {
      /* ignore */
    }
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  });

  test('create project → restart → project in list', async () => {
    const sdId = await getFirstSdId(win);
    const project = await createProject(win, sdId, 'Persist Proj', 'PPR');

    const restarted = await restartApp(app, userDataDir, launchEnv());
    app = restarted.app;
    win = restarted.window;

    const projects = await listProjects(win, sdId);
    expect(projects.find((p) => p.id === project.id)).toBeTruthy();

    console.log('[Proj Restart] project persists after restart');
  });

  test('create with custom states/types → restart → preserved', async () => {
    const sdId = await getFirstSdId(win);
    const project = await createProject(win, sdId, 'Custom Persist', 'CPR');

    await addProjectState(win, project.id, {
      id: 'qa-' + Date.now().toString(36),
      name: 'QA',
      color: '#9933FF',
      isTerminal: false,
    });
    await addProjectType(win, project.id, {
      id: 'story-' + Date.now().toString(36),
      name: 'Story',
      icon: '📖',
    });

    const restarted = await restartApp(app, userDataDir, launchEnv());
    app = restarted.app;
    win = restarted.window;

    const states = await getProjectStates(win, project.id);
    expect(states.find((s) => s.name === 'QA')).toBeTruthy();

    const types = await getProjectTypes(win, project.id);
    expect(types.find((t) => t.name === 'Story')).toBeTruthy();

    console.log('[Proj Restart] custom states/types persist after restart');
  });

  test('delete project → restart → not in list', async () => {
    const sdId = await getFirstSdId(win);
    const project = await createProject(win, sdId, 'Delete Persist', 'DPR');
    await deleteProject(win, project.id);

    const restarted = await restartApp(app, userDataDir, launchEnv());
    app = restarted.app;
    win = restarted.window;

    const p = await getProject(win, project.id);
    expect(!p || p.deleted).toBe(true);

    console.log('[Proj Restart] deleted project stays gone after restart');
  });
});
