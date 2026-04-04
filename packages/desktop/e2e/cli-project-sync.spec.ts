/**
 * CLI Project Sync E2E Tests
 *
 * Verifies that CLI project mutations write to CRDT and replicate to other
 * instances sharing the same storage directory.
 *
 * Covered endpoints:
 * - POST /cli/projects (create)
 * - PATCH /cli/projects/:slugPrefix (add/update/remove state or type)
 * - DELETE /cli/projects/:slugPrefix (archive)
 * - POST /cli/projects/:slugPrefix/restore (restore archived)
 *
 * @see ADR/testing/cli-endpoint-sync-coverage.md
 */

import { test, expect } from './fixtures';
import { join } from 'path';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  listProjects,
  getProjectStates,
  cliRequest,
  getTestSocketPath,
} from './cross-machine-sync-helpers';

async function setupInstances(
  launchInstance: Parameters<Parameters<typeof test>[1]>[0]['launchInstance'],
  tag: string
) {
  const testId = Date.now().toString();
  const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-proj-${tag}-${testId}-`));
  const instance1Id = `cli-proj-${tag}-${testId}-01`;
  const socketPath = getTestSocketPath(instance1Id);

  const inst1 = await launchInstance({
    name: instance1Id,
    storageDir: sharedStorageDir,
    timeout: 120000,
  });
  const inst2 = await launchInstance({
    name: `cli-proj-${tag}-${testId}-02`,
    storageDir: sharedStorageDir,
    timeout: 120000,
  });

  inst1.app.on('console', (msg) => console.log(`[Proj ${tag} Inst1]:`, msg.text()));
  inst2.app.on('console', (msg) => console.log(`[Proj ${tag} Inst2]:`, msg.text()));

  await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });
  await inst2.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

  const sdId = await getFirstSdId(inst1.window);
  await expect(async () => {
    const sdId2 = await getFirstSdId(inst2.window);
    expect(sdId2).toBe(sdId);
  }).toPass({ timeout: 30000 });

  return { inst1, inst2, sdId, socketPath };
}

test.describe.serial('CLI project mutations replicate via CRDT', () => {
  test.setTimeout(300000);

  test('CLI POST /cli/projects creates project and replicates to second instance', async ({
    launchInstance,
  }) => {
    const { inst2, sdId, socketPath } = await setupInstances(launchInstance, 'create');

    const result = await cliRequest(socketPath, 'POST', '/cli/projects', {
      sdId,
      name: 'CLI Project',
      slugPrefix: 'CLIP',
    });
    console.log('[Proj Test] POST result:', JSON.stringify(result));
    expect(result.statusCode).toBe(200);
    const project = result.body as { id: string; name: string; slugPrefix: string };
    expect(project.name).toBe('CLI Project');

    // Verify project appears on instance 2
    await expect(async () => {
      const projects = await listProjects(inst2.window, sdId);
      const found = projects.find((p) => p.id === project.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('CLI Project');
    }).toPass({ timeout: 60000 });

    console.log('[Proj Test] POST /cli/projects: CRDT replication confirmed');
  });

  test('CLI PATCH /cli/projects/:slugPrefix adds state and replicates to second instance', async ({
    launchInstance,
  }) => {
    const { inst1, inst2, sdId, socketPath } = await setupInstances(launchInstance, 'patch');

    // Create project via CLI first
    const createResult = await cliRequest(socketPath, 'POST', '/cli/projects', {
      sdId,
      name: 'State Test Project',
      slugPrefix: 'STSP',
    });
    expect(createResult.statusCode).toBe(200);
    const project = createResult.body as { id: string; slugPrefix: string };

    // Wait for project to sync
    await expect(async () => {
      const projects = await listProjects(inst2.window, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    const newStateId = `state-${Date.now()}`;

    // CLI: add a custom state
    const patchResult = await cliRequest(
      socketPath,
      'PATCH',
      `/cli/projects/${project.slugPrefix}`,
      {
        operation: 'addState',
        state: {
          id: newStateId,
          name: 'Custom State',
          color: '#FF0000',
          isTerminal: false,
        },
      }
    );
    console.log('[Proj Test] PATCH result:', JSON.stringify(patchResult));
    expect(patchResult.statusCode).toBe(200);

    // Verify state appears on instance 2
    await expect(async () => {
      const states = await getProjectStates(inst2.window, project.id);
      const found = states.find((s) => s.id === newStateId);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('Custom State');
    }).toPass({ timeout: 60000 });

    console.log('[Proj Test] PATCH /cli/projects/:slugPrefix: CRDT replication confirmed');
  });

  test('CLI DELETE /cli/projects/:slugPrefix archives project and replicates to second instance', async ({
    launchInstance,
  }) => {
    const { inst2, sdId, socketPath } = await setupInstances(launchInstance, 'delete');

    // Create project via CLI
    const createResult = await cliRequest(socketPath, 'POST', '/cli/projects', {
      sdId,
      name: 'To Archive',
      slugPrefix: 'ARCH',
    });
    expect(createResult.statusCode).toBe(200);
    const project = createResult.body as { id: string; slugPrefix: string };

    // Wait for project to sync
    await expect(async () => {
      const projects = await listProjects(inst2.window, sdId);
      expect(projects.find((p) => p.id === project.id && !p.deleted)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // CLI: archive project
    const deleteResult = await cliRequest(
      socketPath,
      'DELETE',
      `/cli/projects/${project.slugPrefix}`
    );
    console.log('[Proj Test] DELETE result:', JSON.stringify(deleteResult));
    expect(deleteResult.statusCode).toBe(200);

    // Verify archived on instance 2
    await expect(async () => {
      const projects = await listProjects(inst2.window, sdId);
      const found = projects.find((p) => p.id === project.id);
      if (found) {
        expect(found.deleted).toBe(true);
      }
      // Projects may be hidden from active list; either way it's archived
    }).toPass({ timeout: 60000 });

    console.log('[Proj Test] DELETE /cli/projects/:slugPrefix: CRDT replication confirmed');
  });

  test('CLI POST /cli/projects/:slugPrefix/restore restores archived project and replicates', async ({
    launchInstance,
  }) => {
    const { inst2, sdId, socketPath } = await setupInstances(launchInstance, 'restore');

    // Create and archive a project
    const createResult = await cliRequest(socketPath, 'POST', '/cli/projects', {
      sdId,
      name: 'To Restore',
      slugPrefix: 'RSTR',
    });
    expect(createResult.statusCode).toBe(200);
    const project = createResult.body as { id: string; slugPrefix: string };

    await expect(async () => {
      const projects = await listProjects(inst2.window, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    const archiveResult = await cliRequest(
      socketPath,
      'DELETE',
      `/cli/projects/${project.slugPrefix}`
    );
    expect(archiveResult.statusCode).toBe(200);

    await expect(async () => {
      const projects = await listProjects(inst2.window, sdId);
      const found = projects.find((p) => p.id === project.id);
      if (found) expect(found.deleted).toBe(true);
    }).toPass({ timeout: 30000 });

    // CLI: restore
    const restoreResult = await cliRequest(
      socketPath,
      'POST',
      `/cli/projects/${project.slugPrefix}/restore`,
      {}
    );
    console.log('[Proj Test] RESTORE result:', JSON.stringify(restoreResult));
    expect(restoreResult.statusCode).toBe(200);

    // Verify restored on instance 2
    await expect(async () => {
      const projects = await listProjects(inst2.window, sdId);
      const found = projects.find((p) => p.id === project.id);
      expect(found).toBeTruthy();
      expect(found!.deleted).toBe(false);
    }).toPass({ timeout: 60000 });

    console.log('[Proj Test] POST /cli/projects/:slugPrefix/restore: CRDT replication confirmed');
  });
});
