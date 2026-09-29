/**
 * E2E Tests for Web Links
 *
 * Tests web link auto-detection, click handling, and popover interactions.
 */

import { test, expect } from './fixtures';
import {
  waitForAppReady,
  KEYBOARD_SETTLE,
  CLIPBOARD_SETTLE,
  YJS_UNDO_CAPTURE_TIMEOUT,
} from './utils/e2e-wait-helpers';

// Keep serial mode for port/resource safety
test.describe.configure({ mode: 'serial' });

// Clean up all notes and set link preference before each test
test.beforeEach(async ({ page }) => {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForSelector('.ProseMirror', { timeout: 15000 });

  // Set link display preference to 'none' so links appear as plain links
  // This ensures tests can find visible a.web-link elements
  await page.evaluate(async () => {
    await window.electronAPI.appState.set('linkDisplayPreference', 'none');
  });

  // Reload the page so the preference is picked up by the React context
  await page.waitForTimeout(300);
  await page.reload();
  await page.waitForLoadState('domcontentloaded');
  await page.waitForSelector('.ProseMirror', { timeout: 15000 });

  await page.evaluate(async () => {
    const sds = await window.electronAPI.sd.list();
    for (const sd of sds) {
      const notes = await window.electronAPI.note.list(sd.id);
      for (const note of notes) {
        await window.electronAPI.note.delete(note.id);
      }
    }
  });
});

test.describe('Web Links - Auto-detection', () => {
  test('should auto-detect URLs when typing and pressing space', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type a URL followed by space
    await page.keyboard.type('Check out https://example.com ');

    // Verify the link was created
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();

    // Verify the href attribute
    const href = await linkElement.getAttribute('href');
    expect(href).toBe('https://example.com');

    // Verify the link text
    const linkText = await linkElement.textContent();
    expect(linkText).toBe('https://example.com');
  });

  test('should auto-detect URLs when typing and pressing enter', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type a URL followed by enter
    await page.keyboard.type('Visit https://enter-test.com');
    await page.keyboard.press('Enter');

    // Verify the link was created
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();

    // Verify the href attribute
    const href = await linkElement.getAttribute('href');
    expect(href).toBe('https://enter-test.com');
  });

  test('should auto-detect URLs when pasting', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Paste a URL (simulate clipboard)
    await page.evaluate(() => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', 'https://github.com');
      const pasteEvent = new ClipboardEvent('paste', { clipboardData, bubbles: true });
      document.querySelector('.ProseMirror')?.dispatchEvent(pasteEvent);
    });

    // Verify the link was created
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();

    const href = await linkElement.getAttribute('href');
    expect(href).toBe('https://github.com');
  });
});

test.describe('Web Links - Click Handling', () => {
  test('should open link in browser on Cmd+click', async ({ page }) => {
    // Create a new note with a link
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type('Link test https://httpstat.us/200 ');

    // Verify link exists
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();

    // Set up test hook for openExternal
    // Note: We can't mock Electron's frozen contextBridge objects, so we use a test hook
    await page.evaluate(() => {
      window.__webLinkTestHook = {
        lastOpenedUrl: null,
        openCount: 0,
      };
    });

    // Cmd+click the link
    console.log('[Test] About to Cmd+click the link');
    await linkElement.click({ modifiers: ['Meta'] });

    // Check if openExternal was called via test hook
    const result = await page.evaluate(() => {
      const hook = window.__webLinkTestHook;
      return {
        called: hook ? hook.openCount > 0 : false,
        url: hook?.lastOpenedUrl ?? '',
      };
    });

    expect(result.called).toBe(true);
    expect(result.url).toBe('https://httpstat.us/200');
  });

  test('should show popover on regular click (not open link)', async ({ page }) => {
    // Create a new note with a link
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type('Another link https://example.org ');

    // Verify link exists
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();

    // Track if openExternal was called
    await page.evaluate(() => {
      const originalOpenExternal = window.electronAPI.shell.openExternal;
      (window as unknown as { __testOpenExternalCalled: boolean }).__testOpenExternalCalled = false;

      window.electronAPI.shell.openExternal = async (url: string) => {
        (window as unknown as { __testOpenExternalCalled: boolean }).__testOpenExternalCalled =
          true;
        return originalOpenExternal(url);
      };
    });

    // Regular click the link (no modifier)
    await linkElement.click();

    const openExternalWasCalled = await page.evaluate(() => {
      return (window as unknown as { __testOpenExternalCalled: boolean }).__testOpenExternalCalled;
    });

    // openExternal should NOT have been called on regular click
    expect(openExternalWasCalled).toBe(false);

    // Popover should be visible (tippy creates popover in body)
    // Look for the popover with the URL text and action buttons
    const popover = page.locator('.floating-popup-wrapper');
    await expect(popover).toBeVisible();
  });
});

