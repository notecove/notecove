/**
 * E2E tests: wide page mode (GitHub issue #40).
 *
 * The toolbar toggle removes the editor's fixed max-width for one note. The choice is
 * per note and local-only; notes without a choice follow Settings → Appearance →
 * "Default page width".
 */

import { test, expect } from './fixtures';
import { captureNoteIdForNewNoteWait, waitForAppReady } from './utils/e2e-wait-helpers';
import type { ElectronApplication, Page } from 'playwright';
import { createProject, createTask, getFirstSdId } from './cross-machine-sync-helpers';

const NORMAL_MAX_WIDTH = 750;
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

async function enlargeWindow(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1900, 1000);
  });
}

const editorWidth = (page: Page): Promise<number> =>
  page.evaluate(() => document.querySelector('.ProseMirror')?.getBoundingClientRect().width ?? 0);

/** Creates a note, types text, and returns its id */
async function createNote(page: Page, text: string): Promise<string> {
  const waitForNew = await captureNoteIdForNewNoteWait(page);
  await page.click('button[title="Create note"]');
  await waitForNew();
  const editor = page.locator('.ProseMirror[contenteditable="true"]').first();
  await editor.click();
  await page.keyboard.insertText(text);
  await expect(editor).toContainText(text);
  const id = await page
    .locator('[data-testid="note-list-item"].Mui-selected')
    .getAttribute('data-note-id');
  if (!id) throw new Error('no selected note id');
  return id;
}

test.describe('Wide page mode', () => {
  test.beforeEach(async ({ page, electronApp }) => {
    await waitForAppReady(page);
    await enlargeWindow(electronApp);
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeGreaterThan(1600);
  });

  test('toolbar toggle widens the editor and reverts, keeping content', async ({ page }) => {
    await createNote(page, 'wide note content');
    await expect.poll(() => editorWidth(page)).toBeLessThanOrEqual(NORMAL_MAX_WIDTH + 1);

    await page.getByTestId('wide-page-toggle').click();
    await expect.poll(() => editorWidth(page)).toBeGreaterThan(NORMAL_MAX_WIDTH + 100);
    await expect(page.getByTestId('wide-page-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.ProseMirror').first()).toContainText('wide note content');

    await page.getByTestId('wide-page-toggle').click();
    await expect.poll(() => editorWidth(page)).toBeLessThanOrEqual(NORMAL_MAX_WIDTH + 1);
    await expect(page.getByTestId('wide-page-toggle')).toHaveAttribute('aria-pressed', 'false');
  });

  test('choice is per note and persists after navigating away and back', async ({ page }) => {
    const firstId = await createNote(page, 'first note');
    await page.getByTestId('wide-page-toggle').click();
    await expect.poll(() => editorWidth(page)).toBeGreaterThan(NORMAL_MAX_WIDTH + 100);

    await createNote(page, 'second note');
    // The second note has no stored choice: normal width
    await expect.poll(() => editorWidth(page)).toBeLessThanOrEqual(NORMAL_MAX_WIDTH + 1);

    await page.locator(`[data-testid="note-list-item"][data-note-id="${firstId}"]`).click();
    await expect(page.locator('.ProseMirror').first()).toContainText('first note');
    await expect.poll(() => editorWidth(page)).toBeGreaterThan(NORMAL_MAX_WIDTH + 100);
  });

  test('default page width setting applies to notes without their own choice', async ({ page }) => {
    await createNote(page, 'follows default');
    await expect.poll(() => editorWidth(page)).toBeLessThanOrEqual(NORMAL_MAX_WIDTH + 1);

    await page.keyboard.press(`${MOD}+,`);
    await page.locator('button[role="tab"]', { hasText: 'Appearance' }).click();
    await page.getByTestId('default-page-width-select').click();
    await page.getByRole('option', { name: 'Wide' }).click();
    await page.keyboard.press('Escape');

    await expect.poll(() => editorWidth(page)).toBeGreaterThan(NORMAL_MAX_WIDTH + 100);
  });
  test('task description editor has its own wide page toggle', async ({ page }) => {
    const sdId = await getFirstSdId(page);
    const project = await createProject(page, sdId, 'Wide Project', 'WDP');
    const task = await createTask(page, project.id, 'Wide Task');

    const tasksButton = page.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
    }
    await page.locator(`[data-testid="task-card-${task.id}"]`).click();

    const toggle = page.getByTestId('wide-page-toggle');
    await expect(toggle).toBeVisible({ timeout: 10000 });
    await expect(toggle).toBeEnabled();
    await expect.poll(() => editorWidth(page)).toBeLessThanOrEqual(NORMAL_MAX_WIDTH + 1);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => editorWidth(page)).toBeGreaterThan(NORMAL_MAX_WIDTH + 100);
  });
});
