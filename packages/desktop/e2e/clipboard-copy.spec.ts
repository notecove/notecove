/**
 * E2E tests for clipboard copy behavior
 *
 * Tests that copying content from the editor produces expected text formatting,
 * specifically that block elements (paragraphs, list items) are separated by
 * single newlines, not double newlines.
 *
 * Note: Tests run serially because they share the system clipboard.
 */

import { test, expect } from './fixtures';
import { KEYBOARD_SETTLE, CLIPBOARD_SETTLE } from './utils/e2e-wait-helpers';

// Run tests serially since they share the system clipboard
test.describe.configure({ mode: 'serial' });

test.describe('Clipboard Copy', () => {
  test('copying paragraphs should preserve blank lines between them', async ({
    page,
    electronApp,
  }) => {
    // Create a new note to ensure editor is ready
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Clear any existing content with triple-click to select all in editor, then delete
    await editor.click({ clickCount: 3 });
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing

    // Type first paragraph
    await page.keyboard.type('First paragraph');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    // Type second paragraph
    await page.keyboard.type('Second paragraph');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    // Type third paragraph
    await page.keyboard.type('Third paragraph');

    await page.waitForTimeout(CLIPBOARD_SETTLE); // Allow content to settle before clipboard operation

    // Select all content in editor and copy
    // Use Cmd+A only when editor has focus - re-focus first
    await editor.focus();
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.press('Meta+a');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.press('Meta+c');
    await page.waitForTimeout(CLIPBOARD_SETTLE); // No observable signal for clipboard write completion

    // Get clipboard text from Electron
    const clipboardText = await electronApp.evaluate(async ({ clipboard }) => {
      return clipboard.readText();
    });

    // Paragraphs should be separated by double newlines (blank line between them)
    const expected = 'First paragraph\n\nSecond paragraph\n\nThird paragraph';
    expect(clipboardText).toBe(expected);
  });

  test('copying bullet list items should use single newlines between them', async ({
    page,
    electronApp,
  }) => {
    // Create a new note to ensure editor is ready
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Clear any existing content with triple-click
    await editor.click({ clickCount: 3 });
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing

    // Type a header first
    await page.keyboard.type('My List');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing

    // Create a bullet list using toolbar or markdown syntax
    // Type dash-space to start a bullet list
    await page.keyboard.type('- First item');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.type('Second item');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.type('Third item');

    await page.waitForTimeout(CLIPBOARD_SETTLE); // Allow content to settle before clipboard operation

    // Select all and copy - ensure editor has focus
    await editor.focus();
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.press('Meta+a');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.press('Meta+c');
    await page.waitForTimeout(CLIPBOARD_SETTLE); // No observable signal for clipboard write completion

    // Get clipboard text from Electron
    const clipboardText = await electronApp.evaluate(async ({ clipboard }) => {
      return clipboard.readText();
    });

    // Expected: header and list separated by blank line, list items with - markers
    const expected = 'My List\n\n- First item\n- Second item\n- Third item';
    expect(clipboardText).toBe(expected);
  });

  test('copying mixed content (header + list) should have correct spacing', async ({
    page,
    electronApp,
  }) => {
    // Create a new note to ensure editor is ready
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Clear any existing content with triple-click
    await editor.click({ clickCount: 3 });
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing

    // Type content that matches the user's reported issue:
    // A header followed by bullet list items
    await page.keyboard.type('Your responsibilities:');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.type('- Analyze and understand the existing codebase thoroughly.');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.type('Determine exactly how this feature integrates.');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.type('Clearly identify anything unclear or ambiguous.');

    await page.waitForTimeout(CLIPBOARD_SETTLE); // Allow content to settle before clipboard operation

    // Select all and copy - ensure editor has focus
    await editor.focus();
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.press('Meta+a');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.press('Meta+c');
    await page.waitForTimeout(CLIPBOARD_SETTLE); // No observable signal for clipboard write completion

    // Get clipboard text from Electron
    const clipboardText = await electronApp.evaluate(async ({ clipboard }) => {
      return clipboard.readText();
    });

    // Expected: paragraph and list separated by blank line, list items with - markers
    const expected =
      'Your responsibilities:\n\n' +
      '- Analyze and understand the existing codebase thoroughly.\n' +
      '- Determine exactly how this feature integrates.\n' +
      '- Clearly identify anything unclear or ambiguous.';
    expect(clipboardText).toBe(expected);
  });

  // TODO: TipTap 3 changed clipboard serialization for lists - needs investigation
  test.skip('copying paragraph followed by list followed by paragraphs', async ({
    page,
    electronApp,
  }) => {
    // This matches the exact user scenario from the bug report
    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor).toBeVisible({ timeout: 10000 });
    await editor.click();

    // Clear any existing content
    await page.keyboard.press('Meta+a');
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing

    // Type: paragraph, list items, paragraph, blank, paragraph
    await page.keyboard.type('Your responsibilities:');
    await page.keyboard.press('Enter');
    await page.keyboard.type('- Analyze and understand the existing codebase thoroughly.');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Determine exactly how this feature integrates.');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Clearly identify anything unclear.');
    await page.keyboard.press('Enter');
    await page.keyboard.type('List clearly all questions you need clarified');
    await page.keyboard.press('Enter');
    // Exit the list by pressing Enter twice or Backspace
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Remember, your job is not to implement (yet).');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Use ~/devel/plans for how to write out the plans');

    await page.waitForTimeout(CLIPBOARD_SETTLE); // Allow content to settle before clipboard operation

    // Select all and copy
    await page.keyboard.press('Meta+a');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.press('Meta+c');
    await page.waitForTimeout(CLIPBOARD_SETTLE); // No observable signal for clipboard write completion

    // Get clipboard text from Electron
    const clipboardText = await electronApp.evaluate(async ({ clipboard }) => {
      return clipboard.readText();
    });

    // Expected format:
    // - Header paragraph
    // - List items with - markers and single newlines between them
    // - Paragraph after list (single blank line separation from list)
    // - Another paragraph (single blank line separation)
    // - Final paragraph
    const expected =
      'Your responsibilities:\n\n' +
      '- Analyze and understand the existing codebase thoroughly.\n' +
      '- Determine exactly how this feature integrates.\n' +
      '- Clearly identify anything unclear.\n' +
      '- List clearly all questions you need clarified\n\n' +
      'Remember, your job is not to implement (yet).\n\n' +
      'Use ~/devel/plans for how to write out the plans';
    expect(clipboardText).toBe(expected);
  });

  test('copying just bullet list should use single newlines', async ({ page, electronApp }) => {
    // Create a new note to ensure editor is ready
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Clear any existing content with triple-click
    await editor.click({ clickCount: 3 });
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing

    // Create just a bullet list (no preceding paragraph)
    // Use keyboard shortcut instead of '- ' input rule, which doesn't
    // reliably continue the list when it's the very first content
    await page.keyboard.press('Meta+Shift+8');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.type('First item');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.type('Second item');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.type('Third item');

    await page.waitForTimeout(CLIPBOARD_SETTLE); // Allow content to settle before clipboard operation

    // Select all and copy - ensure editor has focus
    await editor.focus();
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.press('Meta+a');
    await page.waitForTimeout(KEYBOARD_SETTLE); // No observable signal for key event processing
    await page.keyboard.press('Meta+c');
    await page.waitForTimeout(CLIPBOARD_SETTLE); // No observable signal for clipboard write completion

    // Get clipboard text from Electron
    const clipboardText = await electronApp.evaluate(async ({ clipboard }) => {
      return clipboard.readText();
    });

    // List items should have - markers and single newlines
    const expected = '- First item\n- Second item\n- Third item';
    expect(clipboardText).toBe(expected);
  });
});