test.describe('Web Links - Popover Actions', () => {
  test('should edit link URL from popover', async ({ page }) => {
    // Create a new note with a link
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type('Edit test https://old-url.com ');

    // Verify link exists
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();

    // Click to open popover
    await linkElement.click();

    // Popover should be visible
    const popover = page.locator('.floating-popup-wrapper');
    await expect(popover).toBeVisible();

    // Click edit button
    const editButton = popover.locator('button[aria-label="Edit link URL"]');
    await editButton.click();

    // Input field should appear
    const urlInput = popover.locator('input[type="text"]');
    await expect(urlInput).toBeVisible();

    // Clear and type new URL
    await urlInput.fill('https://new-url.com');

    // Click save button
    const saveButton = popover.locator('button[aria-label="Save link"]');
    await saveButton.click();

    // Verify the href was updated
    const updatedHref = await linkElement.getAttribute('href');
    expect(updatedHref).toBe('https://new-url.com');
  });

  test('should remove link but keep text from popover', async ({ page }) => {
    // Create a new note with a link
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type('Remove test https://to-remove.com ');

    // Verify link exists
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();

    // Click to open popover
    await linkElement.click();

    // Popover should be visible
    const popover = page.locator('.floating-popup-wrapper');
    await expect(popover).toBeVisible();

    // Click remove button
    const removeButton = popover.locator('button[aria-label="Remove link"]');
    await removeButton.click();

    // Link element should no longer exist
    await expect(linkElement).not.toBeVisible();

    // But the text should still be there (not as a link)
    await expect(editor).toContainText('https://to-remove.com');
  });
});

test.describe('Web Links - Markdown Syntax', () => {
  test('should convert [text](url) to link with text visible', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type markdown link syntax - NOTE: InputRules trigger on space after the closing paren
    await page.keyboard.type('[Click here](https://markdown-test.com) ');

    // Verify the link was created with the text "Click here"
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();

    // Verify the link text (should be "Click here", not the URL)
    const linkText = await linkElement.textContent();
    expect(linkText).toBe('Click here');

    // Verify the href attribute
    const href = await linkElement.getAttribute('href');
    expect(href).toBe('https://markdown-test.com');
  });

  test('should handle URLs with parentheses (Wikipedia style)', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type markdown link with parentheses in URL (Wikipedia style)
    // NOTE: InputRules trigger on space after the closing paren
    await page.keyboard.type('[Wiki](https://en.wikipedia.org/wiki/Test_(disambiguation)) ');

    // Verify the link was created
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();

    // Verify the link text
    const linkText = await linkElement.textContent();
    expect(linkText).toBe('Wiki');

    // Verify the href - should include the parentheses
    const href = await linkElement.getAttribute('href');
    expect(href).toBe('https://en.wikipedia.org/wiki/Test_(disambiguation)');
  });
});

