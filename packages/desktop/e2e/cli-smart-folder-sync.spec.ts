/**
 * CLI Smart Folder Sync E2E Tests
 *
 * Verifies that CLI smart folder mutations (create, update, delete) write to
 * CRDT and replicate to other instances sharing the same storage directory.
 *
 * The invariant: smart folder mutations go through SmartFolderDoc (Yjs CRDT)
 * which auto-persists changes. These tests guard against regressions where
 * smart folder operations mutate SQL only without writing CRDT to disk.
 *
 * Test strategy: two desktop instances share storage. CLI HTTP to instance 1's
 * socket → CRDT written to disk → instance 2 picks it up via activity log polling.
 *
 * @see ADR/testing/cli-endpoint-sync-coverage.md
 * @see ADR/integration/cli-ipc-architecture.md
 */

import { test, expect } from './fixtures';
import { join } from 'path';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  createSmartFolder,
  listSmartFolders,
  getSmartFolder,
  cliRequest,
  getTestSocketPath,
} from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.serial('CLI smart folder mutations replicate via CRDT', () => {
  test.setTimeout(300000);

  test('CLI POST /cli/smart-folders creates smart folder and replicates to second instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-sf-${testId}-`));
    const instance1Id = `cli-sf-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `cli-sf-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst1.app.on('console', (msg) => console.log('[Inst1]:', msg.text()));
    inst2.app.on('console', (msg) => console.log('[Inst2]:', msg.text()));

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Verify instance 2 sees the same SD
    await expect(async () => {
      const sdId2 = await getFirstSdId(inst2.window);
      expect(sdId2).toBe(sdId);
    }).toPass({ timeout: 30000 });

    // CLI: create smart folder
    const result = await cliRequest(socketPath, 'POST', '/cli/smart-folders', {
      sdId,
      name: 'CLI Created Smart Folder',
      icon: 'star',
    });
    console.log('[SF Test] POST result:', JSON.stringify(result));
    expect(result.statusCode).toBe(201);
    const created = (result.body as { smartFolder: { id: string; name: string } }).smartFolder;
    expect(created.name).toBe('CLI Created Smart Folder');

    // Verify smart folder appears on instance 2
    await expect(async () => {
      const sfs = await listSmartFolders(inst2.window, sdId);
      const found = sfs.find((sf) => sf.id === created.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('CLI Created Smart Folder');
    }).toPass({ timeout: 60000 });

    console.log('[SF Test] POST /cli/smart-folders: CRDT replication confirmed');
  });

  test('CLI PATCH /cli/smart-folders/:id updates smart folder and replicates to second instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-sf-${testId}-`));
    const instance1Id = `cli-sf-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `cli-sf-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst1.app.on('console', (msg) => console.log('[Inst1]:', msg.text()));
    inst2.app.on('console', (msg) => console.log('[Inst2]:', msg.text()));

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create smart folder via IPC on instance 1
    const sf = await createSmartFolder(inst1.window, sdId, 'Original Name', 'folder', {}, {});

    // Wait for it to sync to instance 2
    await expect(async () => {
      const sfs = await listSmartFolders(inst2.window, sdId);
      expect(sfs.find((s) => s.id === sf.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // CLI: update the smart folder name
    const result = await cliRequest(socketPath, 'PATCH', `/cli/smart-folders/${sf.id}`, {
      name: 'Renamed via CLI',
    });
    console.log('[SF Test] PATCH result:', JSON.stringify(result));
    expect(result.statusCode).toBe(200);

    // Verify renamed on instance 2
    await expect(async () => {
      const sfOnInst2 = await getSmartFolder(inst2.window, sf.id);
      expect(sfOnInst2).toBeTruthy();
      expect(sfOnInst2!.name).toBe('Renamed via CLI');
    }).toPass({ timeout: 60000 });

    console.log('[SF Test] PATCH /cli/smart-folders/:id: CRDT replication confirmed');
  });

  test('CLI DELETE /cli/smart-folders/:id deletes smart folder and replicates to second instance', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-sf-${testId}-`));
    const instance1Id = `cli-sf-${testId}-01`;
    const socketPath = getTestSocketPath(instance1Id);

    const inst1 = await launchInstance({
      name: instance1Id,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });
    const inst2 = await launchInstance({
      name: `cli-sf-${testId}-02`,
      storageDir: sharedStorageDir,
      timeout: 120000,
    });

    inst1.app.on('console', (msg) => console.log('[Inst1]:', msg.text()));
    inst2.app.on('console', (msg) => console.log('[Inst2]:', msg.text()));

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create smart folder via IPC on instance 1
    const sf = await createSmartFolder(inst1.window, sdId, 'To Be Deleted', 'folder', {}, {});

    // Wait for it to sync to instance 2
    await expect(async () => {
      const sfs = await listSmartFolders(inst2.window, sdId);
      expect(sfs.find((s) => s.id === sf.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // CLI: delete the smart folder
    const result = await cliRequest(socketPath, 'DELETE', `/cli/smart-folders/${sf.id}`);
    console.log('[SF Test] DELETE result:', JSON.stringify(result));
    expect(result.statusCode).toBe(200);

    // Verify soft-deleted on instance 2 (not in non-deleted list)
    await expect(async () => {
      const sfs = await listSmartFolders(inst2.window, sdId);
      const found = sfs.find((s) => s.id === sf.id);
      // listSmartFolders excludes deleted entries
      expect(found).toBeUndefined();
    }).toPass({ timeout: 60000 });

    console.log('[SF Test] DELETE /cli/smart-folders/:id: CRDT replication confirmed');
  });
});
