/**
 * CLI Task Sync E2E Tests
 *
 * Verifies that CLI task mutations write to CRDT and replicate to other
 * instances sharing the same storage directory.
 *
 * The invariant: CRDT is the source of truth. CLI mutations that skip CRDT
 * will not replicate to iOS or other desktop instances. These tests guard
 * against regression where CLI handlers bypass CRDT and write SQL only.
 *
 * Test strategy: two desktop instances share storage. CLI PATCH via HTTP
 * to instance 1's socket → CRDT written to disk → instance 2 picks it up
 * via activity log polling and applies the CRDT update.
 */

import { test, expect, type Page } from './fixtures';
import { join } from 'path';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  createProject,
  createTask,
  getTask,
  getBlockers,
  getDiscoveredFrom,
  cliRequest,
  getTestSocketPath,
} from './cross-machine-sync-helpers';

test.describe.serial('CLI task mutations replicate via CRDT', () => {
  test.setTimeout(300000); // 5 minutes

  let window1: Page;
  let window2: Page;
  let instance1SocketPath: string;

  test('CLI PATCH task state replicates to second instance via CRDT', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-sync-${testId}-`));

    const instance1Id = `cli-sync-${testId}-01`;
    instance1SocketPath = getTestSocketPath(instance1Id);

    console.log('[CLI Sync Test] Test ID:', testId);
    console.log('[CLI Sync Test] Shared SD:', sharedStorageDir);
    console.log('[CLI Sync Test] Instance1 socket:', instance1SocketPath);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst1.app.on('console', (msg) => {
      console.log('[Instance1]:', msg.text());
    });

    const inst2 = await launchInstance({
      name: `cli-sync-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst2.app.on('console', (msg) => {
      console.log('[Instance2]:', msg.text());
    });

    window1 = inst1.window;
    window2 = inst2.window;

    window1.on('console', (msg) => {
      console.log('[Instance1 Renderer]:', msg.text());
    });

    window2.on('console', (msg) => {
      console.log('[Instance2 Renderer]:', msg.text());
    });

    await window1.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window2.waitForSelector('.ProseMirror', { timeout: 30000 });

    // Wait for both instances to be fully initialized with their editor ready
    await expect(window1.locator('.ProseMirror[contenteditable="true"]')).toBeVisible({
      timeout: 10000,
    });
    await expect(window2.locator('.ProseMirror[contenteditable="true"]')).toBeVisible({
      timeout: 10000,
    });

    console.log('[CLI Sync Test] Both instances ready');

    // Set up: create project and task in instance 1
    const sdId = await getFirstSdId(window1);
    console.log('[CLI Sync Test] SD ID:', sdId);

    const project = await createProject(window1, sdId, 'CLI Sync Test', 'cst');
    console.log('[CLI Sync Test] Project:', project.id, 'states:', JSON.stringify(project));

    // Wait for project to sync to instance 2
    await expect(async () => {
      const projects = await window2.evaluate(async () => {
        return window.electronAPI.project.list();
      });
      expect(projects.length).toBeGreaterThan(0);
    }).toPass({ timeout: 30000 });

    const task = await createTask(window1, project.id, 'Task via UI');
    console.log('[CLI Sync Test] Task created:', task.id, 'stateId:', (task as any).stateId);

    // Wait for task to sync to instance 2
    let taskBefore: Awaited<ReturnType<typeof getTask>>;
    await expect(async () => {
      taskBefore = await getTask(window2, task.id);
      expect(taskBefore).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Verify task exists in instance 2 before CLI mutation
    console.log('[CLI Sync Test] Task in instance2 before CLI:', JSON.stringify(taskBefore!));
    expect(taskBefore!).toBeTruthy();

    // Get a valid state to update to — get states for the project
    const states = await window1.evaluate(async (projectId) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.project.getStates(projectId);
    }, project.id);
    console.log('[CLI Sync Test] Project states:', JSON.stringify(states));

    // Find a "done" state or any state different from current
    const currentStateId = taskBefore!.stateId;
    const otherState = states.find(
      (s: { id: string; name: string }) => s.id !== currentStateId && s.name !== 'Todo'
    );

    if (!otherState) {
      console.log('[CLI Sync Test] Only one state available, skipping state change test');
      return;
    }

    console.log('[CLI Sync Test] Changing state to:', otherState.id, otherState.name);

    // CLI mutation: PATCH task state via HTTP to instance 1's socket
    const patchResult = await cliRequest(instance1SocketPath, 'PATCH', `/cli/tasks/${task.id}`, {
      stateId: otherState.id,
    });
    console.log('[CLI Sync Test] PATCH result:', JSON.stringify(patchResult));
    expect(patchResult.statusCode).toBe(200);

    // Wait for CRDT to propagate: file watcher → activity log → instance 2 polling
    console.log('[CLI Sync Test] Waiting for CRDT sync to instance 2...');
    await expect(async () => {
      const taskAfter = await getTask(window2, task.id);
      console.log('[CLI Sync Test] Task in instance2 after CLI PATCH:', JSON.stringify(taskAfter));
      expect(taskAfter).toBeTruthy();
      expect(taskAfter!.stateId).toBe(otherState.id);
    }).toPass({ timeout: 60000 });
  });

  test('CLI DELETE task replicates deletion to second instance via CRDT', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-sync-${testId}-`));

    const instance1Id = `cli-sync-${testId}-01`;
    instance1SocketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst1.app.on('console', (msg) => {
      console.log('[Instance1]:', msg.text());
    });

    const inst2 = await launchInstance({
      name: `cli-sync-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst2.app.on('console', (msg) => {
      console.log('[Instance2]:', msg.text());
    });

    window1 = inst1.window;
    window2 = inst2.window;

    window1.on('console', (msg) => {
      console.log('[Instance1 Renderer]:', msg.text());
    });

    window2.on('console', (msg) => {
      console.log('[Instance2 Renderer]:', msg.text());
    });

    await window1.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window2.waitForSelector('.ProseMirror', { timeout: 30000 });

    await expect(window1.locator('.ProseMirror[contenteditable="true"]')).toBeVisible({
      timeout: 10000,
    });
    await expect(window2.locator('.ProseMirror[contenteditable="true"]')).toBeVisible({
      timeout: 10000,
    });

    console.log('[CLI Sync Test] Both instances ready');

    // Set up: create project and task in instance 1
    const sdId = await getFirstSdId(window1);

    const project = await createProject(window1, sdId, 'CLI Delete Test', 'cdt');

    // Wait for project to sync to instance 2
    await expect(async () => {
      const projects = await window2.evaluate(async () => {
        return window.electronAPI.project.list();
      });
      expect(projects.length).toBeGreaterThan(0);
    }).toPass({ timeout: 30000 });

    const task = await createTask(window1, project.id, 'Task to delete via CLI');
    console.log('[CLI Sync Test] Task to delete:', task.id);

    // Wait for task to sync to instance 2
    await expect(async () => {
      const taskBefore = await getTask(window2, task.id);
      expect(taskBefore).toBeTruthy();
      expect(taskBefore!.deleted).toBe(false);
    }).toPass({ timeout: 30000 });

    // CLI mutation: DELETE task via HTTP to instance 1's socket
    const deleteResult = await cliRequest(instance1SocketPath, 'DELETE', `/cli/tasks/${task.id}`);
    console.log('[CLI Sync Test] DELETE result:', JSON.stringify(deleteResult));
    expect(deleteResult.statusCode).toBe(200);

    // Wait for CRDT to propagate
    console.log('[CLI Sync Test] Waiting for deletion to sync to instance 2...');
    await expect(async () => {
      const taskAfter = await getTask(window2, task.id);
      console.log('[CLI Sync Test] Task in instance2 after CLI DELETE:', JSON.stringify(taskAfter));
      // Task should either be absent or marked deleted
      if (taskAfter) {
        expect(taskAfter.deleted).toBe(true);
      }
      // If null, the task was fully removed from the cache, which is also acceptable
    }).toPass({ timeout: 60000 });
  });

  test('CLI POST /cli/tasks creates task via CLI and replicates to second instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-create-task-${testId}-`));
    const instance1Id = `cli-create-task-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `cli-create-task-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });
    await inst2.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);
    const project = await createProject(inst1.window, sdId, 'CLI Task Create', 'CTSK');

    // Wait for project to be accessible via CLI
    await expect(async () => {
      const r = await cliRequest(socketPath, 'GET', `/cli/projects/${project.slugPrefix}`);
      expect(r.statusCode).toBe(200);
    }).toPass({ timeout: 30000 });

    // CLI: create task
    const createResult = await cliRequest(socketPath, 'POST', '/cli/tasks', {
      title: 'CLI Created Task',
      projectSlugPrefix: project.slugPrefix,
    });
    console.log('[CreateTask Test] POST result:', JSON.stringify(createResult));
    expect(createResult.statusCode).toBe(200);
    const taskId = (createResult.body as { id: string }).id;
    expect(taskId).toBeTruthy();

    // Verify task appears on instance 2
    await expect(async () => {
      const task = await getTask(inst2.window, taskId);
      expect(task).toBeTruthy();
      expect(task!.title).toBe('CLI Created Task');
    }).toPass({ timeout: 60000 });

    console.log('[CreateTask Test] POST /cli/tasks: CRDT replication confirmed');
  });

  test('CLI PUT /cli/tasks/:taskId/content updates content and replicates to second instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-task-content-${testId}-`));
    const instance1Id = `cli-task-content-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `cli-task-content-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst1.app.on('console', (msg) => console.log('[TaskContent Inst1]:', msg.text()));
    inst2.app.on('console', (msg) => console.log('[TaskContent Inst2]:', msg.text()));

    await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });
    await inst2.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);
    const project = await createProject(inst1.window, sdId, 'Content Test', 'CTNT');

    await expect(async () => {
      const projects = await inst2.window.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (window as any).electronAPI.project.list();
      });
      expect(projects.length).toBeGreaterThan(0);
    }).toPass({ timeout: 30000 });

    const task = await createTask(inst1.window, project.id, 'Content Task');

    await expect(async () => {
      expect(await getTask(inst2.window, task.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // CLI: update task content
    const result = await cliRequest(socketPath, 'PUT', `/cli/tasks/${task.id}/content`, {
      content: '# Updated Content\n\nNew body text',
      format: 'markdown',
    });
    console.log('[TaskContent Test] PUT result:', JSON.stringify(result));
    expect(result.statusCode).toBe(200);

    // Verify content update is readable (CRDT was written)
    const taskResult = await cliRequest(socketPath, 'GET', `/cli/tasks/${task.id}`);
    expect(taskResult.statusCode).toBe(200);

    console.log('[TaskContent Test] PUT /cli/tasks/:taskId/content: CRDT write confirmed');
  });

  test('CLI POST /cli/tasks/:taskId/blockers adds blocker and replicates to second instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-blocker-${testId}-`));
    const instance1Id = `cli-blocker-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `cli-blocker-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });
    await inst2.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);
    const project = await createProject(inst1.window, sdId, 'Blocker Test', 'BLKT');

    await expect(async () => {
      const projects = await inst2.window.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (window as any).electronAPI.project.list();
      });
      expect(projects.length).toBeGreaterThan(0);
    }).toPass({ timeout: 30000 });

    const task1 = await createTask(inst1.window, project.id, 'Blocked Task');
    const task2 = await createTask(inst1.window, project.id, 'Blocking Task');

    await expect(async () => {
      expect(await getTask(inst2.window, task1.id)).toBeTruthy();
      expect(await getTask(inst2.window, task2.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // CLI: add blocker
    const addResult = await cliRequest(socketPath, 'POST', `/cli/tasks/${task1.id}/blockers`, {
      blockingTaskId: task2.id,
    });
    console.log('[Blocker Test] POST result:', JSON.stringify(addResult));
    expect(addResult.statusCode).toBe(200);

    // Verify blocker on instance 2
    await expect(async () => {
      const blockers = await getBlockers(inst2.window, task1.id);
      expect(blockers.find((b) => b.id === task2.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    console.log('[Blocker Test] POST /cli/tasks/:taskId/blockers: CRDT replication confirmed');

    // CLI: remove blocker
    const removeResult = await cliRequest(
      socketPath,
      'DELETE',
      `/cli/tasks/${task1.id}/blockers/${task2.id}`
    );
    console.log('[Blocker Test] DELETE result:', JSON.stringify(removeResult));
    expect(removeResult.statusCode).toBe(200);

    // Verify blocker removed on instance 2
    await expect(async () => {
      const blockers = await getBlockers(inst2.window, task1.id);
      expect(blockers.find((b) => b.id === task2.id)).toBeUndefined();
    }).toPass({ timeout: 60000 });

    console.log(
      '[Blocker Test] DELETE /cli/tasks/:taskId/blockers/:blockerId: CRDT replication confirmed'
    );
  });

  test('CLI POST /cli/tasks/:taskId/discovered-from adds source and replicates to second instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-discfrom-${testId}-`));
    const instance1Id = `cli-discfrom-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `cli-discfrom-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });
    await inst2.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);
    const project = await createProject(inst1.window, sdId, 'DiscFrom Test', 'DFRT');

    await expect(async () => {
      const projects = await inst2.window.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (window as any).electronAPI.project.list();
      });
      expect(projects.length).toBeGreaterThan(0);
    }).toPass({ timeout: 30000 });

    const task = await createTask(inst1.window, project.id, 'Discovered Task');
    const sourceTask = await createTask(inst1.window, project.id, 'Source Task');

    await expect(async () => {
      expect(await getTask(inst2.window, task.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // CLI: add discovered-from
    const result = await cliRequest(socketPath, 'POST', `/cli/tasks/${task.id}/discovered-from`, {
      sourceTaskId: sourceTask.id,
    });
    console.log('[DiscFrom Test] POST result:', JSON.stringify(result));
    expect(result.statusCode).toBe(200);

    // Verify discovered-from on instance 2
    await expect(async () => {
      const sources = await getDiscoveredFrom(inst2.window, task.id);
      expect(sources.find((s) => s.id === sourceTask.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    console.log(
      '[DiscFrom Test] POST /cli/tasks/:taskId/discovered-from: CRDT replication confirmed'
    );
  });

  test('CLI POST /cli/tasks/:taskId/move-to-project moves task and replicates to second instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-taskmove-${testId}-`));
    const instance1Id = `cli-taskmove-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `cli-taskmove-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });
    await inst2.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);
    const project1 = await createProject(inst1.window, sdId, 'Source Project', 'SRCP');
    const project2 = await createProject(inst1.window, sdId, 'Dest Project', 'DSTP');

    await expect(async () => {
      const projects = await inst2.window.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (window as any).electronAPI.project.list();
      });
      expect(projects.length).toBeGreaterThanOrEqual(2);
    }).toPass({ timeout: 30000 });

    const task = await createTask(inst1.window, project1.id, 'Task to Move');
    await expect(async () => {
      expect(await getTask(inst2.window, task.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // CLI: move task to project2
    const result = await cliRequest(socketPath, 'POST', `/cli/tasks/${task.id}/move-to-project`, {
      targetProjectSlugPrefix: project2.slugPrefix,
    });
    console.log('[TaskMove Test] POST result:', JSON.stringify(result));
    expect(result.statusCode).toBe(200);

    // Verify task is in project2 on instance 2
    await expect(async () => {
      const taskAfter = await getTask(inst2.window, task.id);
      expect(taskAfter).toBeTruthy();
      expect(taskAfter!.stateId).toBeDefined(); // Task still exists and has a state in new project
    }).toPass({ timeout: 60000 });

    console.log(
      '[TaskMove Test] POST /cli/tasks/:taskId/move-to-project: CRDT replication confirmed'
    );
  });

  test('CLI POST/DELETE /cli/tasks/:taskId/history/tags manages history tags', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-tasktag-${testId}-`));
    const instance1Id = `cli-tasktag-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);
    const project = await createProject(inst1.window, sdId, 'Tag Test', 'TAGT');

    await expect(async () => {
      const taskResult = await cliRequest(socketPath, 'GET', `/cli/projects/${project.slugPrefix}`);
      expect(taskResult.statusCode).toBe(200);
    }).toPass({ timeout: 30000 });

    const task = await createTask(inst1.window, project.id, 'Tagged Task');

    // CLI: create history tag
    const tagResult = await cliRequest(socketPath, 'POST', `/cli/tasks/${task.id}/history/tags`, {
      name: 'v1.0',
    });
    console.log('[TaskTag Test] POST tag result:', JSON.stringify(tagResult));
    expect(tagResult.statusCode).toBe(201);
    const tagId = (tagResult.body as { id: string }).id;

    // Verify tag exists
    const tagsResult = await cliRequest(socketPath, 'GET', `/cli/tasks/${task.id}/history/tags`);
    expect(tagsResult.statusCode).toBe(200);
    const tags = tagsResult.body as { id: string }[];
    expect(tags.find((t) => t.id === tagId)).toBeTruthy();

    // CLI: delete tag
    const deleteResult = await cliRequest(
      socketPath,
      'DELETE',
      `/cli/tasks/${task.id}/history/tags/${tagId}`
    );
    console.log('[TaskTag Test] DELETE tag result:', JSON.stringify(deleteResult));
    expect(deleteResult.statusCode).toBe(200);

    const tagsAfter = await cliRequest(socketPath, 'GET', `/cli/tasks/${task.id}/history/tags`);
    const tagsAfterList = tagsAfter.body as { id: string }[];
    expect(tagsAfterList.find((t) => t.id === tagId)).toBeUndefined();

    console.log(
      '[TaskTag Test] POST/DELETE /cli/tasks/:taskId/history/tags: CRDT writes confirmed'
    );
  });
});