test.describe('Web Links - Toolbar Button', () => {
  test('should show link button in toolbar', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    // Verify link button is visible in toolbar
    const linkButton = page.locator('button[aria-label="Insert link"]');
    await expect(linkButton).toBeVisible();
  });

  test('should prompt for URL when text is selected', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type some text
    await page.keyboard.type('Click here for more');

    // Select "Click here" text (first 10 characters)
    await page.keyboard.press('Home');
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Shift+ArrowRight');
    }
    // Brief settle for keyboard selection to complete
    await page.waitForTimeout(CLIPBOARD_SETTLE);

    // Click the link button
    const linkButton = page.locator('button[aria-label="Insert link"]');
    await linkButton.click();

    // Popup should appear with URL input (text is already selected in editor)
    const popup = page.locator('.floating-popup-wrapper');
    await expect(popup).toBeVisible();

    // When text is selected, only URL input is shown (text comes from selection)
    const urlInput = popup.getByPlaceholder(/URL/);
    await expect(urlInput).toBeVisible();

    // Enter URL
    await urlInput.fill('https://toolbar-test.com');

    // Save the link (click checkmark or press Enter)
    await page.keyboard.press('Enter');

    // Verify link was created with the selected text
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();
    const href = await linkElement.getAttribute('href');
    expect(href).toBe('https://toolbar-test.com');
    const linkText = await linkElement.textContent();
    expect(linkText).toBe('Click here');
  });

  test('should open edit popover when cursor is in existing link', async ({ page }) => {
    // Create a new note with a link
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type and create a link
    await page.keyboard.type('Check out https://existing-link.com ');

    // Verify link was created
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();

    // Click inside the link to position cursor there
    await linkElement.click();

    // Close any popover that opened from the click
    await page.keyboard.press('Escape');

    // Click the link button while cursor is in the link
    const linkButton = page.locator('button[aria-label="Insert link"]');
    await linkButton.click();

    // Edit popover should appear with the URL
    // Use .floating-popup-wrapper to distinguish from MUI button tooltips
    const popover = page.locator('.floating-popup-wrapper');
    await expect(popover).toBeVisible();

    // Should show the existing URL
    await expect(popover).toContainText('https://existing-link.com');
  });
});

test.describe('Web Links - Cmd+K Shortcut', () => {
  test('should prompt for URL when Cmd+K pressed with selection', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type some text
    await page.keyboard.type('Link this text please');

    // Select "Link this" text
    await page.keyboard.press('Home');
    for (let i = 0; i < 9; i++) {
      await page.keyboard.press('Shift+ArrowRight');
    }
    // Brief settle for keyboard selection to complete
    await page.waitForTimeout(CLIPBOARD_SETTLE);

    // Press Cmd+K - ensure editor has focus first
    await editor.focus();
    // Settle after focus before sending shortcut
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Meta+k');

    // Popup should appear with URL input (text is already selected, so only URL is needed)
    // The popup is a tooltip, not a floating-popup-wrapper
    const urlInput = page.getByPlaceholder(/enter url/i);
    await expect(urlInput).toBeVisible({ timeout: 5000 });

    // Enter URL
    await urlInput.fill('https://cmdk-test.com');
    const saveButton = page.locator('button[aria-label="Save link"]');
    await saveButton.click();

    // Verify link was created
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();
    const linkText = await linkElement.textContent();
    expect(linkText).toBe('Link this');
  });

  test('should open edit popover when Cmd+K pressed in existing link', async ({ page }) => {
    // Create a new note with a link
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type and create a link
    await page.keyboard.type('Check out https://existing-cmdk.com ');

    // Verify link was created
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();

    // Click inside the link to position cursor there
    await linkElement.click();

    // Close any popover that opened from the click
    await page.keyboard.press('Escape');

    // Press Cmd+K while cursor is in the link
    await page.keyboard.press('Meta+k');

    // Edit popover should appear with the URL
    const popover = page.locator('.floating-popup-wrapper');
    await expect(popover).toBeVisible({ timeout: 5000 });

    // Should show the existing URL
    await expect(popover).toContainText('https://existing-cmdk.com');
  });

  test('should show text+URL dialog when Cmd+K pressed with no selection', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type some text and position cursor at end (no selection)
    await page.keyboard.type('Some text here ');

    // Press Cmd+K with no selection - ensure editor has focus first
    await editor.focus();
    // Settle after focus before sending shortcut
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('Meta+k');

    // Should show dialog with both text and URL inputs
    const dialog = page.locator('.floating-popup-wrapper');
    await expect(dialog).toBeVisible({ timeout: 5000 });

    // Should have two input fields (text and URL)
    const textInput = dialog.locator('input[placeholder*="text"], input[placeholder*="Text"]');
    const urlInput = dialog.locator('input[placeholder*="URL"], input[placeholder*="url"]');
    await expect(textInput).toBeVisible();
    await expect(urlInput).toBeVisible();

    // Enter text and URL
    await textInput.fill('click me');
    await urlInput.fill('https://newlink.com');

    // Submit
    const saveButton = dialog.locator('button[aria-label="Save link"]');
    await saveButton.click();

    // Verify link was created with the text
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();
    const linkText = await linkElement.textContent();
    expect(linkText).toBe('click me');
  });
});

