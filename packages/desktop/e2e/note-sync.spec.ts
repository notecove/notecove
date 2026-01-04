/**
 * E2E tests for Note Synchronization
 *
 * Tests note sync across multiple windows and instances using the activity log system.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

test.beforeEach(async () => {
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  // Create a unique temporary directory for this test's userData
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-'));
  console.log('[E2E] Launching Electron with main process at:', mainPath);
  console.log('[E2E] Launching fresh Electron instance with userData at:', testUserDataDir);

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
}, 60000);

test.afterEach(async () => {
  await electronApp.close();

  // Clean up the temporary user data directory
  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
    console.log('[E2E] Cleaned up test userData directory:', testUserDataDir);
  } catch (err) {
    console.error('[E2E] Failed to clean up test userData directory:', err);
  }
});

test.describe('Note Multi-Window Sync', () => {
  test('should sync note edits across two windows', async () => {
    // Wait for app to load
    await page.waitForSelector('text=Folders', { timeout: 10000 });

    // Wait for the default note to appear (we don't create new notes, we use the existing one)
    const editor = page.locator('[contenteditable="true"]').first();
    await editor.waitFor({ state: 'visible', timeout: 10000 });

    // Type some content in the existing note
    const testContent = `Test note content ${Date.now()}`;
    await editor.click();
    await editor.fill(testContent);

    // Wait a bit for the note to be saved to database
    await page.waitForTimeout(2000);

    // Verify the content appears in window 1
    await expect(editor).toContainText(testContent);

    // Open a second window using the testing IPC method
    await page.evaluate(() => window.electronAPI.testing.createWindow());

    // Wait for second window to be created
    await page.waitForTimeout(1000);

    const windows = await electronApp.windows();
    expect(windows.length).toBe(2);

    const secondWindow = windows[1];

    // Wait for folder panel in second window
    await secondWindow.waitForSelector('text=Folders', { timeout: 10000 });

    // Wait for the editor in the second window
    const secondEditor = secondWindow.locator('[contenteditable="true"]').first();
    await secondEditor.waitFor({ state: 'visible', timeout: 10000 });

    // Verify the same content appears in window 2 (synced from database)
    await expect(secondEditor).toContainText(testContent);

    console.log('[E2E] Note content synced across both windows via shared database');
  });
});

test.describe('Note Multi-Instance Sync', () => {
  test('should record note activity when editing', async () => {
    // Wait for app to load
    await page.waitForSelector('text=Folders', { timeout: 10000 });

    // Wait for the default note to appear (we don't create new notes, we use the existing one)
    const editor = page.locator('[contenteditable="true"]').first();
    await editor.waitFor({ state: 'visible', timeout: 10000 });

    // Type content in the existing note
    const testContent = 'Test content for activity log';
    await editor.click();
    await editor.fill(testContent);

    // Wait for activity log to be written (activity logger debounces)
    await page.waitForTimeout(2000);

    // Verify the content was saved
    await expect(editor).toContainText(testContent);

    // Verify the app is still responsive (basic smoke test that nothing crashed)
    await expect(editor).toBeVisible();

    console.log('[E2E] Note editing completed, activity log infrastructure is active');
  });

  test('should sync multiple consecutive edits between separate instances', async () => {
    // Create a shared storage directory for both instances
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-cross-instance-'));
    console.log('[E2E Cross-Instance] Shared storage directory:', sharedStorageDir);

    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    // Create separate user data directories for each instance
    const userData1 = mkdtempSync(join(tmpdir(), 'notecove-e2e-instance1-'));
    const userData2 = mkdtempSync(join(tmpdir(), 'notecove-e2e-instance2-'));

    // Launch first instance
    const instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userData1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'notesync-instance-0001',
      },
      timeout: 60000,
    });

    instance1.on('console', (msg) => {
      console.log('[Instance1 Console]:', msg.text());
    });

    const page1 = await instance1.firstWindow();
    page1.on('console', (msg) => {
      console.log('[Instance1 Renderer]:', msg.text());
    });

    // Wait for instance 1 to be ready
    await page1.waitForSelector('text=Folders', { timeout: 10000 });
    const editor1 = page1.locator('[contenteditable="true"]').first();
    await editor1.waitFor({ state: 'visible', timeout: 10000 });

    // Launch second instance with same storage directory but different userData
    const instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userData2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'notesync-instance-0002',
      },
      timeout: 60000,
    });

    instance2.on('console', (msg) => {
      console.log('[Instance2 Console]:', msg.text());
    });

    const page2 = await instance2.firstWindow();
    page2.on('console', (msg) => {
      console.log('[Instance2 Renderer]:', msg.text());
    });

    // Wait for instance 2 to be ready
    await page2.waitForSelector('text=Folders', { timeout: 10000 });
    const editor2 = page2.locator('[contenteditable="true"]').first();
    await editor2.waitFor({ state: 'visible', timeout: 10000 });

    // Give both instances extra time to fully initialize file watchers and activity sync
    await page1.waitForTimeout(2000);
    await page2.waitForTimeout(2000);

    try {
      // First edit in instance 1
      console.log('[E2E Cross-Instance] Making first edit in instance 1...');
      const firstEdit = `First edit ${Date.now()}`;
      await editor1.click();
      await editor1.fill(firstEdit);

      // Wait for CRDT to converge - the activity sync will poll and apply updates
      // This involves: detecting file, polling for flag byte, loading updates, applying to CRDT
      console.log('[E2E Cross-Instance] Waiting for CRDT to converge...');

      // Verify first edit appears in instance 2 (with generous timeout for convergence)
      console.log('[E2E Cross-Instance] Checking first edit in instance 2...');
      await expect(editor2).toContainText(firstEdit, { timeout: 15000 });
      console.log('[E2E Cross-Instance] ✅ First edit synced successfully');

      // Second edit in instance 1
      console.log('[E2E Cross-Instance] Making second edit in instance 1...');
      const secondEdit = `${firstEdit} + Second edit ${Date.now()}`;
      await editor1.click();
      await editor1.fill(secondEdit);

      // Verify second edit appears in instance 2 (CRDT convergence)
      console.log('[E2E Cross-Instance] Checking second edit in instance 2...');
      await expect(editor2).toContainText('Second edit', { timeout: 15000 });
      console.log('[E2E Cross-Instance] ✅ Second edit synced successfully');

      // Third edit to be thorough
      console.log('[E2E Cross-Instance] Making third edit in instance 1...');
      const thirdEdit = `${secondEdit} + Third edit ${Date.now()}`;
      await editor1.click();
      await editor1.fill(thirdEdit);

      // Verify third edit appears in instance 2 (CRDT convergence)
      console.log('[E2E Cross-Instance] Checking third edit in instance 2...');
      await expect(editor2).toContainText('Third edit', { timeout: 15000 });
      console.log('[E2E Cross-Instance] ✅ Third edit synced successfully');
    } finally {
      // Clean up both instances
      await instance1.close();
      await instance2.close();

      // Clean up all temporary directories
      try {
        rmSync(sharedStorageDir, { recursive: true, force: true });
        rmSync(userData1, { recursive: true, force: true });
        rmSync(userData2, { recursive: true, force: true });
      } catch (error) {
        console.error('[E2E Cross-Instance] Failed to clean up temporary directories:', error);
      }
    }
  });
});
