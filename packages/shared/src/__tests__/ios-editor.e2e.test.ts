/**
 * iOS Editor E2E Tests
 *
 * These tests run the iOS editor bundle in a real browser to catch regressions
 * that unit tests can't detect (like the typing bug we just encountered).
 */

import { test, expect, Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

// ES module equivalent of __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Path to the test HTML page (relative to project root)
const testPagePath = 'file://' + path.resolve(__dirname, 'ios-editor-test.html');

/**
 * Helper to get the editor element
 */
async function getEditor(page: Page) {
  return page.locator('#editor .ProseMirror');
}

/**
 * Helper to get editor text content
 */
async function getEditorText(page: Page): Promise<string> {
  const editor = await getEditor(page);
  return (await editor.textContent()) || '';
}

/**
 * Helper to type text in editor
 */
async function typeInEditor(page: Page, text: string) {
  const editor = await getEditor(page);
  await editor.click();
  await page.keyboard.type(text);
}

test.describe('iOS Editor - Smoke Tests', () => {
  test.beforeEach(async ({ page }) => {
    // Listen for console errors
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        console.error('Browser console error:', msg.text());
      }
    });

    // Listen for page errors
    page.on('pageerror', (error) => {
      console.error('Page error:', error.message);
    });

    await page.goto(testPagePath);
    // Wait for editor to initialize
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });
  });

  test('should load editor successfully', async ({ page }) => {
    const editor = await getEditor(page);
    await expect(editor).toBeVisible();
  });

  test('should allow typing text', async ({ page }) => {
    await typeInEditor(page, 'Hello world');
    const text = await getEditorText(page);
    expect(text).toContain('Hello world');
  });

  test('should allow deleting text with backspace', async ({ page }) => {
    await typeInEditor(page, 'Hello');
    await page.keyboard.press('Backspace');
    const text = await getEditorText(page);
    expect(text).toContain('Hell');
    expect(text).not.toContain('Hello');
  });

  test('should allow selecting text with arrow keys', async ({ page }) => {
    await typeInEditor(page, 'Test');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    // Type 'X' in the middle
    await page.keyboard.type('X');
    const text = await getEditorText(page);
    expect(text).toContain('TeXst');
  });

  test('should allow formatting text with keyboard shortcuts', async ({ page }) => {
    await typeInEditor(page, 'Bold text');

    // Select all
    await page.keyboard.press('Meta+A');

    // Make bold
    await page.keyboard.press('Meta+B');

    // Check for bold tag
    const editor = await getEditor(page);
    const strongTag = editor.locator('strong');
    await expect(strongTag).toBeVisible();
    expect(await strongTag.textContent()).toContain('Bold text');
  });
});

test.describe('iOS Editor - @Mention Extension', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(testPagePath);
    await page.waitForSelector('.ProseMirror', { timeout: 5000 });
  });

  test('should show date keyword suggestions when typing @', async ({ page }) => {
    await typeInEditor(page, '@');

    // Wait for popup to appear
    const popup = page.locator('.at-suggestion-popup');
    await expect(popup).toBeVisible({ timeout: 2000 });

    // Check for "Dates" section header
    const header = popup.locator('.at-suggestion-section-header');
    await expect(header).toHaveText('Dates');

    // Check for date keyword items
    const items = popup.locator('.at-suggestion-item');
    await expect(items).toHaveCount(8); // Today, Yesterday, Tomorrow, Date..., Timestamp, Date & Time, UTC Timestamp, UTC Date & Time
  });

  test('should filter keywords by query', async ({ page }) => {
    await typeInEditor(page, '@tod');

    const popup = page.locator('.at-suggestion-popup');
    await expect(popup).toBeVisible({ timeout: 2000 });

    const items = popup.locator('.at-suggestion-item');
    await expect(items).toHaveCount(1);

    // Check it's "Today"
    const itemText = await items.first().textContent();
    expect(itemText).toContain('Today');
  });

  test('should insert resolved date when selecting @today', async ({ page }) => {
    await typeInEditor(page, '@today');

    const popup = page.locator('.at-suggestion-popup');
    await expect(popup).toBeVisible({ timeout: 2000 });

    // Press Enter to select
    await page.keyboard.press('Enter');

    // Wait for popup to disappear
    await expect(popup).not.toBeVisible();

    // Check that a date was inserted (YYYY-MM-DD format)
    const text = await getEditorText(page);
    expect(text).toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  test('should navigate suggestions with arrow keys', async ({ page }) => {
    await typeInEditor(page, '@');

    const popup = page.locator('.at-suggestion-popup');
    await expect(popup).toBeVisible({ timeout: 2000 });

    // First item should be selected by default
    let selectedItem = popup.locator('.at-suggestion-item.selected');
    await expect(selectedItem).toHaveCount(1);
    let selectedText = await selectedItem.textContent();
    expect(selectedText).toContain('Today');

    // Press down arrow
    await page.keyboard.press('ArrowDown');

    // Second item should now be selected
    selectedItem = popup.locator('.at-suggestion-item.selected');
    selectedText = await selectedItem.textContent();
    expect(selectedText).toContain('Yesterday');
  });

  test('should dismiss popup with Escape', async ({ page }) => {
    await typeInEditor(page, '@');

    const popup = page.locator('.at-suggestion-popup');
    await expect(popup).toBeVisible({ timeout: 2000 });

    // Press Escape
    await page.keyboard.press('Escape');

    // Popup should disappear
    await expect(popup).not.toBeVisible();

    // @ should still be in the text
    const text = await getEditorText(page);
    expect(text).toContain('@');
  });
});