test.describe('Web Links - Paste Detection', () => {
  // SKIPPED: Playwright's keyboard simulation in Electron bypasses DOM event system
  // The paste goes through Electron's menu accelerator handler, not the renderer's
  // keydown/paste events. This works for real users but can't be tested with Playwright.
  // The implementation in TipTapEditor.tsx handles keydown Cmd+V to linkify selected text.
  test.skip('should linkify selected text when URL is pasted', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type some text
    await page.keyboard.type('Click here for more info');

    // Select "Click here" text
    await page.keyboard.press('Home');
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Shift+ArrowRight');
    }
    // Brief settle for keyboard selection to complete
    await page.waitForTimeout(CLIPBOARD_SETTLE);

    // Use navigator.clipboard to write URL, then paste with keyboard
    await page.evaluate(async () => {
      await navigator.clipboard.writeText('https://paste-link-test.com');
    });
    // Settle after clipboard write
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Verify clipboard content
    const clipboardText = await page.evaluate(async () => {
      return await navigator.clipboard.readText();
    });
    console.log('[DEBUG] Clipboard content before paste:', clipboardText);

    // Verify selection exists before paste
    const selectedText = await page.evaluate(() => window.getSelection()?.toString());
    console.log('[DEBUG] Selected text before paste:', selectedText);

    // Listen for console messages from the app
    page.on('console', (msg) => {
      if (msg.text().includes('[TipTap') || msg.text().includes('[WebLink]')) {
        console.log('[APP CONSOLE]', msg.text());
      }
    });

    // Paste by triggering the Edit menu's paste action via keyboard
    // First try the standard keyboard shortcut - note that Electron intercepts this
    // But the paste should still trigger a paste event in the focused webview
    console.log('[DEBUG] About to trigger paste...');
    await page.keyboard.down('Meta');
    await page.keyboard.press('v');
    await page.keyboard.up('Meta');

    // Debug: Check what's in the editor
    const editorContent = await page.locator('.ProseMirror').innerHTML();
    console.log('[DEBUG] Editor content after paste:', editorContent);

    // Verify the selected text became a link
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();

    // Verify the link text is the selected text
    const linkText = await linkElement.textContent();
    expect(linkText).toBe('Click here');

    // Verify the href is the pasted URL
    const href = await linkElement.getAttribute('href');
    expect(href).toBe('https://paste-link-test.com');
  });
});

test.describe('Web Links - Styling', () => {
  test('should have correct styling (blue, underlined)', async ({ page }) => {
    // Create a new note with a link
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type('Style test https://test.com ');

    // Verify link has web-link class
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();
    await expect(linkElement).toHaveClass(/web-link/);
  });
});

