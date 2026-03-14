/**
 * iOS<->Desktop Project Sync E2E Tests
 *
 * Tests the sync flow between desktop and iOS for project operations.
 * Projects use a non-sharded SD-level CRDT doc (one ProjectsDoc per SD),
 * stored at {SD}/projects/logs/.
 *
 * - iOS -> Desktop: iOS simulator writes project CRDT log files, desktop picks them up
 * - Desktop -> iOS: Desktop creates projects, we verify CRDT files on disk
 */

import { test, expect, type Page } from './fixtures';
import { readdir } from 'fs/promises';
import { existsSync } from 'fs';
import {
  simulateIOSCreateProject,
  getProjectLogsPath,
  loadExistingProjectsDoc,
  writeProjectsCRDTLog,
  writeActivityLogEntry,
} from './utils/ios-simulator';
import {
  getFirstSdId,
  createProject,
  updateProject,
  addProjectState,
  getProjectStates,
} from './cross-machine-sync-helpers';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

test.setTimeout(120000);

/**
 * Helper: List projects via desktop IPC
 */
async function listProjects(
  window: Page,
  sdId: string
): Promise<{ id: string; name: string; slugPrefix: string }[]> {
  return window.evaluate(async (sdId) => {
    const api = window as unknown as {
      electronAPI: {
        project: {
          list: (sdId: string) => Promise<{ id: string; name: string; slugPrefix: string }[]>;
        };
      };
    };
    return api.electronAPI.project.list(sdId);
  }, sdId);
}

test.describe('iOS -> Desktop Project Sync', () => {
  test('project created on iOS syncs to desktop', async ({ launchInstance, storageDir }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-project-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    console.log(`[Test] SD ID: ${sdId}`);

    const projectId = 'ios-project-' + Date.now().toString(36);

    // Simulate iOS creating a project
    await simulateIOSCreateProject(storageDir, sdId, {
      id: projectId,
      name: 'iOS Project',
      slugPrefix: 'IOS',
    });

    // Wait for desktop to pick up the project
    console.log('[Test] Waiting for desktop to sync project...');
    await expect(async () => {
      const projects = await listProjects(window, sdId);
      const found = projects.find((p) => p.id === projectId);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('iOS Project');
      expect(found!.slugPrefix).toBe('IOS');
    }).toPass({ timeout: 30000 });

    console.log('[Test] Project synced to desktop successfully');
  });

  test('project with custom states and types syncs to desktop', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-project-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const projectId = 'ios-custom-project-' + Date.now().toString(36);

    const customStates = [
      { id: 'backlog', name: 'Backlog', color: '#9CA3AF', isTerminal: false, order: 0 },
      { id: 'active', name: 'Active', color: '#3B82F6', isTerminal: false, order: 1 },
      { id: 'review', name: 'Review', color: '#F59E0B', isTerminal: false, order: 2 },
      { id: 'shipped', name: 'Shipped', color: '#22C55E', isTerminal: true, order: 3 },
    ];

    const customTypes = [
      { id: 'feature', name: 'Feature', icon: '✨', order: 0 },
      { id: 'bugfix', name: 'Bugfix', icon: '🐛', order: 1 },
      { id: 'chore', name: 'Chore', order: 2 },
    ];

    await simulateIOSCreateProject(storageDir, sdId, {
      id: projectId,
      name: 'Custom Project',
      slugPrefix: 'CUS',
      states: customStates,
      types: customTypes,
    });

    // Verify project appears on desktop
    await expect(async () => {
      const projects = await listProjects(window, sdId);
      const found = projects.find((p) => p.id === projectId);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('Custom Project');
    }).toPass({ timeout: 30000 });

    console.log('[Test] Project with custom states/types synced to desktop');
  });
});

test.describe('Desktop -> iOS Project Sync', () => {
  test('project created on desktop produces CRDT files for iOS', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-project-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    console.log(`[Test] SD ID: ${sdId}`);

    // Create project on desktop
    const project = await createProject(window, sdId, 'Desktop Project', 'DSK');
    console.log(`[Test] Created project: ${project.id}`);

    // Verify project CRDT log files exist
    const logsDir = getProjectLogsPath(storageDir);

    await expect(async () => {
      expect(existsSync(logsDir)).toBe(true);
      const files = await readdir(logsDir);
      const crdtFiles = files.filter((f) => f.endsWith('.crdtlog'));
      expect(crdtFiles.length).toBeGreaterThan(0);
      console.log(`[Test] Project CRDT logs: ${crdtFiles.join(', ')}`);
    }).toPass({ timeout: 10000 });

    // Verify iOS can read the project from CRDT logs
    const doc = await loadExistingProjectsDoc(storageDir, sdId);
    const projectsMap = doc.getMap('projects');
    expect(projectsMap.size).toBeGreaterThan(0);

    // Find our project
    let foundProject = false;
    projectsMap.forEach((value) => {
      const projectMap = value as Map<string, unknown>;
      if (typeof projectMap.get === 'function') {
        const metadataMap = projectMap.get('metadata') as Map<string, unknown> | undefined;
        if (metadataMap && typeof metadataMap.get === 'function') {
          if (metadataMap.get('name') === 'Desktop Project') {
            foundProject = true;
            expect(metadataMap.get('slugPrefix')).toBe('DSK');
          }
        }
      }
    });
    expect(foundProject).toBe(true);

    console.log('[Test] Desktop project CRDT files readable by iOS');
  });
});

