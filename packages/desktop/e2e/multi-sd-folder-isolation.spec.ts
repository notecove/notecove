/**
 * E2E tests for Multi-SD Folder Isolation
 *
 * Verifies that when adding a second SD, folders are created with unique IDs
 * and don't cause duplicates in the folder tree UI.
 *
 * Bug: Demo folders were created with hardcoded IDs (folder-1, folder-2, etc.)
 * causing duplicate folder IDs across SDs.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { resolve } from 'path';
import { mkdtempSync, rmSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { getFirstSdId } from './utils/sd-helpers';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;
let secondSdPath: string;

test.describe('Multi-SD Folder Isolation', () => {
  test.beforeEach(async () => {
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    // Create a unique temporary directory for this test's userData
    testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-folder-isolation-'));
    console.log('[E2E] Launching fresh Electron instance with userData at:', testUserDataDir);

    // Create a directory for the second SD
    secondSdPath = mkdtempSync(join(tmpdir(), 'notecove-e2e-second-sd-'));
    console.log('[E2E] Second SD path:', secondSdPath);

    electronApp = await electron.launch({
      args: [mainPath, `--user-data-dir=${testUserDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
      },
      timeout: 60000,
    });

    electronApp.on('console', (msg) => {
      console.log('[Electron Console]:', msg.text());
    });

    page = await electronApp.firstWindow();

    // Capture renderer console logs
    page.on('console', (msg) => {
      console.log('[Renderer Console]:', msg.text());
    });

    // Wait for app to be ready
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 30000 });
    await page.waitForTimeout(1000);
  }, 60000);

  test.afterEach(async () => {
    await electronApp.close();

    // Clean up the temporary directories
    try {
      rmSync(testUserDataDir, { recursive: true, force: true });
      rmSync(secondSdPath, { recursive: true, force: true });
      console.log('[E2E] Cleaned up test directories');
    } catch (err) {
      console.error('[E2E] Failed to clean up test directories:', err);
    }
  });

  test('adding second SD should create folders with unique IDs (no duplicates)', async () => {
    // Step 1: Get the first SD and its folders
    const firstSdId = await getFirstSdId(page);
    console.log('[E2E] First SD ID:', firstSdId);

    const firstSdFolders = await page.evaluate(async (sdId: string) => {
      const folders = await window.electronAPI.folder.list(sdId);
      return folders.map((f: { id: string; name: string; sdId: string }) => ({
        id: f.id,
        name: f.name,
        sdId: f.sdId,
      }));
    }, firstSdId);

    console.log('[E2E] First SD folders:', JSON.stringify(firstSdFolders, null, 2));
    expect(firstSdFolders.length).toBeGreaterThan(0);

    // Step 2: Create a second SD
    // sd.create returns just the SD ID as a string
    const secondSdId = await page.evaluate(async (sdPath: string) => {
      const sdId = await window.electronAPI.sd.create('Second SD', sdPath);
      return sdId;
    }, secondSdPath);

    console.log('[E2E] Second SD ID:', secondSdId);
    expect(secondSdId).not.toBe(firstSdId);

    // Wait for the SD to be fully initialized
    await page.waitForTimeout(2000);

    // Step 3: Get folders from the second SD
    const secondSdFolders = await page.evaluate(async (sdId: string) => {
      const folders = await window.electronAPI.folder.list(sdId);
      return folders.map((f: { id: string; name: string; sdId: string }) => ({
        id: f.id,
        name: f.name,
        sdId: f.sdId,
      }));
    }, secondSdId);

    console.log('[E2E] Second SD folders:', JSON.stringify(secondSdFolders, null, 2));
    expect(secondSdFolders.length).toBeGreaterThan(0);

    // Step 4: Verify folder IDs are DISTINCT between the two SDs
    const firstSdFolderIds = new Set(firstSdFolders.map((f: { id: string }) => f.id));
    const secondSdFolderIds = new Set(secondSdFolders.map((f: { id: string }) => f.id));

    // Check for any overlap in folder IDs
    const overlappingIds: string[] = [];
    for (const id of secondSdFolderIds) {
      if (firstSdFolderIds.has(id)) {
        overlappingIds.push(id);
      }
    }

    console.log('[E2E] First SD folder IDs:', Array.from(firstSdFolderIds));
    console.log('[E2E] Second SD folder IDs:', Array.from(secondSdFolderIds));
    console.log('[E2E] Overlapping IDs:', overlappingIds);

    // This is the key assertion - there should be NO overlapping folder IDs
    expect(overlappingIds).toHaveLength(0);

    // Step 5: Verify both SDs have the expected folder structure
    // Each SD should have 5 demo folders (Work, Projects, Personal, Ideas, Recipes)
    expect(firstSdFolders.length).toBe(5);
    expect(secondSdFolders.length).toBe(5);

    // Verify both SDs have folders with the same names but different IDs
    const firstSdFolderNames = new Set(firstSdFolders.map((f: { name: string }) => f.name));
    const secondSdFolderNames = new Set(secondSdFolders.map((f: { name: string }) => f.name));

    expect(firstSdFolderNames).toEqual(secondSdFolderNames);
    console.log('[E2E] Both SDs have the same folder structure with unique IDs - test passed!');
  });
});