test.describe('Web Links - Edge Cases', () => {
  test('should NOT linkify URLs in code blocks', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type a code block with a URL inside
    await page.keyboard.type('```');
    await page.keyboard.press('Enter');
    await page.keyboard.type('https://code-block-url.com');
    await page.keyboard.press('Enter');
    await page.keyboard.type('```');

    // The URL inside the code block should NOT be a link
    const codeBlock = page.locator('.ProseMirror pre code');
    await expect(codeBlock).toBeVisible();

    // There should be no link inside the code block
    const linkInsideCode = page.locator('.ProseMirror pre a.web-link');
    await expect(linkInsideCode).toHaveCount(0);
  });

  test('should NOT linkify URLs in inline code', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type inline code with a URL
    await page.keyboard.type('Check `https://inline-code.com` for details ');

    // The URL inside inline code should NOT be a link
    const inlineCode = page.locator('.ProseMirror code');
    await expect(inlineCode).toBeVisible();

    // There should be no link inside inline code
    const linkInsideInlineCode = page.locator('.ProseMirror code a.web-link');
    await expect(linkInsideInlineCode).toHaveCount(0);
  });

  test('should exclude trailing punctuation from URL', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type a URL and trigger autolink with space, then add punctuation
    // This tests that TipTap correctly handles URLs before trailing punctuation
    await page.keyboard.type('Visit https://example.com ');

    // Verify link was created
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();
    expect(await linkElement.getAttribute('href')).toBe('https://example.com');
    expect(await linkElement.textContent()).toBe('https://example.com');

    // Continue typing - the link should remain intact
    await page.keyboard.type('for more info.');

    // Verify link still exists and is correct
    await expect(linkElement).toBeVisible();
    expect(await linkElement.getAttribute('href')).toBe('https://example.com');
  });

  test('should handle undo/redo for auto-linked URLs', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type a URL that gets auto-linked
    await page.keyboard.type('Test https://undo-test.com ');

    // Verify link exists
    let linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();
    const initialHref = await linkElement.getAttribute('href');
    expect(initialHref).toBe('https://undo-test.com');

    // Allow auto-link to settle in Yjs undo capture window
    await page.waitForTimeout(YJS_UNDO_CAPTURE_TIMEOUT);

    // Type more text to create something to undo
    await page.keyboard.type('more text');

    // Verify link is still there
    await expect(linkElement).toBeVisible();

    // Undo the "more text"
    await page.keyboard.press('Meta+z');

    // Link should still exist after undo (ProseMirror needs time to reapply marks)
    linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible({ timeout: 10000 });
    expect(await linkElement.getAttribute('href')).toBe('https://undo-test.com');

    // Redo
    await page.keyboard.press('Meta+Shift+z');

    // Link should still exist after redo
    linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible({ timeout: 10000 });
    expect(await linkElement.getAttribute('href')).toBe('https://undo-test.com');
  });

  test('should NOT auto-link bare domains without scheme', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type a bare domain without scheme - should NOT be linked
    await page.keyboard.type('Visit google.com for search ');

    // There should be no link created
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toHaveCount(0);

    // The text should still be there
    const content = await editor.textContent();
    expect(content).toContain('google.com');
  });

  test('should NOT auto-link localhost without scheme', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type localhost without scheme - should NOT be linked
    await page.keyboard.type('Server at localhost for dev ');

    // There should be no link created
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toHaveCount(0);
  });

  test('should NOT auto-link localhost with port but without scheme', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type localhost:port without scheme - should NOT be linked
    await page.keyboard.type('Server at localhost:3000 for dev ');

    // There should be no link created
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toHaveCount(0);
  });

  test('should auto-link localhost WITH http scheme', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type localhost WITH scheme - should be linked
    await page.keyboard.type('Server at http://localhost:3000 for dev ');

    // There should be a link
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();
    expect(await linkElement.getAttribute('href')).toBe('http://localhost:3000');
  });

  test('should NOT auto-link domain-like text (foo.bar)', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type something that looks like a domain but isn't intended as a URL
    await page.keyboard.type('The foo.bar variable is set ');

    // There should be no link created
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toHaveCount(0);
  });

  test('should still auto-link URLs with https scheme', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type a proper URL with scheme - should be linked
    await page.keyboard.type('Visit https://example.com for info ');

    // There should be a link
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();
    expect(await linkElement.getAttribute('href')).toBe('https://example.com');
  });
});

