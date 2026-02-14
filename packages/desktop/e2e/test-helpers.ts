/**
 * E2E Test Helpers
 *
 * Shared utilities for Electron E2E tests
 */

import { Page, _electron as electron } from '@playwright/test';
import { ElectronApplication } from 'playwright';
import { join, resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';

export interface TestContext {
  electronApp: ElectronApplication;
  page: Page;
  testUserDataDir: string;
  cleanup: () => Promise<void>;
}

/**
 * Set up a fresh Electron app instance for testing
 */
export async function setupTest(): Promise<TestContext> {
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
  const testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-'));

  console.log('[E2E] Launching Electron with main process at:', mainPath);
  console.log('[E2E] Using fresh userData directory:', testUserDataDir);

  const electronApp = await electron.launch({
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

  const appPage = await electronApp.firstWindow();

  // Wait for app to initialize
  await appPage.waitForLoadState('domcontentloaded');
  await appPage.waitForTimeout(2000);

  const cleanup = async () => {
    try {
      await Promise.race([
        electronApp.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
      ]);
    } catch (error) {
      console.error('[E2E] Error closing Electron app:', error);
    }

    try {
      rmSync(testUserDataDir, { recursive: true, force: true });
    } catch (error) {
      console.error('[E2E] Error removing test directory:', error);
    }
  };

  return {
    electronApp,
    page: appPage,
    testUserDataDir,
    cleanup,
  };
}

/**
 * Get or create a note and return its ID
 * Uses the welcome note if title/content not specified
 */
export async function createNoteViaAPI(
  ctx: TestContext,
  options: { title?: string; content?: string }
): Promise<{ noteId: string }> {
  const { page } = ctx;

  // If no specific content requested, use the welcome note
  if (!options.title && !options.content) {
    // Get the first note (welcome note)
    const noteId = await page.evaluate(() => {
      const firstNote = document.querySelector('[data-testid^="note-item-"]');
      return firstNote?.getAttribute('data-testid')?.replace('note-item-', '') ?? '';
    });

    if (!noteId) {
      throw new Error('No notes found in note list');
    }

    // Click it to make sure it's selected
    await page.click(`[data-testid="note-item-${noteId}"]`);
    await page.waitForTimeout(500);

    return { noteId };
  }

  // Otherwise create a new note
  await page.click('button[title="Create note"]');
  await page.waitForTimeout(1000);

  // Get the newly created note's ID
  const noteId = await page.evaluate(() => {
    // Get the first note in the list (most recently created)
    const firstNote = document.querySelector('[data-testid^="note-item-"]');
    return firstNote?.getAttribute('data-testid')?.replace('note-item-', '') ?? '';
  });

  if (!noteId) {
    throw new Error('Failed to get newly created note ID');
  }

  // Set content if provided
  const editor = page.locator('.ProseMirror');
  await editor.click();
  await page.waitForTimeout(300);

  // Clear existing content
  await page.keyboard.press('Meta+a');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(100);

  // Type title and content
  if (options.title) {
    await page.keyboard.type(options.title);
    await page.keyboard.press('Enter');
  }
  if (options.content) {
    await page.keyboard.type(options.content);
  }
  await page.waitForTimeout(1000); // Wait for sync

  return { noteId };
}

/**
 * Open a note in the editor by clicking it in the note list
 */
export async function openNoteInEditor(page: Page, noteId: string): Promise<void> {
  // Click the note in the note list
  const noteItem = page.locator(`[data-testid="note-item-${noteId}"]`);
  await noteItem.click();
  await page.waitForTimeout(500);

  // Wait for editor to be ready
  await page.waitForSelector('.ProseMirror', { timeout: 5000 });
  await page.waitForTimeout(500);
}

/**
 * Wait for the editor to settle after changes
 */
export async function waitForEditorToSettle(page: Page): Promise<void> {
  // Wait for editor to be present
  await page.waitForSelector('.ProseMirror', { timeout: 5000 });

  // Wait for any pending updates
  await page.waitForTimeout(1000);
}
