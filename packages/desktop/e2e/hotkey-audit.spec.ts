/**
 * E2E tests for keyboard shortcut audit
 *
 * Systematically tests all documented and implemented keyboard shortcuts
 * to identify which ones crash, error, do nothing, or do the wrong thing.
 *
 * Menu accelerators are triggered via IPC since Playwright can't intercept
 * Electron's native menu system (handled by the main process, not renderer).
 * Renderer-level shortcuts (useMenuHandlers keydown listeners, TipTap editor
 * shortcuts) are tested via page.keyboard.press().
 */

import { test, expect } from './fixtures';
import {
  waitForAppReady,
  waitForEditorReady,
  KEYBOARD_SETTLE,
  waitForDialog,
} from './utils/e2e-wait-helpers';
import { sendMenuEvent } from './utils/app-menu';
import { createTestProjectWithTask } from './utils/sd-helpers';
import type { Page } from 'playwright';

test.describe('Hotkey Audit: Menu Commands via IPC', () => {
  test.beforeEach(async ({ page }) => {
    await waitForAppReady(page);
  });

  test('Cmd+N (New Note) — menu:new-note should create a note', async ({ page, electronApp }) => {
    // Count notes before
    const notesBefore = await page.locator('[data-testid="note-list-item"]').count();

    // Trigger note creation via the custom event (same path as Cmd+N → IPC → event)
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('notecove:createNote'));
    });

    // App should still be responsive
    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor).toBeVisible({ timeout: 10000 });

    // A new note should have been created
    await expect(async () => {
      const notesAfter = await page.locator('[data-testid="note-list-item"]').count();
      expect(notesAfter).toBeGreaterThan(notesBefore);
    }).toPass({ timeout: 10000 });
  });

  test('Cmd+Shift+F (Find Note) — menu:find should open global search', async ({
    page,
    electronApp,
  }) => {
    // Also test via renderer keydown (Shift+Meta+f)
    await page.keyboard.press('Shift+Meta+f');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // The search input in the notes list should be focused
    const searchInput = page.locator('input[placeholder*="Search"]').first();
    await expect(searchInput).toBeVisible({ timeout: 5000 });
  });

  test('Cmd+F (Find in Editor) — menu:find-in-note should open search panel', async ({
    page,
    electronApp,
  }) => {
    await waitForEditorReady(page);

    // Test via renderer keydown handler
    await page.keyboard.press('Meta+f');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Search panel should appear
    const searchPanel = page.locator('[data-testid="search-panel"], input[placeholder*="Find"]');
    await expect(searchPanel.first()).toBeVisible({ timeout: 5000 });
  });

  test('Cmd+, (Settings) — should open settings', async ({ page }) => {
    // Test via renderer keydown handler
    await page.keyboard.press('Meta+,');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Settings dialog should appear
    const settingsDialog = page.locator('text=Settings').first();
    await expect(settingsDialog).toBeVisible({ timeout: 5000 });
  });

  test('Cmd+Alt+H (View History) — should toggle history panel', async ({ page }) => {
    await waitForEditorReady(page);

    // Test via renderer keydown handler
    await page.keyboard.press('Alt+Meta+h');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // History panel should appear
    const historyPanel = page.locator('text=History').first();
    await expect(historyPanel).toBeVisible({ timeout: 5000 });
  });

  test('Cmd+Shift+1 (Toggle Folder Panel) — menu:toggle-folder-panel should not crash', async ({
    page,
    electronApp,
  }) => {
    // Send the toggle event — we mainly want to verify it doesn't crash
    await sendMenuEvent(electronApp, 'menu:toggle-folder-panel');
    await page.waitForTimeout(1000);

    // App should still be responsive
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });

    // Toggle back (restore state)
    await sendMenuEvent(electronApp, 'menu:toggle-folder-panel');
    await page.waitForTimeout(1000);
  });

  test('Cmd+Shift+0 (Toggle Notes List) — menu:toggle-notes-list-panel should not crash', async ({
    page,
    electronApp,
  }) => {
    // Send the toggle event — verify it doesn't crash
    await sendMenuEvent(electronApp, 'menu:toggle-notes-list-panel');
    await page.waitForTimeout(1000);

    // App should still be responsive
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });

    // Toggle back (restore state)
    await sendMenuEvent(electronApp, 'menu:toggle-notes-list-panel');
    await page.waitForTimeout(1000);
  });

  test('Cmd+Shift+D (Toggle Dark Mode) — menu:toggle-dark-mode should not crash', async ({
    page,
    electronApp,
  }) => {
    // Just verify it doesn't crash
    await sendMenuEvent(electronApp, 'menu:toggle-dark-mode');
    await page.waitForTimeout(KEYBOARD_SETTLE * 2);

    // App should still be responsive
    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor).toBeVisible({ timeout: 5000 });
  });

  test('Cmd+P (Print) — menu:print should not crash without note', async ({
    page,
    electronApp,
  }) => {
    await waitForEditorReady(page);

    // Trigger print (will open print preview window)
    await sendMenuEvent(electronApp, 'menu:print');
    await page.waitForTimeout(KEYBOARD_SETTLE * 5);

    // App should still be responsive (no crash)
    // Close any extra windows that may have opened
    const windows = await electronApp.windows();
    if (windows.length > 1) {
      // Close the print preview window
      const lastWindow = windows[windows.length - 1];
      await lastWindow.close();
    }
  });

  test('Cmd+P (Print) — with a task selected should open a task print preview (gh#104)', async ({
    page,
    electronApp,
  }) => {
    await waitForEditorReady(page);

    const { task } = await createTestProjectWithTask(page, {
      projectName: 'Hotkey Audit Task Print',
      slugPrefix: `HKPRT${Date.now() % 100000}`,
      taskTitle: 'Hotkey Print Task',
    });

    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }
    const taskCard = page.locator(`[data-testid="task-card-${task.id}"]`);
    await taskCard.waitFor({ state: 'visible', timeout: 15000 });
    await taskCard.click();
    await expect(page.locator('[data-testid="task-detail-panel"]')).toBeVisible({
      timeout: 10000,
    });

    const windowPromise = electronApp.waitForEvent('window', { timeout: 15000 });
    await sendMenuEvent(electronApp, 'menu:print');
    const printWindow = await windowPromise;
    await printWindow.waitForLoadState('domcontentloaded');

    // App should still be responsive (no crash), and the opened window should show
    // the selected task, not a blank/erroring preview.
    await expect(
      printWindow.getByRole('heading', { level: 2, name: 'Hotkey Print Task' })
    ).toBeVisible({ timeout: 10000 });

    await printWindow.close();
  });

  test('Cmd+Shift+E (Export) — menu:export-selected-notes should not crash', async ({
    page,
    electronApp,
  }) => {
    await waitForEditorReady(page);

    await sendMenuEvent(electronApp, 'menu:export-selected-notes');
    await page.waitForTimeout(KEYBOARD_SETTLE * 3);

    // App should still be responsive
    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor).toBeVisible({ timeout: 5000 });
  });

  test('Cmd+Shift+P (Present) — menu:present should not crash', async ({ page, electronApp }) => {
    await waitForEditorReady(page);

    await sendMenuEvent(electronApp, 'menu:present');
    await page.waitForTimeout(KEYBOARD_SETTLE * 5);

    // App should still be responsive — close any presentation window
    const windows = await electronApp.windows();
    if (windows.length > 1) {
      const lastWindow = windows[windows.length - 1];
      await lastWindow.close();
    }
  });
});