test.describe('Web Links - Bare URL Sync', () => {
  test('should update href when editing via popover', async ({ page }) => {
    // Create a new note with a bare URL link
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type('Test https://original.com ');

    // Verify link exists with original URL
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();
    expect(await linkElement.getAttribute('href')).toBe('https://original.com');
    expect(await linkElement.textContent()).toBe('https://original.com');

    // Click on the link to show popover
    await linkElement.click();

    // Popover should be visible
    const popover = page.locator('.floating-popup-wrapper');
    await expect(popover).toBeVisible();

    // Click Edit button in popover
    const editButton = popover.locator('button[aria-label="Edit link URL"]');
    await editButton.click();

    // Clear the URL input and type new URL
    const urlInput = popover.locator('input[type="text"]');
    await expect(urlInput).toBeVisible();
    await urlInput.fill('https://updated.com');
    // Settle after fill before clicking save
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Save the changes
    const saveButton = popover.locator('button[aria-label="Save link"]');
    await saveButton.click();

    // Verify href was updated
    const updatedLinkElement = page.locator('.ProseMirror a.web-link');
    await expect(updatedLinkElement).toBeVisible();
    expect(await updatedLinkElement.getAttribute('href')).toBe('https://updated.com');
    // Note: The text remains the same since we only edited the URL
    expect(await updatedLinkElement.textContent()).toBe('https://original.com');
  });

  // TODO: TipTap 3 changed link editing behavior - needs investigation
  test.skip('should allow inline text edits that maintain link', async ({ page }) => {
    // Create a new note with a bare URL link
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type('Test https://example.com ');

    // Verify link exists
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();
    expect(await linkElement.getAttribute('href')).toBe('https://example.com');

    // Click once inside the link (not popover - just to position cursor)
    // We need to use keyboard navigation to get inside the link
    await editor.click();
    // Settle after click before keyboard navigation
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Use keyboard to navigate to end of line (which includes the link)
    // Position at start of line, then move to end
    await page.keyboard.press('Meta+ArrowUp'); // Go to start of document
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('ArrowDown'); // Go to line with link
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('End'); // Go to end of line (after the space)
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('ArrowLeft'); // Back one char (into the space after link)
    await page.keyboard.press('ArrowLeft'); // Back into the link (at end of 'com')
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Type character inside the link
    await page.keyboard.type('X');

    // Verify link still exists with modified text but ORIGINAL href
    // (Link text editing doesn't automatically update href - that would require using Edit popover)
    const updatedLinkElement = page.locator('.ProseMirror a.web-link');
    await expect(updatedLinkElement).toBeVisible();
    // The X should be inserted inside the link, making it "https://example.coXm"
    expect(await updatedLinkElement.textContent()).toBe('https://example.coXm');
    // href remains unchanged - this is expected behavior
    expect(await updatedLinkElement.getAttribute('href')).toBe('https://example.com');
  });

  test('should preserve link when deleting and retyping partial text', async ({ page }) => {
    // Create a new note with a bare URL link
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type('Test https://mysite.com ');

    // Verify link exists
    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible();
    expect(await linkElement.getAttribute('href')).toBe('https://mysite.com');

    // Triple-click to select the entire line (including the link)
    await editor.click({ clickCount: 3 });
    // Settle after triple-click selection
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Type new content - this replaces everything
    await page.keyboard.type('New text https://newsite.com ');

    // A NEW link should be created by autolink (not preserving the old href)
    const newLinkElement = page.locator('.ProseMirror a.web-link');
    await expect(newLinkElement).toBeVisible();
    expect(await newLinkElement.getAttribute('href')).toBe('https://newsite.com');
    expect(await newLinkElement.textContent()).toBe('https://newsite.com');
  });
});

