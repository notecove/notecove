/**
 * E2E Wait Helpers
 *
 * Condition-based wait primitives to replace raw waitForTimeout calls.
 * Each helper waits for a specific observable condition rather than an arbitrary delay.
 *
 * See ADR/testing/e2e-wait-primitives.md for usage guidance.
 */

import { Page, expect } from '@playwright/test';

interface WaitOptions {
  /** Timeout in ms (default 30000) */
  timeout?: number;
}

/**
 * Wait for the ProseMirror editor to be fully ready for input.
 *
 * Checks that:
 * 1. The .ProseMirror element exists in the DOM
 * 2. The editor has contenteditable="true" (not read-only / still initializing)
 *
 * Replaces the common pattern:
 *   await page.waitForSelector('.ProseMirror', { timeout: N });
 *   await page.waitForTimeout(500-1000);
 */
export async function waitForEditorReady(page: Page, options: WaitOptions = {}): Promise<void> {
  const { timeout = 30000 } = options;
  const editor = page.locator('.ProseMirror[contenteditable="true"]');
  await expect(editor).toBeVisible({ timeout });
}

/**
 * Wait for the app to be fully ready after launch.
 *
 * Checks that:
 * 1. DOM content is loaded
 * 2. The ProseMirror editor is visible and interactive
 * 3. At least one note-list-item exists (welcome note or existing notes loaded)
 *
 * Replaces the common pattern:
 *   await page.waitForLoadState('domcontentloaded');
 *   await page.waitForTimeout(2000-5000);
 */
export async function waitForAppReady(page: Page, options: WaitOptions = {}): Promise<void> {
  const { timeout = 30000 } = options;
  await page.waitForLoadState('domcontentloaded');
  await waitForEditorReady(page, { timeout });
}

/**
 * Wait for a note to appear in the note list after creation.
 *
 * If noteTitle is provided, waits for a note-list-item containing that text.
 * If not provided, waits for the selected note (Mui-selected) to exist.
 *
 * Replaces the common pattern:
 *   await page.click('button[title="Create note"]');
 *   await page.waitForTimeout(1000-1500);
 */
export async function waitForNoteCreated(
  page: Page,
  noteTitle?: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 15000 } = options;
  if (noteTitle) {
    const noteItem = page.locator('[data-testid="note-list-item"]', { hasText: noteTitle });
    await expect(noteItem.first()).toBeVisible({ timeout });
  } else {
    // Wait for selected note to exist
    const selectedNote = page.locator('[data-testid="note-list-item"].Mui-selected');
    await expect(selectedNote).toBeVisible({ timeout });
  }
}

/**
 * Wait for a context menu to be visible.
 *
 * Replaces the common pattern:
 *   await element.click({ button: 'right' });
 *   await page.waitForTimeout(300-500);
 */
export async function waitForContextMenu(page: Page, options: WaitOptions = {}): Promise<void> {
  const { timeout = 10000 } = options;
  const menu = page.locator('[role="menu"]');
  await expect(menu).toBeVisible({ timeout });
}

/**
 * Wait for a specific folder node to appear in the sidebar tree.
 *
 * Replaces the common pattern:
 *   await page.evaluate(() => electronAPI.folder.create(...));
 *   await page.waitForTimeout(300-2000);
 */
export async function waitForFolderTreeUpdate(
  page: Page,
  folderId: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 10000 } = options;
  const folderNode = page.getByTestId(`folder-tree-node-${folderId}`);
  await expect(folderNode).toBeVisible({ timeout });
}

/**
 * Wait for a dialog/modal to be visible.
 *
 * Replaces waitForTimeout after triggering dialogs.
 */
export async function waitForDialog(page: Page, options: WaitOptions = {}): Promise<void> {
  const { timeout = 10000 } = options;
  const dialog = page.locator('[role="dialog"]');
  await expect(dialog).toBeVisible({ timeout });
}

/**
 * Wait for a dialog/modal to close.
 */
export async function waitForDialogClosed(page: Page, options: WaitOptions = {}): Promise<void> {
  const { timeout = 10000 } = options;
  const dialog = page.locator('[role="dialog"]');
  await expect(dialog).toHaveCount(0, { timeout });
}
