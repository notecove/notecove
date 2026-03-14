/**
 * Folder Cold Start E2E Tests
 *
 * Tests the scenario where a fresh profile connects to an existing SD that
 * already has folder CRDT data. This is the exact reproduction of:
 * "I connect a new profile to an existing SD and the folder structure isn't there."
 *
 * Key difference from folder-sync.spec.ts: Instance 1 creates data and EXITS
 * before Instance 2 ever starts. There is no in-memory sync — Instance 2 must
 * load everything purely from CRDT files on disk.
 */

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  createFolder,
  listFolders,
  createNote,
  listNotes,
} from './cross-machine-sync-helpers';
import { waitForFolderInSidebar, verifyFolderHierarchy } from './utils/ui-verification-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.serial('folder cold start - fresh profile on existing SD', () => {
  test.setTimeout(300000); // 5 minutes

  let sharedStorageDir: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cold-start-${testId}-`));

    console.log('[Cold Start] Shared SD:', sharedStorageDir);
  });

  test.afterEach(async () => {
    rmSync(sharedStorageDir, { recursive: true, force: true });
  });

  test('fresh instance sees folders created by previous instance', async ({ launchInstance }) => {
    // ===== Phase 1: Instance 1 creates folders and exits =====
    console.log('[Cold Start] Phase 1: Creating folders with instance 1...');

    let sdId: string;
    let folderIds: { root1: string; root2: string; child1: string; grandchild1: string };

    const inst1 = await launchInstance({
      name: 'cold-start-instance-01',
      storageDir: sharedStorageDir,
    });

    inst1.app.on('console', (msg) => {
      console.log('[I1]:', msg.text());
    });
    inst1.window.on('console', (msg) => {
      console.log('[I1 R]:', msg.text());
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });

    sdId = await getFirstSdId(inst1.window);
    console.log('[Cold Start] SD ID:', sdId);

    // Create a realistic folder hierarchy
    const root1 = await createFolder(inst1.window, sdId, 'Work');
    const root2 = await createFolder(inst1.window, sdId, 'Personal');
    const child1 = await createFolder(inst1.window, sdId, 'Projects', root1.id);
    const grandchild1 = await createFolder(inst1.window, sdId, 'Alpha', child1.id);

    folderIds = {
      root1: root1.id,
      root2: root2.id,
      child1: child1.id,
      grandchild1: grandchild1.id,
    };

    // Verify folders are visible in instance 1
    await waitForFolderInSidebar(inst1.window, 'Work');
    await waitForFolderInSidebar(inst1.window, 'Personal');

    const folders1 = await listFolders(inst1.window, sdId);
    console.log(
      '[Cold Start] Instance 1 folders:',
      folders1.map((f) => f.name)
    );
    expect(folders1.length).toBeGreaterThanOrEqual(4);

    // Wait for CRDT files to be flushed to disk
    await expect(async () => {
      const folders = await listFolders(inst1.window, sdId);
      expect(folders.length).toBeGreaterThanOrEqual(4);
    }).toPass({ timeout: 15000 });

    console.log('[Cold Start] Phase 1 complete. Closing instance 1...');

    // Close instance 1 completely
    await inst1.app.close();

    // Wait for OS to release file handles after instance close
    await new Promise((resolve) => setTimeout(resolve, 2000));

    // ===== Phase 2: Instance 2 starts fresh and should see all folders =====
    console.log('[Cold Start] Phase 2: Starting fresh instance 2...');

    const inst2 = await launchInstance({
      name: 'cold-start-instance-02',
      storageDir: sharedStorageDir,
    });

    inst2.app.on('console', (msg) => {
      console.log('[I2]:', msg.text());
    });
    inst2.window.on('console', (msg) => {
      console.log('[I2 R]:', msg.text());
    });

    await waitForEditorReady(inst2.window, { timeout: 30000 });

    // Verify all folders appear via IPC
    const sdId2 = await getFirstSdId(inst2.window);
    console.log('[Cold Start] Instance 2 SD ID:', sdId2);
    expect(sdId2).toBe(sdId); // Same SD ID since same TEST_STORAGE_DIR

    const folders2 = await listFolders(inst2.window, sdId2);
    console.log(
      '[Cold Start] Instance 2 folders:',
      folders2.map((f) => `${f.name} (parent: ${f.parentId ?? 'root'})`)
    );

    // Should see all 4 folders
    expect(folders2.length).toBeGreaterThanOrEqual(4);

    const work = folders2.find((f) => f.id === folderIds.root1);
    const personal = folders2.find((f) => f.id === folderIds.root2);
    const projects = folders2.find((f) => f.id === folderIds.child1);
    const alpha = folders2.find((f) => f.id === folderIds.grandchild1);

    expect(work).toBeTruthy();
    expect(work!.name).toBe('Work');
    expect(work!.parentId).toBeNull();

    expect(personal).toBeTruthy();
    expect(personal!.name).toBe('Personal');
    expect(personal!.parentId).toBeNull();

    expect(projects).toBeTruthy();
    expect(projects!.name).toBe('Projects');
    expect(projects!.parentId).toBe(folderIds.root1);

    expect(alpha).toBeTruthy();
    expect(alpha!.name).toBe('Alpha');
    expect(alpha!.parentId).toBe(folderIds.child1);

    // Verify folders appear in the sidebar UI
    await waitForFolderInSidebar(inst2.window, 'Work');
    await waitForFolderInSidebar(inst2.window, 'Personal');

    console.log('[Cold Start] All folders loaded correctly on fresh instance');
  });

  test('fresh instance sees notes with folder assignments', async ({ launchInstance }) => {
    // ===== Phase 1: Instance 1 creates folder + notes =====
    let sdId: string;
    let folderId: string;
    let noteId: string;

    const inst1 = await launchInstance({
      name: 'cold-start-notes-01',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });

    sdId = await getFirstSdId(inst1.window);
    const folder = await createFolder(inst1.window, sdId, 'Notes Folder');
    folderId = folder.id;

    const note = await createNote(inst1.window, sdId, folderId, 'Test Note in Folder');
    noteId = note.id;

    // Wait for data to be persisted
    await waitForFolderInSidebar(inst1.window, 'Notes Folder');
    console.log('[Cold Start Notes] Created folder + note, closing instance 1');

    // Close instance 1 completely
    await inst1.app.close();

    // Wait for OS to release file handles after instance close
    await new Promise((resolve) => setTimeout(resolve, 2000));

    // ===== Phase 2: Instance 2 should see folder + note =====
    const inst2 = await launchInstance({
      name: 'cold-start-notes-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId2 = await getFirstSdId(inst2.window);

    // Verify folder loads from CRDT
    const folders = await listFolders(inst2.window, sdId2);
    const foundFolder = folders.find((f) => f.id === folderId);
    expect(foundFolder).toBeTruthy();
    expect(foundFolder!.name).toBe('Notes Folder');

    // Verify note was discovered (retry until note discovery completes)
    await expect(async () => {
      const notes = await listNotes(inst2.window, sdId2);
      expect(notes.length).toBeGreaterThanOrEqual(1);
    }).toPass({ timeout: 30000 });

    await waitForFolderInSidebar(inst2.window, 'Notes Folder');
    console.log('[Cold Start Notes] Folder and note visible on fresh instance');
  });
});