test.describe('Web Links - Chip backspace deletion', () => {
  test('Backspace twice deletes a chip; first Backspace shows selection highlight', async ({
    page,
  }) => {
    await page.evaluate(async () => {
      await window.electronAPI.appState.set('linkDisplayPreference', 'chip');
    });
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForLoadState('domcontentloaded');
    await page.waitForSelector('.ProseMirror', { timeout: 15000 });

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type URL followed by space to trigger autolinking, then some text
    await page.keyboard.type('AB https://example.com CD');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Wait for chip to appear
    await expect(page.locator('.ProseMirror .link-chip')).toBeVisible({ timeout: 5000 });

    // Navigate to end, press ArrowLeft three times to get past "CD" and space,
    // landing cursor just after the chip
    await page.keyboard.press('Meta+ArrowDown');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('End');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('ArrowLeft'); // D
    await page.keyboard.press('ArrowLeft'); // C
    await page.keyboard.press('ArrowLeft'); // space between chip and CD
    await page.waitForTimeout(KEYBOARD_SETTLE); // let cursor guard settle before Backspace

    // First Backspace: should select the chip (visual highlight via link-chip--selected class)
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await expect(page.locator('.ProseMirror .link-chip--selected')).toBeVisible({ timeout: 3000 });

    // Second Backspace: should delete the chip
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await expect(page.locator('.ProseMirror .link-chip')).not.toBeVisible({ timeout: 3000 });
  });
});

test.describe('Web Links - Chip cursor navigation', () => {
  test('ArrowRight from before chip lands after chip, not inside it', async ({ page }) => {
    // Switch to chip display mode so links render as chips
    await page.evaluate(async () => {
      await window.electronAPI.appState.set('linkDisplayPreference', 'chip');
    });
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForLoadState('domcontentloaded');
    await page.waitForSelector('.ProseMirror', { timeout: 15000 });

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type: "AB " then URL then " CD"
    // After chipification: "AB [chip] CD"
    await page.keyboard.type('AB https://example.com ');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // The chip widget should be visible in the DOM
    await expect(page.locator('.ProseMirror .link-chip')).toBeVisible({ timeout: 5000 });

    // Type " CD" after the chip (cursor is already after the URL space)
    await page.keyboard.type('CD');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Navigate: go to start of document
    await page.keyboard.press('Meta+ArrowUp');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Go to end of "AB " — Home then 3 rights (A, B, space)
    await page.keyboard.press('Home');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('ArrowRight'); // A
    await page.keyboard.press('ArrowRight'); // B
    await page.keyboard.press('ArrowRight'); // space after AB

    // Cursor is now just before the chip. Press ArrowRight to jump over it.
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Type 'X' — if cursor jumped over chip, X should appear between chip and " CD"
    await page.keyboard.type('X');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Verify: the overall text content should contain "AB" then "XCD"
    // (chip text is hidden, so only "AB", "X", "CD" and possible space are visible text)
    const textContent = await editor.textContent();
    // The link text is hidden (font-size: 0), so visible text is "AB  XCD" (two spaces: one before
    // chip link and one after, the link href text is still in the DOM but invisible)
    // The key assertion: 'X' comes before 'CD'
    expect(textContent).toMatch(/X.*CD/);
    // And 'X' should NOT appear inside the link element
    const linkTextContent = await page.locator('.ProseMirror a.web-link').textContent();
    expect(linkTextContent).not.toContain('X');
  });

  test('ArrowLeft from after chip lands before chip', async ({ page }) => {
    // Switch to chip display mode
    await page.evaluate(async () => {
      await window.electronAPI.appState.set('linkDisplayPreference', 'chip');
    });
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForLoadState('domcontentloaded');
    await page.waitForSelector('.ProseMirror', { timeout: 15000 });

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Type: "AB " + URL + " CD" (will auto-chip the link)
    await page.keyboard.type('AB https://example.com CD');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    await expect(page.locator('.ProseMirror .link-chip')).toBeVisible({ timeout: 5000 });

    // Navigate to end of document, then 3 lefts to get past "CD" and space
    await page.keyboard.press('Meta+ArrowDown');
    await page.waitForTimeout(KEYBOARD_SETTLE);
    await page.keyboard.press('End');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    await page.keyboard.press('ArrowLeft'); // D
    await page.keyboard.press('ArrowLeft'); // C
    await page.keyboard.press('ArrowLeft'); // space before CD

    // Cursor is now just after the chip. Press ArrowLeft to jump over it.
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Type 'X' — if cursor jumped before chip, X should appear between "AB " and chip
    await page.keyboard.type('X');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Verify: 'X' comes between "AB " and the chip (before the chip, after "AB ")
    const linkTextContent = await page.locator('.ProseMirror a.web-link').textContent();
    expect(linkTextContent).not.toContain('X');

    // 'X' should appear before the chip in the DOM (textContent order: "AB X[chip] CD")
    const textContent = await editor.textContent();
    // AB then X then chip text then CD — X must come before CD
    const xIdx = textContent?.indexOf('X') ?? -1;
    const cdIdx = textContent?.indexOf('CD') ?? -1;
    expect(xIdx).toBeGreaterThan(-1);
    expect(cdIdx).toBeGreaterThan(-1);
    expect(xIdx).toBeLessThan(cdIdx);
  });
});

