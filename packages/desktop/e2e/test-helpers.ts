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
 * Note: The note will be open in the editor after this function returns
 */
export async function createNoteViaAPI(
  ctx: TestContext,
  options: { title?: string; content?: string }
): Promise<{ noteId: string }> {
  const { page } = ctx;

  // Wait for app to be ready with the welcome note
  await page.waitForSelector('[data-testid="note-list-item"]', { timeout: 10000 });
  await page.waitForTimeout(1000);

  // If no specific content requested, use the welcome note
  if (!options.title && !options.content) {
    // Get the first note (welcome note)
    const noteId = await page.evaluate(() => {
      const firstNote = document.querySelector('[data-testid="note-list-item"]');
      return firstNote?.getAttribute('data-note-id') ?? '';
    });

    if (!noteId) {
      throw new Error('No notes found in note list');
    }

    // Click it to make sure it's selected and editor is open
    await page.click(`[data-testid="note-list-item"][data-note-id="${noteId}"]`);
    await page.waitForTimeout(500);

    // Wait for editor to be visible
    await page.waitForSelector('.ProseMirror', { timeout: 5000 });
    await page.waitForTimeout(500);

    return { noteId };
  }

  // Otherwise create a new note
  await page.click('button[title="Create note"]');
  await page.waitForTimeout(1500);

  // Wait for editor to appear
  await page.waitForSelector('.ProseMirror', { timeout: 5000 });
  await page.waitForTimeout(500);

  // Get the newly created note's ID
  const noteId = await page.evaluate(() => {
    // Get the selected note (MUI ListItemButton with selected adds Mui-selected class)
    const selectedNote = document.querySelector('[data-testid="note-list-item"].Mui-selected');
    if (selectedNote) {
      return selectedNote.getAttribute('data-note-id') ?? '';
    }
    // Fallback to first note
    const firstNote = document.querySelector('[data-testid="note-list-item"]');
    return firstNote?.getAttribute('data-note-id') ?? '';
  });

  if (!noteId) {
    throw new Error('Failed to get newly created note ID');
  }

  // Set content if provided
  if (options.title || options.content) {
    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.waitForTimeout(300);

    // Clear existing content (welcome note content)
    await page.keyboard.press('Meta+a');
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(200);

    // Type title and content
    if (options.title) {
      await page.keyboard.type(options.title);
      if (options.content) {
        await page.keyboard.press('Enter');
      }
    }
    if (options.content) {
      await page.keyboard.type(options.content);
    }
    await page.waitForTimeout(1000); // Wait for sync
  }

  return { noteId };
}

/**
 * Open a note in the editor by clicking it in the note list
 * Safe to call even if note is already open
 */
export async function openNoteInEditor(page: Page, noteId: string): Promise<void> {
  // Check if this note is already selected
  const isAlreadySelected = await page.evaluate((id) => {
    const noteItem = document.querySelector(`[data-testid="note-list-item"][data-note-id="${id}"]`);
    return noteItem?.classList.contains('Mui-selected') ?? false;
  }, noteId);

  // If not selected, click it
  if (!isAlreadySelected) {
    const noteItem = page.locator(`[data-testid="note-list-item"][data-note-id="${noteId}"]`);
    await noteItem.click();
    await page.waitForTimeout(500);
  }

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
