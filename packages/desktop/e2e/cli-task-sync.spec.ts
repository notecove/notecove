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

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import { join } from 'path';
import { mkdtempSync } from 'fs';
import { tmpdir, homedir } from 'os';
import * as http from 'http';
import { getFirstSdId, createProject, createTask, getTask } from './cross-machine-sync-helpers';

// Compute the Unix socket path for a test instance (mirrors getSocketPath in shared/constants/paths)
function getTestSocketPath(instanceId: string): string {
  return join(
    homedir(),
    'Library',
    'Application Support',
    'Notecove',
    'sockets',
    `${instanceId}.sock`
  );
}

// Make an HTTP request to the CLI server over a Unix socket
function cliRequest(
  socketPath: string,
  method: string,
  path: string,
  body?: object
): Promise<{ statusCode: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const bodyStr = body ? JSON.stringify(body) : undefined;
    const options: http.RequestOptions = {
      socketPath,
      path,
      method,
      headers: {
        Authorization: 'Bearer test-secret',
        ...(bodyStr
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(bodyStr),
            }
          : {}),
      },
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk: Buffer) => (data += chunk.toString()));
      res.on('end', () => {
        try {
          resolve({ statusCode: res.statusCode ?? 0, body: data ? JSON.parse(data) : null });
        } catch {
          resolve({ statusCode: res.statusCode ?? 0, body: data });
        }
      });
    });

    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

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
});