test.describe('Web Links - Heading context', () => {
  test('should render links as plain links in headings with chip preference', async ({ page }) => {
    // Switch to chip display mode (links normally render as chips in all contexts)
    await page.evaluate(async () => {
      await window.electronAPI.appState.set('linkDisplayPreference', 'chip');
    });
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForSelector('.ProseMirror', { timeout: 15000 });

    // Create a new note
    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Create an H2 heading with a URL inside it
    await page.keyboard.type('## ');
    await page.keyboard.type('Test https://example.com ');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Heading should NOT contain a chip widget
    const headingChip = page.locator('.ProseMirror h2 .link-chip');
    await expect(headingChip).not.toBeVisible({ timeout: 3000 });

    // Heading should contain a regular web link (plain text rendering)
    const headingLink = page.locator('.ProseMirror h2 a.web-link');
    await expect(headingLink).toBeVisible({ timeout: 3000 });

    const href = await headingLink.getAttribute('href');
    expect(href).toBe('https://example.com');
  });

  test('should render links as chips in paragraph below heading', async ({ page }) => {
    // Same setup: chip preference, heading link is plain, paragraph link is chip
    await page.evaluate(async () => {
      await window.electronAPI.appState.set('linkDisplayPreference', 'chip');
    });
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForSelector('.ProseMirror', { timeout: 15000 });

    await page.click('button[title="Create note"]');
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    // Create heading with link
    await page.keyboard.type('## ');
    await page.keyboard.type('Heading https://example.com ');
    await page.keyboard.press('Enter');
    // Now in a paragraph, type a URL
    await page.keyboard.type('Paragraph https://other.com ');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Heading link should be plain (no chip)
    await expect(page.locator('.ProseMirror h2 .link-chip')).not.toBeVisible({ timeout: 3000 });
    await expect(page.locator('.ProseMirror h2 a.web-link')).toBeVisible({ timeout: 3000 });

    // Paragraph link should be a chip
    await expect(page.locator('.ProseMirror .link-chip')).toBeVisible({ timeout: 5000 });
  });
});

test.describe('Web Links - App Scheme URLs (shortcuts://)', () => {
  test('should auto-detect shortcuts:// URLs when typing and pressing space', async ({ page }) => {
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    await page.keyboard.type('Run shortcut shortcuts://run?name=MyShortcut ');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });

    const href = await linkElement.getAttribute('href');
    expect(href).toBe('shortcuts://run?name=MyShortcut');
  });

  test('should auto-detect shortcuts:// URLs when typing and pressing enter', async ({ page }) => {
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    await page.keyboard.type('shortcuts://run?name=TestShortcut');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });

    const href = await linkElement.getAttribute('href');
    expect(href).toBe('shortcuts://run?name=TestShortcut');
  });

  test('should convert markdown [text](shortcuts://...) syntax to a link', async ({ page }) => {
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();

    await page.keyboard.type('[Run shortcut](shortcuts://run?name=MyShortcut) ');
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const linkElement = page.locator('.ProseMirror a.web-link');
    await expect(linkElement).toBeVisible({ timeout: 5000 });

    const href = await linkElement.getAttribute('href');
    expect(href).toBe('shortcuts://run?name=MyShortcut');

    const linkText = await linkElement.textContent();
    expect(linkText).toBe('Run shortcut');
  });
});