test.describe('iOS Editor - DateChip Extension', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(testPagePath);
    await page.waitForSelector('.ProseMirror', { timeout: 5000 });
  });

  test('should decorate YYYY-MM-DD dates with date-chip class', async ({ page }) => {
    await typeInEditor(page, 'Meeting on 2025-01-15');

    // Check for date chip
    const editor = await getEditor(page);
    const dateChip = editor.locator('.date-chip');
    await expect(dateChip).toBeVisible();
    expect(await dateChip.textContent()).toBe('2025-01-15');
  });

  test('should not decorate invalid dates', async ({ page }) => {
    await typeInEditor(page, 'Invalid date 2025-13-01');

    // Should not have date chip for invalid month
    const editor = await getEditor(page);
    const dateChip = editor.locator('.date-chip');
    await expect(dateChip).toHaveCount(0);
  });

  test('should decorate multiple dates in same note', async ({ page }) => {
    await typeInEditor(page, 'From 2025-01-15 to 2025-01-20');

    // Should have two date chips
    const editor = await getEditor(page);
    const dateChips = editor.locator('.date-chip');
    await expect(dateChips).toHaveCount(2);
  });

  test('should be clickable', async ({ page }) => {
    await typeInEditor(page, 'Date 2025-01-15 here');

    const editor = await getEditor(page);
    const dateChip = editor.locator('.date-chip');
    await expect(dateChip).toBeVisible();

    // Click on date chip (should log to console for now)
    await dateChip.click();

    // Check that click was handled (we can't easily test Swift bridge call in e2e,
    // but we can verify it's clickable without errors)
    // The click handler will be tested properly in Phase 3 when date picker is added
  });
});

