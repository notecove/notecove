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
 * Create a note via IPC API
 */
export async function createNoteViaAPI(
  ctx: TestContext,
  options: { title?: string; content?: string }
): Promise<{ noteId: string }> {
  const { page } = ctx;

  const noteId = await page.evaluate(
    async ({ title, content }) => {
      // Get active SD
      const sdId = await window.electronAPI.sd.getActive();
      if (!sdId) {
        throw new Error('No active SD');
      }

      // Create note via IPC
      const noteId = await window.electronAPI.note.createNote(sdId);

      // Update note content if provided
      if (title || content) {
        const noteContent = `<h1>${title || 'Untitled'}</h1>${content || ''}`;
        await window.electronAPI.note.updateNote(noteId, {
          content: noteContent,
          contentText: title || '',
        });
      }

      return noteId;
    },
    { title: options.title, content: options.content }
  );

  return { noteId };
}

/**
 * Open a note in the editor
 */
export async function openNoteInEditor(page: Page, noteId: string): Promise<void> {
  await page.evaluate(async (id) => {
    await window.electronAPI.note.openNote(id);
  }, noteId);

  await page.waitForTimeout(500);
}

/**
 * Wait for the editor to settle after changes
 */
export async function waitForEditorToSettle(page: Page): Promise<void> {
  // Wait for editor to be present
  await page.waitForSelector('.ProseMirror', { timeout: 5000 });

  // Wait for any pending updates
  await page.waitForTimeout(500);

  // Check if editor is ready
  await page.evaluate(() => {
    const editor = (window as any).__testEditor;
    if (!editor) {
      throw new Error('Editor not initialized');
    }
  });
}
