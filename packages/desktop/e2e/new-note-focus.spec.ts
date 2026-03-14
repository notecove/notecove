/**
 * E2E tests for new note editor focus behavior
 *
 * When a new note is created, the editor should automatically be focused
 * so the user can immediately start typing.
 */

import { test, expect } from './fixtures';
import { waitForEditorReady, KEYBOARD_SETTLE } from './utils/e2e-wait-helpers';

test.describe('New Note Focus', () => {
  test.describe.configure({ mode: 'serial' });

  test('should focus editor when creating new note via button', async ({ page }) => {
    // Wait for the app to be fully loaded
    await waitForEditorReady(page);

    // Click the create note button
    const createButton = page.getByTitle('Create note');
    await createButton.click();

    // Wait for the note to be created and editor to re-initialize
    await waitForEditorReady(page);

    // Verify focus directly: the active element should be inside the ProseMirror editor
    const isFocused = await page.evaluate(() => {
      const proseMirror = document.querySelector('.ProseMirror');
      return (
        proseMirror === document.activeElement ||
        (proseMirror?.contains(document.activeElement) ?? false)
      );
    });
    expect(isFocused).toBe(true);

    // The editor should be focused - verify by checking we can type immediately
    // Type some text without clicking the editor first
    const testText = 'Focus Test Title';
    await page.keyboard.type(testText);

    // Verify the text was typed into the editor
    const editor = page.locator('.ProseMirror');
    await expect(editor).toContainText(testText, { timeout: 5000 });
  });

  // Note: Menu keyboard shortcuts (Cmd+N) don't work reliably in Playwright with Electron
  // because menu shortcuts are handled by the main process, not the renderer.
  // The button test above covers the same focus functionality.
  test.skip('should focus editor when creating new note via keyboard shortcut', async ({
    page,
  }) => {
    // Wait for the app to be fully loaded
    await waitForEditorReady(page);

    // Use Cmd+N (or Ctrl+N on Windows/Linux) to create a new note
    const isMac = process.platform === 'darwin';
    if (isMac) {
      await page.keyboard.press('Meta+n');
    } else {
      await page.keyboard.press('Control+n');
    }

    // Wait for the note to be created and editor to initialize and focus
    await waitForEditorReady(page);

    // The editor should be focused - verify by checking we can type immediately
    // Type some text without clicking the editor first
    const testText = 'Keyboard Shortcut Focus Test';
    await page.keyboard.type(testText);

    // Verify the text was typed into the editor
    const editor = page.locator('.ProseMirror');
    await expect(editor).toContainText(testText, { timeout: 5000 });
  });

  test('should have cursor at beginning of H1 heading', async ({ page }) => {
    // Wait for the app to be fully loaded
    await waitForEditorReady(page);

    // Click the create note button
    const createButton = page.getByTitle('Create note');
    await createButton.click();

    // Wait for the note to be created and editor to re-initialize
    await waitForEditorReady(page);

    // Wait for the H1 heading to be present and cursor to settle into it
    const h1 = page.locator('.ProseMirror h1');
    await expect(h1).toBeVisible({ timeout: 5000 });
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for cursor positioning completion

    // Type a title - it should go into the H1 heading
    const testTitle = 'My Test Note Title';
    await page.keyboard.type(testTitle);

    // Verify the text is in an H1 element
    await expect(h1).toBeVisible();
    const h1Content = await h1.textContent();
    expect(h1Content).toContain(testTitle);
  });
});
