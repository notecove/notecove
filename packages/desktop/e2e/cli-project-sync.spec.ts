/**
 * CLI Project Sync E2E Tests
 *
 * Verifies that CLI project mutations write to CRDT and replicate to other
 * instances sharing the same storage directory.
 *
 * Covered endpoints:
 * - POST /cli/projects (create)
 * - PATCH /cli/projects/:slugPrefix (add/update/remove state, type, board or column)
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
  getProjectBoards,
  cliRequest,
  getTestSocketPath,
} from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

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

  await waitForEditorReady(inst1.window, { timeout: 30000 });
  await waitForEditorReady(inst2.window, { timeout: 30000 });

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

  test('CLI PATCH board and column operations replicate to second instance', async ({
    launchInstance,
  }) => {
    const { inst2, sdId, socketPath } = await setupInstances(launchInstance, 'board');

    const createResult = await cliRequest(socketPath, 'POST', '/cli/projects', {
      sdId,
      name: 'Board Test Project',
      slugPrefix: 'BDTP',
    });
    expect(createResult.statusCode).toBe(200);
    const project = createResult.body as { id: string; slugPrefix: string };
    const url = `/cli/projects/${project.slugPrefix}`;

    await expect(async () => {
      const projects = await listProjects(inst2.window, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // addBoard (custom, filtered column) — ids are generated by the app
    const addResult = await cliRequest(socketPath, 'PATCH', url, {
      operation: 'addBoard',
      board: {
        name: 'CLI Triage',
        boardType: 'custom',
        columns: [{ name: 'Urgent', filter: { priorities: [1, 2] } }],
      },
    });
    expect(addResult.statusCode).toBe(200);
    const board = (addResult.body as { board: { id: string; columns: Array<{ id: string }> } })
      .board;

    await expect(async () => {
      const boards = await getProjectBoards(inst2.window, project.id);
      const found = boards.find((b) => b.id === board.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('CLI Triage');
      expect(JSON.parse(found!.columns[0]!.filter!)).toEqual({ priorities: [1, 2] });
    }).toPass({ timeout: 60000 });

    // addColumn + updateBoard(rename)
    const colResult = await cliRequest(socketPath, 'PATCH', url, {
      operation: 'addColumn',
      boardId: board.id,
      column: { name: 'Later', filter: { priorities: [4, 5] } },
    });
    expect(colResult.statusCode).toBe(200);
    expect(
      (
        await cliRequest(socketPath, 'PATCH', url, {
          operation: 'updateBoard',
          boardId: board.id,
          updates: { name: 'CLI Triage 2' },
        })
      ).statusCode
    ).toBe(200);

    await expect(async () => {
      const found = (await getProjectBoards(inst2.window, project.id)).find(
        (b) => b.id === board.id
      );
      expect(found!.name).toBe('CLI Triage 2');
      expect(found!.columns.map((c) => c.name)).toEqual(['Urgent', 'Later']);
    }).toPass({ timeout: 60000 });

    // removeColumn then removeBoard
    expect(
      (
        await cliRequest(socketPath, 'PATCH', url, {
          operation: 'removeColumn',
          boardId: board.id,
          columnId: board.columns[0]!.id,
        })
      ).statusCode
    ).toBe(200);
    await expect(async () => {
      const found = (await getProjectBoards(inst2.window, project.id)).find(
        (b) => b.id === board.id
      );
      expect(found!.columns.map((c) => c.name)).toEqual(['Later']);
    }).toPass({ timeout: 60000 });

    expect(
      (await cliRequest(socketPath, 'PATCH', url, { operation: 'removeBoard', boardId: board.id }))
        .statusCode
    ).toBe(200);
    await expect(async () => {
      const boards = await getProjectBoards(inst2.window, project.id);
      expect(boards.some((b) => b.id === board.id)).toBe(false);
    }).toPass({ timeout: 60000 });

    console.log('[Proj Test] PATCH board/column operations: CRDT replication confirmed');
  });

  test('CLI PATCH column sort replicates to second instance and can be cleared (GH #54)', async ({
    launchInstance,
  }) => {
    const { inst2, sdId, socketPath } = await setupInstances(launchInstance, 'sort');

    const createResult = await cliRequest(socketPath, 'POST', '/cli/projects', {
      sdId,
      name: 'Sort Test Project',
      slugPrefix: 'SRTP',
    });
    expect(createResult.statusCode).toBe(200);
    const project = createResult.body as { id: string; slugPrefix: string };
    const url = `/cli/projects/${project.slugPrefix}`;

    await expect(async () => {
      const projects = await listProjects(inst2.window, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    const sort = {
      criteria: [
        { key: 'priority', direction: 'asc' },
        { key: 'tag', direction: 'desc', tagPrefix: '#pr-', tagMode: 'numeric' },
      ],
    };
    const addResult = await cliRequest(socketPath, 'PATCH', url, {
      operation: 'addBoard',
      board: {
        name: 'Sorted',
        boardType: 'custom',
        columns: [{ name: 'Sorted column', sort }, { name: 'Manual column' }],
      },
    });
    expect(addResult.statusCode).toBe(200);
    const board = (addResult.body as { board: { id: string; columns: Array<{ id: string }> } })
      .board;

    await expect(async () => {
      const found = (await getProjectBoards(inst2.window, project.id)).find(
        (b) => b.id === board.id
      );
      expect(found).toBeTruthy();
      expect(JSON.parse(found!.columns[0]!.sort!)).toEqual(sort);
      expect(found!.columns[1]!.sort).toBeUndefined();
    }).toPass({ timeout: 60000 });

    // Change the sort on the second column, then clear the first
    const newSort = { criteria: [{ key: 'modified', direction: 'desc' }] };
    expect(
      (
        await cliRequest(socketPath, 'PATCH', url, {
          operation: 'updateColumn',
          boardId: board.id,
          columnId: board.columns[1]!.id,
          updates: { sort: newSort },
        })
      ).statusCode
    ).toBe(200);
    expect(
      (
        await cliRequest(socketPath, 'PATCH', url, {
          operation: 'updateColumn',
          boardId: board.id,
          columnId: board.columns[0]!.id,
          updates: { sort: null },
        })
      ).statusCode
    ).toBe(200);

    await expect(async () => {
      const found = (await getProjectBoards(inst2.window, project.id)).find(
        (b) => b.id === board.id
      );
      expect(found!.columns[0]!.sort).toBeUndefined();
      expect(JSON.parse(found!.columns[1]!.sort!)).toEqual(newSort);
    }).toPass({ timeout: 60000 });

    console.log('[Proj Test] PATCH column sort: CRDT replication confirmed');
  });

  test('CLI PATCH updateProject and setFieldVisibility replicate to second instance', async ({
    launchInstance,
  }) => {
    const { inst2, sdId, socketPath } = await setupInstances(launchInstance, 'settings');

    const createResult = await cliRequest(socketPath, 'POST', '/cli/projects', {
      sdId,
      name: 'Settings Test Project',
      slugPrefix: 'SETP',
    });
    expect(createResult.statusCode).toBe(200);
    const project = createResult.body as { id: string; slugPrefix: string };
    const url = `/cli/projects/${project.slugPrefix}`;

    await expect(async () => {
      const projects = await listProjects(inst2.window, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    expect(
      (
        await cliRequest(socketPath, 'PATCH', url, {
          operation: 'updateProject',
          updates: { name: 'Renamed By CLI', description: 'from the cli' },
        })
      ).statusCode
    ).toBe(200);
    expect(
      (
        await cliRequest(socketPath, 'PATCH', url, {
          operation: 'setFieldVisibility',
          field: 'assignee',
          visible: true,
        })
      ).statusCode
    ).toBe(200);

    await expect(async () => {
      const found = await inst2.window.evaluate(async (id) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const api = window as any;
        return api.electronAPI.project.get(id);
      }, project.id);
      expect(found.name).toBe('Renamed By CLI');
      expect(found.description).toBe('from the cli');
      expect(found.fieldVisibility.assignee).toBe(true);
    }).toPass({ timeout: 60000 });

    console.log('[Proj Test] PATCH updateProject/setFieldVisibility: CRDT replication confirmed');
  });
});