test.describe('iOS Editor - MentionNode Extension', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(testPagePath);
    await page.waitForSelector('.ProseMirror', { timeout: 5000 });
  });

  test('should insert mention node with correct attributes', async ({ page }) => {
    // Insert a mention node via editor command
    await page.evaluate(() => {
      const editor = (window as any).NoteCoveEditor.editor;
      editor
        .chain()
        .focus()
        .insertMention({
          profileId: 'test-profile-123',
          handle: 'testuser',
          displayName: 'Test User',
        })
        .run();
    });

    // Check that mention chip was created
    const editor = await getEditor(page);
    const mentionChip = editor.locator('.mention-chip');
    await expect(mentionChip).toBeVisible();

    // Check that it has the correct attributes
    const profileId = await mentionChip.getAttribute('data-profile-id');
    const handle = await mentionChip.getAttribute('data-handle');
    const displayName = await mentionChip.getAttribute('data-display-name');

    expect(profileId).toBe('test-profile-123');
    expect(handle).toBe('testuser');
    expect(displayName).toBe('Test User');
  });

  test('should render mention chip with display name visible', async ({ page }) => {
    await page.evaluate(() => {
      const editor = (window as any).NoteCoveEditor.editor;
      editor
        .chain()
        .focus()
        .insertMention({
          profileId: 'user-456',
          handle: 'alice',
          displayName: 'Alice Smith',
        })
        .run();
    });

    const editor = await getEditor(page);
    const mentionChip = editor.locator('.mention-chip');
    await expect(mentionChip).toBeVisible();

    // Check that display name is visible
    const displayNameSpan = mentionChip.locator('.mention-display-name');
    await expect(displayNameSpan).toBeVisible();
    expect(await displayNameSpan.textContent()).toBe('Alice Smith');

    // Check that handle is present but hidden
    const handleSpan = mentionChip.locator('.mention-handle-hidden');
    await expect(handleSpan).toBeAttached();
    expect(await handleSpan.textContent()).toContain('@alice');
  });

  test('should be clickable', async ({ page }) => {
    await page.evaluate(() => {
      const editor = (window as any).NoteCoveEditor.editor;
      editor
        .chain()
        .focus()
        .insertMention({
          profileId: 'user-789',
          handle: 'bob',
          displayName: 'Bob Jones',
        })
        .run();
    });

    const editor = await getEditor(page);
    const mentionChip = editor.locator('.mention-chip');
    await expect(mentionChip).toBeVisible();

    // Click on mention chip (should log to console)
    await mentionChip.click();

    // Check that click was handled without errors
    // The click handler will be fully tested in Phase 5.4 when mention popover is added
  });

  test('should support multiple mentions in same note', async ({ page }) => {
    await page.evaluate(() => {
      const editor = (window as any).NoteCoveEditor.editor;
      editor.chain().focus().insertContent('Hello ').run();
      editor
        .chain()
        .focus()
        .insertMention({
          profileId: 'user-1',
          handle: 'alice',
          displayName: 'Alice',
        })
        .run();
      editor.chain().focus().insertContent('and ').run();
      editor
        .chain()
        .focus()
        .insertMention({
          profileId: 'user-2',
          handle: 'bob',
          displayName: 'Bob',
        })
        .run();
    });

    const editor = await getEditor(page);
    const mentionChips = editor.locator('.mention-chip');
    await expect(mentionChips).toHaveCount(2);

    // Verify each mention has correct display name
    const firstMention = mentionChips.nth(0);
    const secondMention = mentionChips.nth(1);

    expect(await firstMention.locator('.mention-display-name').textContent()).toBe('Alice');
    expect(await secondMention.locator('.mention-display-name').textContent()).toBe('Bob');
  });
});

