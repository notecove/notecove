/**
 * E2E tests for emoji functionality
 *
 * Tests emoji autocomplete, rendering, emoji picker, and skin tone variants.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { resolve, join } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

test.describe('Emoji', () => {
  test.beforeAll(async () => {
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    // Create a unique temporary directory for this test's userData
    testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-emoji-'));
    console.log('[Emoji E2E] Launching Electron with main process at:', mainPath);
    console.log('[Emoji E2E] Using fresh userData directory:', testUserDataDir);

    electronApp = await electron.launch({
      args: [mainPath, `--user-data-dir=${testUserDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
      },
      timeout: 60000,
    });

    // Get the first window
    page = await electronApp.firstWindow();

    // Listen to console messages for debugging
    page.on('console', (msg) => {
      console.log('[Page]:', msg.text());
    });

    await page.waitForSelector('body', { timeout: 10000 });
    console.log('[Emoji E2E] Window loaded');

    // Wait for app to be ready
    await page.waitForTimeout(1000);
  });

  test.afterAll(async () => {
    console.log('[Emoji E2E] Closing Electron app');
    await electronApp.close();

    // Clean up the temporary user data directory
    try {
      rmSync(testUserDataDir, { recursive: true, force: true });
      console.log('[Emoji E2E] Cleaned up test userData directory:', testUserDataDir);
    } catch (err) {
      console.error('[Emoji E2E] Failed to clean up test userData directory:', err);
    }
  });

  test('should render Unicode emoji when shortcode is typed', async () => {
    console.log('[Test] Starting Unicode emoji rendering test');

    // Wait for the editor to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });

    // Create a new note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await page.waitForTimeout(1000);

    // Type emoji shortcode (thumbs up is :+1:)
    await page.keyboard.type(':+1: ');
    await page.waitForTimeout(500);

    // Get the editor content
    const editor = page.locator('.ProseMirror');
    const editorHTML = await editor.innerHTML();
    console.log('[Test] Editor HTML:', editorHTML);

    // Verify the emoji is rendered
    // The shortcode text should be hidden (emoji-hidden class)
    const hiddenShortcode = await editor.locator('.emoji-hidden').count();
    expect(hiddenShortcode).toBeGreaterThan(0);

    // The Unicode emoji should be visible (emoji-unicode class)
    const unicodeEmoji = await editor.locator('.emoji-unicode').count();
    expect(unicodeEmoji).toBeGreaterThan(0);

    // The visible text should contain the actual emoji, not the shortcode
    const visibleText = await editor.evaluate((el) => {
      // Get text content but exclude hidden elements
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('.emoji-hidden').forEach((el) => el.remove());
      return clone.textContent;
    });

    console.log('[Test] Visible text:', visibleText);

    // Should NOT contain the shortcode text
    expect(visibleText).not.toContain(':+1:');

    // Should contain either the Unicode character or be replaced by widget
    // (The actual Unicode character might be 👍 or rendered as a widget)

    console.log('[Test] Unicode emoji rendering test passed');
  });

  test('should render blob emoji when custom shortcode is typed', async () => {
    console.log('[Test] Starting blob emoji rendering test');

    // Wait for the editor to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });

    // Create a new note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await page.waitForTimeout(1000);

    // Type blob emoji shortcode (blob emojis have "blob" prefix)
    // Use blob+1 which is the blob version of thumbs up
    await page.keyboard.type(':blob+1: ');
    await page.waitForTimeout(500);

    // Get the editor content
    const editor = page.locator('.ProseMirror');
    const editorHTML = await editor.innerHTML();
    console.log('[Test] Editor HTML:', editorHTML);

    // Verify the emoji is rendered as an image
    const customEmojiImage = await editor.locator('img.emoji-custom').count();
    expect(customEmojiImage).toBeGreaterThan(0);

    // The shortcode text should be hidden
    const hiddenShortcode = await editor.locator('.emoji-hidden').count();
    expect(hiddenShortcode).toBeGreaterThan(0);

    // The visible text should NOT contain the shortcode
    const visibleText = await editor.evaluate((el) => {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('.emoji-hidden').forEach((el) => el.remove());
      clone.querySelectorAll('img.emoji-custom').forEach((el) => el.remove());
      return clone.textContent;
    });

    console.log('[Test] Visible text:', visibleText);
    expect(visibleText).not.toContain(':blob+1:');

    console.log('[Test] Blob emoji rendering test passed');
  });

  test('should show emoji autocomplete when typing colon', async () => {
    console.log('[Test] Starting emoji autocomplete test');

    // Wait for the editor to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });

    // Create a new note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await page.waitForTimeout(1000);

    // Type colon and partial emoji name
    await page.keyboard.type(':thu');
    await page.waitForTimeout(500);

    // Check if autocomplete appears
    // The autocomplete is rendered via Tippy.js/floating-ui
    const autocomplete = page.locator('[role="dialog"]').or(page.locator('.tippy-content'));
    const isVisible = await autocomplete.isVisible().catch(() => false);

    expect(isVisible).toBe(true);

    console.log('[Test] Emoji autocomplete test passed');
  });

  test('should insert emoji from autocomplete', async () => {
    console.log('[Test] Starting emoji insertion from autocomplete test');

    // Wait for the editor to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });

    // Create a new note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await page.waitForTimeout(1000);

    // Type colon and partial emoji name (search for thumbs)
    await page.keyboard.type(':thu');
    await page.waitForTimeout(500);

    // Press Enter to select the first autocomplete suggestion
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);

    // Verify the emoji was inserted and rendered
    const editor = page.locator('.ProseMirror');

    // Should have emoji decoration
    const emojiElements = await editor.locator('.emoji-unicode, img.emoji-custom').count();
    expect(emojiElements).toBeGreaterThan(0);

    // Visible text should not show any shortcode with colons
    const visibleText = await editor.evaluate((el) => {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('.emoji-hidden').forEach((el) => el.remove());
      return clone.textContent;
    });

    // Should not contain :shortcode: pattern
    expect(visibleText).not.toMatch(/:[a-z_+-]+:/);

    console.log('[Test] Emoji insertion from autocomplete test passed');
  });

  test('should open emoji picker from toolbar', async () => {
    console.log('[Test] Starting emoji picker test');

    // Wait for the editor to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });

    // Create a new note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await page.waitForTimeout(1000);

    // Click emoji button in toolbar
    const emojiButton = page.getByTitle('Insert emoji').or(page.getByLabel('Insert emoji'));
    await emojiButton.click();
    await page.waitForTimeout(500);

    // Check if emoji picker dialog appears
    const emojiPicker = page.locator('[role="dialog"]').filter({ hasText: 'Emojis' });
    const isVisible = await emojiPicker.isVisible();

    expect(isVisible).toBe(true);

    console.log('[Test] Emoji picker test passed');
  });

  test('should insert emoji from picker', async () => {
    console.log('[Test] Starting emoji insertion from picker test');

    // Wait for the editor to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });

    // Create a new note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await page.waitForTimeout(1000);

    // Click emoji button in toolbar
    const emojiButton = page.getByTitle('Insert emoji').or(page.getByLabel('Insert emoji'));
    await emojiButton.click();
    await page.waitForTimeout(500);

    // Find and click an emoji in the picker (look for any emoji element)
    const firstEmoji = page.locator('[role="dialog"] .emoji').first();
    await firstEmoji.click();
    await page.waitForTimeout(500);

    // Verify the emoji was inserted
    const editor = page.locator('.ProseMirror');
    const emojiElements = await editor.locator('.emoji-unicode, img.emoji-custom').count();
    expect(emojiElements).toBeGreaterThan(0);

    console.log('[Test] Emoji insertion from picker test passed');
  });

  test('should show variant picker on right-click for emojis with variants', async () => {
    console.log('[Test] Starting variant picker test');

    // Wait for the editor to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });

    // Create a new note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    await page.waitForTimeout(1000);

    // Click emoji button in toolbar
    const emojiButton = page.getByTitle('Insert emoji').or(page.getByLabel('Insert emoji'));
    await emojiButton.click();
    await page.waitForTimeout(500);

    // Search for thumbs up emoji which has skin tone variants
    const searchInput = page.locator('[role="dialog"] input[type="text"]');
    await searchInput.fill('thumb');
    await page.waitForTimeout(300);

    // Find emoji with blue dot indicator (has variants)
    // Look for the thumbs up emoji specifically
    const emojiWithVariant = page
      .locator('[role="dialog"] [title*="+1"]')
      .or(page.locator('[role="dialog"] [data-shortcode="+1"]'))
      .first();

    // Right-click on it
    await emojiWithVariant.click({ button: 'right' });
    await page.waitForTimeout(500);

    // Check if variant popover appears with multiple emoji options
    // The variant popover should show 6 options: base + 5 skin tones
    const variantEmojis = page.locator('[role="tooltip"] .emoji, [role="menu"] .emoji');
    const variantCount = await variantEmojis.count();

    // Should have at least the base emoji + variants (6 total for skin tones)
    expect(variantCount).toBeGreaterThanOrEqual(2); // At least base + one variant

    console.log('[Test] Variant picker test passed - found', variantCount, 'variants');
  });
});