test.describe('Hotkey Audit: Editor Shortcuts (TipTap)', () => {
  test.beforeEach(async ({ page }) => {
    await waitForAppReady(page);
    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor).toBeVisible({ timeout: 10000 });
    await editor.click();
    await page.waitForTimeout(KEYBOARD_SETTLE);
  });

  test('Bold (Cmd+B) should toggle bold', async ({ page }) => {
    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Meta+b');
    await page.keyboard.type('bold text');
    await page.keyboard.press('Meta+b');

    const editor = page.locator('.ProseMirror');
    const boldElement = editor.locator('strong', { hasText: 'bold text' });
    await expect(boldElement).toBeVisible({ timeout: 5000 });
  });

  test('Italic (Cmd+I) should toggle italic', async ({ page }) => {
    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Meta+i');
    await page.keyboard.type('italic text');
    await page.keyboard.press('Meta+i');

    const editor = page.locator('.ProseMirror');
    const italicElement = editor.locator('em', { hasText: 'italic text' });
    await expect(italicElement).toBeVisible({ timeout: 5000 });
  });

  test('Underline (Cmd+U) should toggle underline', async ({ page }) => {
    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Meta+u');
    await page.keyboard.type('underline text');
    await page.keyboard.press('Meta+u');

    const editor = page.locator('.ProseMirror');
    const underlineElement = editor.locator('u, [style*="underline"]', {
      hasText: 'underline text',
    });
    await expect(underlineElement).toBeVisible({ timeout: 5000 });
  });

  test('Strikethrough (Cmd+Shift+X) should toggle', async ({ page }) => {
    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Meta+x');
    await page.keyboard.type('strike text');
    await page.keyboard.press('Shift+Meta+x');

    const editor = page.locator('.ProseMirror');
    const strikeElement = editor.locator('s').filter({ hasText: 'strike text' });
    await expect(strikeElement).toBeVisible({ timeout: 5000 });
  });

  test('Code (Cmd+E) should toggle inline code', async ({ page }) => {
    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Meta+e');
    await page.keyboard.type('code text');
    await page.keyboard.press('Meta+e');

    const editor = page.locator('.ProseMirror');
    const codeElement = editor.locator('code', { hasText: 'code text' });
    await expect(codeElement).toBeVisible({ timeout: 5000 });
  });

  test('Heading 1 (Cmd+Alt+1) should set heading', async ({ page }) => {
    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Alt+Meta+1');
    await page.keyboard.type('heading text');

    const editor = page.locator('.ProseMirror');
    const h1 = editor.locator('h1', { hasText: 'heading text' });
    await expect(h1).toBeVisible({ timeout: 5000 });
  });

  test('Bullet list (Cmd+Shift+8) should create list', async ({ page }) => {
    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Meta+8');
    await page.keyboard.type('list item');

    const editor = page.locator('.ProseMirror');
    const listItem = editor.locator('ul li', { hasText: 'list item' });
    await expect(listItem).toBeVisible({ timeout: 5000 });
  });

  test('Task list (Cmd+Shift+9) should create task list', async ({ page }) => {
    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Meta+9');
    await page.keyboard.type('task item');

    const editor = page.locator('.ProseMirror');
    // Task list items have data-type="taskItem" or similar
    const taskItem = editor.locator('[data-type="taskItem"], [data-checked]').first();
    await expect(taskItem).toBeVisible({ timeout: 5000 });
  });

  test('Alt+Up/Down (Move Block) should reorder', async ({ page }) => {
    const editor = page.locator('.ProseMirror');

    // Type two paragraphs
    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.type('FIRST_PARA');
    await page.keyboard.press('Enter');
    await page.keyboard.type('SECOND_PARA');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Cursor is on SECOND_PARA — move it up
    await page.keyboard.press('Alt+ArrowUp');

    // Get text content and verify order changed. The reorder is applied via
    // a ProseMirror transaction, so under load the DOM may not have settled
    // by the time a single fixed-delay read would check it — poll instead.
    await expect(async () => {
      const text = await editor.textContent();
      const firstIdx = text?.indexOf('FIRST_PARA') ?? -1;
      const secondIdx = text?.indexOf('SECOND_PARA') ?? -1;
      // SECOND_PARA should now appear before FIRST_PARA
      expect(secondIdx).toBeLessThan(firstIdx);
    }).toPass({ timeout: 10000 });
  });

  test('Cmd+K (Link) should open link editor', async ({ page }) => {
    const editor = page.locator('.ProseMirror');

    // Type some text and select it
    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.type('link text');
    // Select the text
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Press Cmd+K
    await page.keyboard.press('Meta+k');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Link editor popup should appear (look for URL input)
    const linkInput = page
      .locator(
        'input[placeholder*="URL"], input[placeholder*="url"], input[placeholder*="link"], input[type="url"]'
      )
      .first();
    await expect(linkInput).toBeVisible({ timeout: 5000 });
  });

  test('Cmd+. (Toggle Collapse) should toggle heading collapse', async ({ page }) => {
    const editor = page.locator('.ProseMirror');

    // Create a heading. Meta+ArrowDown moves the caret to the document end (Meta+End only
    // scrolls on macOS), so Alt+Meta+2 never toggles an existing heading off.
    await page.keyboard.press('Meta+ArrowDown');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Alt+Meta+2');
    await page.keyboard.type('Collapsible Heading');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Content under heading');

    // Move cursor back to the heading line
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Toggle collapse
    await page.keyboard.press('Meta+.');
    await page.waitForTimeout(KEYBOARD_SETTLE * 3);

    // The heading wrapper should have data-collapsed="true"
    // CollapsibleHeading renders a wrapper div around the heading with data-collapsed attribute
    const collapsedWrapper = editor.locator('[data-collapsed="true"]').first();
    await expect(collapsedWrapper).toBeVisible({ timeout: 5000 });
  });

  test('Cmd+Shift+C (Toggle Code Block) should create code block', async ({ page }) => {
    const editor = page.locator('.ProseMirror');

    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Meta+c');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // A code block should appear
    const codeBlock = editor.locator('pre code, pre.hljs, [data-type="codeBlock"]').first();
    await expect(codeBlock).toBeVisible({ timeout: 5000 });
  });

  test('Undo (Cmd+Z) and Redo (Cmd+Shift+Z) should work', async ({ page }) => {
    const editor = page.locator('.ProseMirror');

    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await editor.pressSequentially('UNDO_TEST', { delay: 50 });
    await expect(editor).toContainText('UNDO_TEST');

    await page.keyboard.press('Meta+z');
    await expect(editor).not.toContainText('UNDO_TEST', { timeout: 5000 });

    await page.keyboard.press('Shift+Meta+z');
    await expect(editor).toContainText('UNDO_TEST', { timeout: 5000 });
  });

  test('Select All (Cmd+A) should select all text', async ({ page }) => {
    const editor = page.locator('.ProseMirror');

    await page.keyboard.press('Meta+a');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Verify selection exists by typing over it
    const originalText = await editor.textContent();
    await page.keyboard.type('REPLACED');

    const newText = await editor.textContent();
    expect(newText).toContain('REPLACED');
    // Original content should be gone (replaced by select all + type)
    if (originalText && originalText.length > 10) {
      expect(newText?.length).toBeLessThan(originalText.length);
    }

    // Undo the replacement
    await page.keyboard.press('Meta+z');
  });
});