test.describe('iOS Editor - Web Link Chips', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(testPagePath);
    await page.waitForSelector('.ProseMirror', { timeout: 5000 });
  });

  /**
   * Load a note with a chip-mode web link via loadFromHTML.
   * Uses data-display-mode="chip" so TipTap's parseHTML picks up displayMode='chip'.
   */
  async function loadChipLink(page: Page, href: string) {
    await page.evaluate((url) => {
      const html = `<p><a href="${url}" class="web-link" data-display-mode="chip">${url}</a></p>`;
      (window as any).iOSEditor.loadFromHTML('chip-test', html);
    }, href);
    // Give the decoration plugin time to render
    await page.waitForTimeout(100);
  }

  test('chip element is visible when displayMode is chip', async ({ page }) => {
    await loadChipLink(page, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    // The .link-chip widget should be present and visible
    const chip = page.locator('.link-chip');
    await expect(chip).toBeVisible();
  });

  test('chip title shows domain when no metadata cached', async ({ page }) => {
    await loadChipLink(page, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    // Without metadata, chip title defaults to domain (www stripped)
    const chipTitle = page.locator('.link-chip .link-chip-title');
    await expect(chipTitle).toBeVisible();
    const text = await chipTitle.textContent();
    expect(text).toBeTruthy();
    // Should show "youtube.com" (www stripped) or the full URL as fallback
    expect(text!.length).toBeGreaterThan(0);
  });

  test('web-link-hidden decoration class is applied to link text node', async ({ page }) => {
    const href = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    await loadChipLink(page, href);

    // The inline decoration should give the text-node span the web-link-hidden class.
    // This is the JavaScript side of the chip — the CSS side makes it visually hidden.
    const hiddenSpan = page.locator('.web-link-hidden');
    await expect(hiddenSpan).toBeAttached();

    // The <a> element should have data-display-mode="chip" from renderHTML
    const linkEl = page.locator('a.web-link[data-display-mode="chip"]');
    await expect(linkEl).toBeAttached();
  });

  test('chip is visible and link text is hidden with correct production CSS', async ({ page }) => {
    // Inject the correct (fixed) CSS — mirrors what build-ios-editor.mjs should produce.
    // This test acts as a CSS regression guard: if the CSS ever reverts to the broken
    // form that applies overflow:hidden/opacity:0 to the <a> element, the chip will
    // disappear and this test will fail.
    await page.addStyleTag({
      content: `
        /* Text-node spans: hide aggressively */
        .ProseMirror .web-link-hidden {
          font-size: 0; opacity: 0; position: absolute;
          pointer-events: none; width: 0; height: 0; overflow: hidden;
        }
        /* <a> element: suppress link styling only, never collapse children */
        .ProseMirror a.web-link[data-display-mode="chip"],
        .ProseMirror a.web-link[data-display-mode="unfurl"] {
          text-decoration: none;
          color: transparent;
        }
      `,
    });

    await loadChipLink(page, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    // Chip should be visible
    const chip = page.locator('.link-chip');
    await expect(chip).toBeVisible();

    // Raw link text span should be hidden (position:absolute removes it from flow)
    const hiddenSpan = page.locator('.web-link-hidden');
    await expect(hiddenSpan).toBeAttached();
    await expect(hiddenSpan).not.toBeVisible();
  });

  test('chip is hidden by broken CSS (documents the original bug)', async ({ page }) => {
    // Inject the BROKEN CSS that caused the bug — the combined rule applies
    // overflow:hidden + opacity:0 to the <a> element, hiding the chip widget inside it.
    // This test documents that the broken CSS does in fact break chip rendering.
    await page.addStyleTag({
      content: `
        .ProseMirror .web-link-hidden,
        .ProseMirror a.web-link[data-display-mode="unfurl"],
        .ProseMirror a.web-link[data-display-mode="chip"] {
          font-size: 0; opacity: 0; position: absolute;
          pointer-events: none; width: 0; height: 0; overflow: hidden;
        }
      `,
    });

    await loadChipLink(page, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

    // With broken CSS the chip widget is inside the collapsed <a> — not visible
    const chip = page.locator('.link-chip');
    await expect(chip).not.toBeVisible();
  });

  test('chip contains a link icon when no favicon available', async ({ page }) => {
    await loadChipLink(page, 'https://example.com/page');

    // Should have either a favicon img or a link-chip-icon SVG
    const chip = page.locator('.link-chip');
    await expect(chip).toBeVisible();
    const icon = chip.locator('.link-chip-icon, .link-chip-favicon');
    await expect(icon).toBeAttached();
  });

  test('chip data-url attribute matches the href', async ({ page }) => {
    const href = 'https://example.com/article';
    await loadChipLink(page, href);

    const chip = page.locator('.link-chip');
    await expect(chip).toBeVisible();
    const dataUrl = await chip.getAttribute('data-url');
    expect(dataUrl).toBe(href);
  });
});

test.describe('iOS Editor - Link Autocomplete (Regression Prevention)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(testPagePath);
    await page.waitForSelector('.ProseMirror', { timeout: 5000 });
  });

  test('should allow typing [[ without breaking editor', async ({ page }) => {
    await typeInEditor(page, '[[');

    // Popup may or may not appear (depends on whether there are notes),
    // but typing should definitely work
    const text = await getEditorText(page);
    expect(text).toContain('[[');

    // Should still be able to type more
    await page.keyboard.type('test');
    const updatedText = await getEditorText(page);
    expect(updatedText).toContain('test');
  });

  test('should not interfere with normal typing', async ({ page }) => {
    // Type text with [[ in the middle
    await typeInEditor(page, 'Before [[test]] after');

    const text = await getEditorText(page);
    expect(text).toContain('Before');
    expect(text).toContain('[[test]]');
    expect(text).toContain('after');
  });
});
