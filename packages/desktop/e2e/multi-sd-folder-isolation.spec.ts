/**
 * E2E tests for Multi-SD Folder Isolation
 *
 * Verifies that when adding a second SD, folders are created with unique IDs
 * and don't cause duplicates in the folder tree UI.
 *
 * Bug: Demo folders were created with hardcoded IDs (folder-1, folder-2, etc.)
 * causing duplicate folder IDs across SDs.
 *
 * Note: Demo folders are no longer auto-created, so this test manually creates
 * folders in each SD and verifies they have unique IDs.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { getFirstSdId } from './utils/sd-helpers';
import { createDemoFolders } from './utils/folder-helpers';
import { waitForAppReady, SD_INIT_SETTLE } from './utils/e2e-wait-helpers';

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
    await waitForAppReady(page);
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
    // Step 1: Get the first SD and create demo folders in it
    const firstSdId = await getFirstSdId(page);
    console.log('[E2E] First SD ID:', firstSdId);

    // Create demo folders in first SD
    const firstSdFolderIds = await createDemoFolders(page, firstSdId);
    console.log('[E2E] First SD folder IDs:', firstSdFolderIds);

    // Step 2: Create a second SD
    const secondSdId = await page.evaluate(async (sdPath: string) => {
      const sdId = await window.electronAPI.sd.create('Second SD', sdPath);
      return sdId;
    }, secondSdPath);

    console.log('[E2E] Second SD ID:', secondSdId);
    expect(secondSdId).not.toBe(firstSdId);

    // Wait for the SD to be fully initialized on disk — no observable signal for filesystem setup
    await page.waitForTimeout(SD_INIT_SETTLE);

    // Step 3: Create demo folders in second SD (same structure, should get different IDs)
    const secondSdFolderIds = await createDemoFolders(page, secondSdId);
    console.log('[E2E] Second SD folder IDs:', secondSdFolderIds);

    // Step 4: Verify folder IDs are DISTINCT between the two SDs
    const firstIds = new Set(Object.values(firstSdFolderIds));
    const secondIds = new Set(Object.values(secondSdFolderIds));

    // Check for any overlap in folder IDs
    const overlappingIds: string[] = [];
    for (const id of secondIds) {
      if (firstIds.has(id)) {
        overlappingIds.push(id);
      }
    }

    console.log('[E2E] First SD folder IDs:', Array.from(firstIds));
    console.log('[E2E] Second SD folder IDs:', Array.from(secondIds));
    console.log('[E2E] Overlapping IDs:', overlappingIds);

    // This is the key assertion - there should be NO overlapping folder IDs
    expect(overlappingIds).toHaveLength(0);

    // Step 5: Verify both SDs have the same folder structure (5 folders each)
    expect(Object.keys(firstSdFolderIds).length).toBe(5);
    expect(Object.keys(secondSdFolderIds).length).toBe(5);

    console.log('[E2E] Both SDs have the same folder structure with unique IDs - test passed!');
  });
});
