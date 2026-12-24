/**
 * E2E tests verifying that CLI task state changes update the kanban board live
 * in the same desktop instance (single-instance, no cross-machine sync needed).
 *
 * Tests the IPC broadcast → preload → React hook → DOM update chain for
 * CLI-initiated task state mutations.
 *
 * Background: The CLI server's PATCH /cli/tasks/:taskId handler broadcasts
 * task:updated and task:stateChanged IPC events to the renderer (colon-syntax,
 * as required by ADR/integration/event-naming-convention.md). These tests verify
 * the full chain ends at a visible UI update — something neither the unit tests
 * (task-ipc-broadcast.test.ts) nor the cross-machine sync tests (cli-task-sync.spec.ts)
 * cover.
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { waitForTaskInKanbanColumn } from './utils/ui-verification-helpers';
import { cliRequest, getTestSocketPath } from './cross-machine-sync-helpers';

test.describe.serial('CLI task state live update', () => {
  test.setTimeout(120000);

  test('CLI PATCH task state updates kanban board live in same instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const instanceName = `cli-live-state-${testId}`;
    const socketPath = getTestSocketPath(instanceName);

    const inst = await launchInstance({
      name: instanceName,
      timeout: 60000,
    });

    inst.app.on('console', (msg) => {
      console.log(`[CLILive]: ${msg.text()}`);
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
      { sdId, name: 'CLI Live State Test', slugPrefix: 'clst' }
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

    // Create task — it will land in the project's default state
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
        ).electronAPI.task.create({ projectId, title: 'CLI State Live Task' });
      },
      { projectId: project.id }
    );

    // Pick a target state different from the task's current state
    const targetState = states.find((s) => s.id !== task.stateId);
    if (!targetState) {
      throw new Error('No available target state different from task initial state');
    }

    console.log(`[CLILive] Task: ${task.id}, initial stateId: ${task.stateId}`);
    console.log(`[CLILive] Target state: ${targetState.id} (${targetState.name})`);

    // Open the project's kanban board window
    const projectItem = inst.window.locator(`text=CLI Live State Test`).first();
    await expect(projectItem).toBeVisible({ timeout: 10000 });
    await projectItem.click();
    // OS window creation: no observable signal for Electron BrowserWindow spawn
    await inst.window.waitForTimeout(1000);
    const windows = inst.app.windows();
    const projectWindow = windows[windows.length - 1]!;
    await projectWindow.waitForLoadState('domcontentloaded');

    // Capture renderer console from project window for debugging
    projectWindow.on('console', (msg) => {
      console.log(`[ProjWindow]: ${msg.text()}`);
    });

    // Verify task appears in its initial column before the CLI mutation
    await waitForTaskInKanbanColumn(projectWindow, 'CLI State Live Task', task.stateId, {
      timeout: 10000,
    });
    console.log(`[CLILive] Task confirmed in initial state column`);

    // CLI mutation: change task state via HTTP PATCH to the instance's socket
    const patchResult = await cliRequest(socketPath, 'PATCH', `/cli/tasks/${task.id}`, {
      stateId: targetState.id,
    });
    console.log(`[CLILive] PATCH result: ${JSON.stringify(patchResult)}`);
    expect(patchResult.statusCode).toBe(200);

    // Assert the kanban board updates live — the task card must move to the new
    // column without any page reload. This exercises the full chain:
    //   CLI server → broadcastToAll('task:stateChanged') → preload IPC listener
    //   → useProjectTasks hook → React re-render → DOM update
    await waitForTaskInKanbanColumn(projectWindow, 'CLI State Live Task', targetState.id, {
      timeout: 20000,
    });
    console.log(`[CLILive] Task confirmed in new state column — live update verified`);
  });
});