test.describe('Hotkey Audit: Search Panel Shortcuts', () => {
  test('Enter/Shift+Enter should navigate find results', async ({ page }) => {
    await waitForAppReady(page);
    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor).toBeVisible({ timeout: 10000 });

    // Type some repeated text to search for
    await editor.click();
    await page.keyboard.press('Meta+End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Enter');
    await page.keyboard.type('findme findme findme');

    // Open search panel via Cmd+F
    await page.keyboard.press('Meta+f');
    await page.waitForTimeout(KEYBOARD_SETTLE * 3);

    // Find the search input in the in-editor search panel
    const searchInput = page
      .locator('[data-testid="search-panel"] input, [data-testid="search-input"]')
      .first();
    // Fall back to any visible Find input if testid doesn't exist
    const fallbackInput = page.locator('input[placeholder*="Find"]').first();
    const input = (await searchInput.count()) > 0 ? searchInput : fallbackInput;
    await expect(input).toBeVisible({ timeout: 5000 });
    await input.fill('findme');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Enter should find next (no crash)
    await input.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Shift+Enter should find previous (no crash)
    await input.press('Shift+Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Escape should close search panel — press via the input element's keydown
    await input.press('Escape');
    await page.waitForTimeout(KEYBOARD_SETTLE * 5);

    // Verify the search panel closed by checking input is no longer visible
    // Note: the input might still be in DOM but the panel should be hidden
    await expect(input).not.toBeVisible({ timeout: 5000 });
  });
});

test.describe('Hotkey Audit: Cmd+N with hidden panels', () => {
  test('Cmd+N should not crash when notes list is hidden', async ({ page, electronApp }) => {
    await waitForAppReady(page);

    // Hide the notes list panel
    await sendMenuEvent(electronApp, 'menu:toggle-notes-list-panel');
    await page.waitForTimeout(1000);

    // Now try Cmd+N — this should not crash even with hidden panel
    await sendMenuEvent(electronApp, 'menu:new-note');
    await page.waitForTimeout(2000);

    // App should still be responsive (key test — no crash)
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });

    // Restore notes list panel
    await sendMenuEvent(electronApp, 'menu:toggle-notes-list-panel');
    await page.waitForTimeout(1000);
  });
});