test.describe('iOS -> Desktop Project State Sync', () => {
  test('iOS adds state to project -> desktop reflects', async ({ launchInstance, storageDir }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-project-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const projectId = 'ios-state-project-' + Date.now().toString(36);

    // iOS creates project with custom state
    await simulateIOSCreateProject(storageDir, sdId, {
      id: projectId,
      name: 'State Test Project',
      slugPrefix: 'STP',
      states: [
        { id: 'todo', name: 'To Do', color: '#9CA3AF', isTerminal: false, order: 0 },
        { id: 'doing', name: 'Doing', color: '#3B82F6', isTerminal: false, order: 1 },
        { id: 'review', name: 'In Review', color: '#F59E0B', isTerminal: false, order: 2 },
        { id: 'done', name: 'Done', color: '#22C55E', isTerminal: true, order: 3 },
      ],
    });

    // Verify project and states appear on desktop
    await expect(async () => {
      const states = await getProjectStates(window, projectId);
      expect(states.length).toBeGreaterThanOrEqual(4);
      expect(states.find((s) => s.name === 'In Review')).toBeTruthy();
    }).toPass({ timeout: 30000 });

    console.log('[Test] iOS project with custom states synced to desktop');
  });
});

test.describe('Desktop -> iOS Project CRDT Updates', () => {
  test('desktop updates project -> CRDT contains updated fields', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-project-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'CRDT Update Proj', 'CUP');

    // Wait for CRDT
    await expect(async () => {
      expect(existsSync(getProjectLogsPath(storageDir))).toBe(true);
    }).toPass({ timeout: 10000 });

    // Update project name on desktop
    await updateProject(window, project.id, { name: 'Updated CRDT Proj' });
    // No observable signal for CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify CRDT has updated name
    const doc = await loadExistingProjectsDoc(storageDir, sdId);
    const projectsMap = doc.getMap('projects');
    let foundUpdated = false;
    projectsMap.forEach((value) => {
      const projectMap = value as Map<string, unknown>;
      if (typeof projectMap.get === 'function') {
        const metadataMap = projectMap.get('metadata') as Map<string, unknown> | undefined;
        if (metadataMap && typeof metadataMap.get === 'function') {
          if (metadataMap.get('name') === 'Updated CRDT Proj') {
            foundUpdated = true;
          }
        }
      }
    });
    expect(foundUpdated).toBe(true);

    console.log('[Test] Desktop project update readable by iOS via CRDT');
  });

  test('desktop adds state -> CRDT contains new state', async ({ launchInstance, storageDir }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-project-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'State CRDT Proj', 'SCP');

    await expect(async () => {
      expect(existsSync(getProjectLogsPath(storageDir))).toBe(true);
    }).toPass({ timeout: 10000 });

    // Add a state (must provide id -- CRDT doesn't auto-generate)
    const stateId = 'blocked-' + Date.now().toString(36);
    await addProjectState(window, project.id, {
      id: stateId,
      name: 'Blocked',
      color: '#EF4444',
      isTerminal: false,
    });
    // No observable signal for CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify CRDT has the new state
    const doc = await loadExistingProjectsDoc(storageDir, sdId);
    const projectsMap = doc.getMap('projects');
    let foundBlockedState = false;
    projectsMap.forEach((value) => {
      const projectMap = value as Map<string, unknown>;
      if (typeof projectMap.get === 'function') {
        const statesArray = projectMap.get('states');
        if (
          statesArray &&
          typeof (statesArray as { toArray?: () => unknown[] }).toArray === 'function'
        ) {
          const states = (statesArray as { toArray: () => Array<Map<string, unknown>> }).toArray();
          for (const state of states) {
            if (typeof state.get === 'function' && state.get('name') === 'Blocked') {
              foundBlockedState = true;
            }
          }
        }
      }
    });
    expect(foundBlockedState).toBe(true);

    console.log('[Test] Desktop project state addition readable by iOS via CRDT');
  });
});

test.describe('Round-trip Project Sync', () => {
  test('desktop creates project, iOS reads it, iOS modifies it, desktop sees update', async ({
    launchInstance,
    storageDir,
  }) => {
    const { app, window } = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'desktop-project-test' },
    });

    await waitForEditorReady(window);

    const sdId = await getFirstSdId(window);

    // Desktop creates project
    const project = await createProject(window, sdId, 'Original Project', 'OPR');
    console.log(`[Test] Desktop created project: ${project.id}`);

    // Wait for CRDT files
    await expect(async () => {
      const logsDir = getProjectLogsPath(storageDir);
      expect(existsSync(logsDir)).toBe(true);
    }).toPass({ timeout: 10000 });

    // iOS reads the project and modifies it
    const doc = await loadExistingProjectsDoc(storageDir, sdId);
    const projectsMap = doc.getMap('projects');

    // Find and modify the project name
    projectsMap.forEach((value) => {
      const projectMap = value as Map<string, unknown>;
      if (typeof projectMap.get === 'function') {
        const metadataMap = projectMap.get('metadata') as Map<string, unknown> | undefined;
        if (
          metadataMap &&
          typeof metadataMap.set === 'function' &&
          metadataMap.get('name') === 'Original Project'
        ) {
          metadataMap.set('name', 'iOS Modified Project');
          metadataMap.set('modified', Date.now());
        }
      }
    });

    await writeProjectsCRDTLog(storageDir, doc, 100);
    await writeActivityLogEntry(storageDir, 'project', project.id, 100);

    // Wait for desktop to see the modification
    console.log('[Test] Waiting for desktop to sync iOS project update...');
    await expect(async () => {
      const projects = await listProjects(window, sdId);
      const found = projects.find((p) => p.id === project.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('iOS Modified Project');
    }).toPass({ timeout: 30000 });

    console.log('[Test] Round-trip project update synced successfully');
  });
});
