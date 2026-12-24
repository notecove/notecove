/**
 * E2E tests verifying that CLI task mutations (state, title, type) are reflected
 * live in a smart folder's notes list in the same desktop instance.
 *
 * Tests the IPC broadcast → preload → useSmartFolderResults hook → NotesListPanel
 * → TaskCard DOM update chain for CLI-initiated task mutations.
 *
 * Background: When a task is displayed in a smart folder list (not a kanban column)
 * and its state/title/type changes via CLI PATCH, the task card in the notes list
 * must reflect the change live without a page reload.
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { cliRequest, getTestSocketPath } from './cross-machine-sync-helpers';

test.describe.serial('Smart folder task live update', () => {
  test.setTimeout(120000);

  test('CLI PATCH task title updates task card live in smart folder notes list', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const instanceName = `sf-live-update-${testId}`;
    const socketPath = getTestSocketPath(instanceName);

    const inst = await launchInstance({
      name: instanceName,
      timeout: 60000,
    });

    inst.app.on('console', (msg) => {
      console.log(`[SFLive]: ${msg.text()}`);
    });

    await waitForEditorReady(inst.window, { timeout: 30000 });
    await expect(inst.window.locator('.ProseMirror[contenteditable="true"]')).toBeVisible({
      timeout: 10000,
    });

    // Get SD ID
    const sdId = await inst.window.evaluate(async () => {
      return (
        window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
      ).electronAPI.sd
        .list()
        .then((sds) => sds[0]!.id);
    });

    // Create project
    const project = await inst.window.evaluate(
      async ({ sdId, name, slugPrefix }) => {
        const api = window as unknown as {
          electronAPI: {
            folder: { list: (sdId: string) => Promise<{ id: string; name: string }[]> };
            project: {
              create: (input: {
                name: string;
                slugPrefix: string;
                sdId: string;
                defaultFolderId?: string;
              }) => Promise<{ id: string; slugPrefix: string }>;
            };
          };
        };
        const folders = await api.electronAPI.folder.list(sdId);
        const workFolder = folders.find((f) => f.name === 'Work');
        return api.electronAPI.project.create({
          name,
          slugPrefix,
          sdId,
          defaultFolderId: workFolder?.id,
        });
      },
      { sdId, name: 'SF Live Update Project', slugPrefix: 'sflu' }
    );

    // Create task — will land in the project's default state (To Do)
    const task = await inst.window.evaluate(
      async ({ projectId }) => {
        return (
          window as unknown as {
            electronAPI: {
              task: {
                create: (input: { projectId: string; title: string }) => Promise<{
                  id: string;
                  title: string;
                  stateId: string;
                }>;
              };
            };
          }
        ).electronAPI.task.create({ projectId, title: 'SF Live Update Task' });
      },
      { projectId: project.id }
    );

    console.log(`[SFLive] Task: ${task.id}, stateId: ${task.stateId}`);

    // Create a smart folder that shows all tasks
    const sfId = await inst.window.evaluate(
      async ({ sdId }) => {
        const filter = {
          version: 1,
          itemTypes: ['task'],
          folderIds: null,
          includeSubfolders: true,
          tagFilter: null,
          textSearch: null,
          createdAfter: null,
          createdBefore: null,
          modifiedAfter: null,
          modifiedBefore: null,
          combineMode: 'and',
        };
        const sort = { field: 'modified', direction: 'desc' };
        const api = window as unknown as {
          electronAPI: {
            smartFolder: {
              create: (
                sdId: string,
                name: string,
                icon: string,
                filter: unknown,
                sort: unknown
              ) => Promise<{ id: string }>;
            };
          };
        };
        const sf = await api.electronAPI.smartFolder.create(
          sdId,
          'All Tasks SF',
          'filter',
          filter,
          sort
        );
        return sf.id;
      },
      { sdId }
    );

    console.log(`[SFLive] Smart folder: ${sfId}`);

    // Click the smart folder in the sidebar to display its results in the notes list
    const sfButton = inst.window.getByRole('button', { name: /All Tasks SF/ });
    await expect(sfButton).toBeVisible({ timeout: 10000 });
    await sfButton.click();

    // Verify the task appears in the notes list with the initial title
    const taskCard = inst.window
      .locator('[data-testid^="task-card-"]')
      .filter({ hasText: 'SF Live Update Task' });
    await expect(taskCard.first()).toBeVisible({ timeout: 10000 });
    console.log(`[SFLive] Task confirmed in smart folder notes list with initial title`);

    // CLI mutation: change task title via HTTP PATCH to the instance's socket
    const patchResult = await cliRequest(socketPath, 'PATCH', `/cli/tasks/${task.id}`, {
      title: 'SF Task Title Updated',
    });
    console.log(`[SFLive] PATCH result: ${JSON.stringify(patchResult)}`);
    expect(patchResult.statusCode).toBe(200);

    // Assert the task card in the notes list updates live — the new title must appear
    // without any page reload. This exercises the full chain:
    //   CLI server → broadcastToAll('task:updated') → preload IPC listener
    //   → useSmartFolderResults hook → NotesListPanel re-render → TaskCard DOM update
    const updatedCard = inst.window
      .locator('[data-testid^="task-card-"]')
      .filter({ hasText: 'SF Task Title Updated' });
    await expect(updatedCard.first()).toBeVisible({ timeout: 20000 });
    console.log(`[SFLive] Title update confirmed in notes list — live update verified`);
  });

  test('CLI PATCH task state updates state indicator live in smart folder notes list', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const instanceName = `sf-live-state-${testId}`;
    const socketPath = getTestSocketPath(instanceName);

    const inst = await launchInstance({
      name: instanceName,
      timeout: 60000,
    });

    await waitForEditorReady(inst.window, { timeout: 30000 });
    await expect(inst.window.locator('.ProseMirror[contenteditable="true"]')).toBeVisible({
      timeout: 10000,
    });

    // Get SD ID
    const sdId = await inst.window.evaluate(async () => {
      return (
        window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
      ).electronAPI.sd
        .list()
        .then((sds) => sds[0]!.id);
    });

    // Create project
    const project = await inst.window.evaluate(
      async ({ sdId, name, slugPrefix }) => {
        const api = window as unknown as {
          electronAPI: {
            folder: { list: (sdId: string) => Promise<{ id: string; name: string }[]> };
            project: {
              create: (input: {
                name: string;
                slugPrefix: string;
                sdId: string;
                defaultFolderId?: string;
              }) => Promise<{ id: string; slugPrefix: string }>;
            };
          };
        };
        const folders = await api.electronAPI.folder.list(sdId);
        const workFolder = folders.find((f) => f.name === 'Work');
        return api.electronAPI.project.create({
          name,
          slugPrefix,
          sdId,
          defaultFolderId: workFolder?.id,
        });
      },
      { sdId, name: 'SF State Live Project', slugPrefix: 'sfsl' }
    );

    // Get project states
    const states = await inst.window.evaluate(async (projectId) => {
      return (
        window as unknown as {
          electronAPI: {
            project: {
              getStates: (id: string) => Promise<{ id: string; name: string }[]>;
            };
          };
        }
      ).electronAPI.project.getStates(projectId);
    }, project.id);

    if (states.length < 2) {
      throw new Error(`Expected at least 2 project states, got ${states.length}`);
    }

    // Create task — starts in the project's default state
    const task = await inst.window.evaluate(
      async ({ projectId }) => {
        return (
          window as unknown as {
            electronAPI: {
              task: {
                create: (input: { projectId: string; title: string }) => Promise<{
                  id: string;
                  title: string;
                  stateId: string;
                }>;
              };
            };
          }
        ).electronAPI.task.create({ projectId, title: 'SF State Live Task' });
      },
      { projectId: project.id }
    );

    // Pick a target state different from the task's current state
    const targetState = states.find((s) => s.id !== task.stateId);
    if (!targetState) {
      throw new Error('No available target state different from task initial state');
    }

    console.log(`[SFLive] Task: ${task.id}, initial stateId: ${task.stateId}`);
    console.log(`[SFLive] Target state: ${targetState.id} (${targetState.name})`);

    // Create a smart folder that shows all tasks
    await inst.window.evaluate(
      async ({ sdId }) => {
        const filter = {
          version: 1,
          itemTypes: ['task'],
          folderIds: null,
          includeSubfolders: true,
          tagFilter: null,
          textSearch: null,
          createdAfter: null,
          createdBefore: null,
          modifiedAfter: null,
          modifiedBefore: null,
          combineMode: 'and',
        };
        const sort = { field: 'modified', direction: 'desc' };
        const api = window as unknown as {
          electronAPI: {
            smartFolder: {
              create: (
                sdId: string,
                name: string,
                icon: string,
                filter: unknown,
                sort: unknown
              ) => Promise<{ id: string }>;
            };
          };
        };
        await api.electronAPI.smartFolder.create(sdId, 'State Live SF', 'filter', filter, sort);
      },
      { sdId }
    );

    // Click the smart folder
    const sfButton = inst.window.getByRole('button', { name: /State Live SF/ });
    await expect(sfButton).toBeVisible({ timeout: 10000 });
    await sfButton.click();

    // Verify the task appears with initial state indicator
    const taskCard = inst.window.locator(`[data-testid="task-card-${task.id}"]`);
    await expect(taskCard).toBeVisible({ timeout: 10000 });

    // Verify initial state indicator
    const initialStateIndicator = taskCard.locator(
      `[data-testid="task-state-dot"][data-state-id="${task.stateId}"]`
    );
    await expect(initialStateIndicator).toBeVisible({ timeout: 5000 });
    console.log(`[SFLive] Task confirmed in smart folder with initial state ${task.stateId}`);

    // CLI mutation: change task state via HTTP PATCH
    const patchResult = await cliRequest(socketPath, 'PATCH', `/cli/tasks/${task.id}`, {
      stateId: targetState.id,
    });
    console.log(`[SFLive] PATCH result: ${JSON.stringify(patchResult)}`);
    expect(patchResult.statusCode).toBe(200);

    // Assert the state indicator in the task card updates live
    const updatedStateIndicator = taskCard.locator(
      `[data-testid="task-state-dot"][data-state-id="${targetState.id}"]`
    );
    await expect(updatedStateIndicator).toBeVisible({ timeout: 20000 });
    console.log(`[SFLive] State indicator updated to ${targetState.id} — live update verified`);
  });
});
