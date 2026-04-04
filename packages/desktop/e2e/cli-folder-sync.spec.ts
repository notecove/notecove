/**
 * CLI Folder Sync E2E Tests
 *
 * Verifies that CLI folder mutations (create, rename, delete, move) write to
 * CRDT and replicate to other instances sharing the same storage directory.
 *
 * The invariant: folder mutations go through FolderTreeManager which uses the
 * Yjs observe pattern to auto-persist changes. These tests guard against
 * regressions where folder operations mutate in-memory state and SQL but
 * fail to write to disk (e.g., write-ahead entry-count guard blocking persist).
 *
 * Test strategy: two desktop instances share storage. CLI HTTP to instance 1's
 * socket → CRDT written to disk → instance 2 picks it up via activity log polling.
 *
 * @see ADR/testing/cli-endpoint-sync-coverage.md
 * @see ADR/integration/ipc-protocol.md (CLI Mutation Tenet)
 */

import { test, expect } from './fixtures';
import { join } from 'path';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  createFolder,
  listFolders,
  cliRequest,
  getTestSocketPath,
} from './cross-machine-sync-helpers';

test.describe.serial('CLI folder mutations replicate via CRDT', () => {
  test.setTimeout(300000);

  test('CLI POST /cli/folders creates folder and replicates to second instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-folder-${testId}-`));
    const instance1Id = `cli-folder-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `cli-folder-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst1.app.on('console', (msg) => console.log('[Inst1]:', msg.text()));
    inst2.app.on('console', (msg) => console.log('[Inst2]:', msg.text()));

    await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });
    await inst2.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Verify instance 2 has the SD
    await expect(async () => {
      const sdId2 = await getFirstSdId(inst2.window);
      expect(sdId2).toBe(sdId);
    }).toPass({ timeout: 30000 });

    // CLI: create folder
    const result = await cliRequest(socketPath, 'POST', '/cli/folders', {
      sdId,
      name: 'CLI Created Folder',
    });
    console.log('[Folder Test] POST result:', JSON.stringify(result));
    expect(result.statusCode).toBe(200);
    const createdFolder = (result.body as { folder: { id: string; name: string } }).folder;
    expect(createdFolder.name).toBe('CLI Created Folder');

    // Verify folder appears on instance 2
    await expect(async () => {
      const folders = await listFolders(inst2.window, sdId);
      const found = folders.find((f) => f.id === createdFolder.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('CLI Created Folder');
    }).toPass({ timeout: 60000 });

    console.log('[Folder Test] POST /cli/folders: CRDT replication confirmed');
  });

  test('CLI PATCH /cli/folders/:id renames folder and replicates to second instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-folder-${testId}-`));
    const instance1Id = `cli-folder-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `cli-folder-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst1.app.on('console', (msg) => console.log('[Inst1]:', msg.text()));
    inst2.app.on('console', (msg) => console.log('[Inst2]:', msg.text()));

    await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });
    await inst2.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create folder via IPC on instance 1
    const folder = await createFolder(inst1.window, sdId, 'Original Name');

    // Wait for folder to sync to instance 2
    await expect(async () => {
      const folders = await listFolders(inst2.window, sdId);
      expect(folders.find((f) => f.id === folder.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // CLI: rename folder
    const result = await cliRequest(socketPath, 'PATCH', `/cli/folders/${folder.id}`, {
      name: 'Renamed via CLI',
    });
    console.log('[Folder Test] PATCH result:', JSON.stringify(result));
    expect(result.statusCode).toBe(200);

    // Verify renamed on instance 2
    await expect(async () => {
      const folders = await listFolders(inst2.window, sdId);
      const found = folders.find((f) => f.id === folder.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('Renamed via CLI');
    }).toPass({ timeout: 60000 });

    console.log('[Folder Test] PATCH /cli/folders/:id: CRDT replication confirmed');
  });

  test('CLI DELETE /cli/folders/:id deletes folder and replicates to second instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-folder-${testId}-`));
    const instance1Id = `cli-folder-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `cli-folder-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst1.app.on('console', (msg) => console.log('[Inst1]:', msg.text()));
    inst2.app.on('console', (msg) => console.log('[Inst2]:', msg.text()));

    await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });
    await inst2.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create folder via IPC on instance 1
    const folder = await createFolder(inst1.window, sdId, 'To Be Deleted');

    // Wait for folder to sync to instance 2
    await expect(async () => {
      const folders = await listFolders(inst2.window, sdId);
      expect(folders.find((f) => f.id === folder.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // CLI: delete folder (cascade mode — no children so mode doesn't matter)
    const result = await cliRequest(
      socketPath,
      'DELETE',
      `/cli/folders/${folder.id}?recursive=false`
    );
    console.log('[Folder Test] DELETE result:', JSON.stringify(result));
    expect(result.statusCode).toBe(200);

    // Verify folder is gone on instance 2
    await expect(async () => {
      const folders = await listFolders(inst2.window, sdId);
      const found = folders.find((f) => f.id === folder.id);
      expect(found).toBeUndefined();
    }).toPass({ timeout: 60000 });

    console.log('[Folder Test] DELETE /cli/folders/:id: CRDT replication confirmed');
  });

  test('CLI POST /cli/folders/:id/move moves folder and replicates to second instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-folder-${testId}-`));
    const instance1Id = `cli-folder-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `cli-folder-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst1.app.on('console', (msg) => console.log('[Inst1]:', msg.text()));
    inst2.app.on('console', (msg) => console.log('[Inst2]:', msg.text()));

    await inst1.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });
    await inst2.window.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create parent and child folders via IPC on instance 1
    const parent = await createFolder(inst1.window, sdId, 'Parent Folder');
    const child = await createFolder(inst1.window, sdId, 'Child Folder');

    // Verify child starts as root (no parent)
    {
      const folders = await listFolders(inst1.window, sdId);
      const childInfo = folders.find((f) => f.id === child.id);
      expect(childInfo?.parentId).toBeNull();
    }

    // Wait for both folders to sync to instance 2
    await expect(async () => {
      const folders = await listFolders(inst2.window, sdId);
      expect(folders.find((f) => f.id === parent.id)).toBeTruthy();
      expect(folders.find((f) => f.id === child.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // CLI: move child under parent
    const result = await cliRequest(socketPath, 'POST', `/cli/folders/${child.id}/move`, {
      newParentId: parent.id,
    });
    console.log('[Folder Test] MOVE result:', JSON.stringify(result));
    expect(result.statusCode).toBe(200);

    // Verify parentId changed on instance 1 (local)
    {
      const folders = await listFolders(inst1.window, sdId);
      const childInfo = folders.find((f) => f.id === child.id);
      expect(childInfo?.parentId).toBe(parent.id);
    }

    // Verify parentId changed on instance 2 (cross-machine CRDT replication)
    await expect(async () => {
      const folders = await listFolders(inst2.window, sdId);
      const childInfo = folders.find((f) => f.id === child.id);
      expect(childInfo).toBeTruthy();
      expect(childInfo!.parentId).toBe(parent.id);
    }).toPass({ timeout: 60000 });

    console.log('[Folder Test] POST /cli/folders/:id/move: CRDT replication confirmed');
  });
});
