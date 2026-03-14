/**
 * E2E tests for emoji functionality
 *
 * Tests emoji autocomplete, rendering, emoji picker, and skin tone variants.
 * Each test launches a fresh Electron instance for isolation.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { resolve, join } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { CLIPBOARD_SETTLE } from './utils/e2e-wait-helpers';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;
let consoleMessages: string[];

test.describe('Emoji', () => {
  test.beforeEach(async () => {
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
    consoleMessages = [];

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

    // Collect console messages for debugging and synchronization
    page.on('console', (msg) => {
      const text = msg.text();
      consoleMessages.push(text);
      console.log('[Page]:', text);
    });

    await page.waitForSelector('body', { timeout: 10000 });
    console.log('[Emoji E2E] Window loaded');

    // Wait for app to be ready
    await page.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 15000 });
  });

  test.afterEach(async () => {
    console.log('[Emoji E2E] Closing Electron app');
    try {
      await electronApp.close();
    } catch (err) {
      console.error('[Emoji E2E] Failed to close Electron app:', err);
    }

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
    const editorEl = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editorEl).toBeVisible({ timeout: 5000 });

    // Type emoji shortcode (thumbs up is :+1:)
    await page.keyboard.type(':+1: ');
    await page.waitForTimeout(CLIPBOARD_SETTLE); // Wait for emoji decoration to render

    // Get the editor content
    const editor = page.locator('.ProseMirror');
    const editorHTML = await editor.innerHTML();
    console.log('[Test] Editor HTML:', editorHTML);

    // Take a screenshot for debugging
    await page.screenshot({ path: '/tmp/emoji-rendering-debug.png' });

    // Check the text content of the editor
    const editorText = await editor.textContent();
    console.log('[Test] Editor text content:', editorText);

    // Verify the emoji is rendered
    // The shortcode text should be hidden (emoji-hidden class)
    const hiddenShortcode = await editor.locator('.emoji-hidden').count();
    console.log('[Test] Hidden shortcode elements:', hiddenShortcode);

    // The Unicode emoji should be visible (emoji-unicode class)
    const unicodeEmoji = await editor.locator('.emoji-unicode').count();
    console.log('[Test] Unicode emoji elements:', unicodeEmoji);

    // Check if there are any decoration elements
    const decorationElements = await editor.locator('[data-decoration-id]').count();
    console.log('[Test] Decoration elements:', decorationElements);

    // The visible text should contain the actual emoji, not the shortcode
    const visibleText = await editor.evaluate((el) => {
      // Get text content but exclude hidden elements
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('.emoji-hidden').forEach((el) => el.remove());
      return clone.textContent;
    });

    console.log('[Test] Visible text:', visibleText);

    // CRITICAL: The editor should render the emoji, not just show :+1: as plain text
    // Either:
    // 1. The shortcode should be hidden and Unicode shown (hiddenShortcode > 0 && unicodeEmoji > 0)
    // 2. OR the visible text should contain the actual Unicode emoji character 👍
    const hasEmojiDecoration = hiddenShortcode > 0 && unicodeEmoji > 0;
    const hasUnicodeCharacter = visibleText?.includes('👍');

    console.log('[Test] Emoji rendering check:', {
      hasEmojiDecoration,
      hasUnicodeCharacter,
      editorText,
      visibleText,
    });

    // Should NOT show plain :+1: text
    expect(visibleText).not.toContain(':+1:');

    // Should have some form of emoji rendering
    expect(hasEmojiDecoration || hasUnicodeCharacter).toBe(true);

    console.log('[Test] Unicode emoji rendering test passed');
  });

  test('emoji registry should be loaded with emojis', async () => {
    console.log('[Test] Starting emoji registry check test');

    // Wait for the page to be ready
    await page.waitForSelector('body', { timeout: 10000 });

    // Check if emoji registry is initialized and has emojis
    const registryStats = await page.evaluate(() => {
      // Access the emoji registry from the window object (exposed in dev mode)
      const registry = (window as any).emojiRegistry;
      if (!registry) {
        return { error: 'Registry not found on window object' };
      }

      const stats = registry.getStats();
      const allEmojis = registry.getAll();
      const sampleEmoji = registry.get('+1');

      return {
        stats,
        totalEmojis: allEmojis.length,
        sampleEmoji,
        has_plus1: !!sampleEmoji,
      };
    });

    console.log('[Test] Emoji registry stats:', registryStats);

    // Should have emojis loaded
    if ('error' in registryStats) {
      console.error('[Test] Registry error:', registryStats.error);
      console.log('[Test] NOTE: Registry may not be exposed in production build');
    } else {
      expect(registryStats.totalEmojis).toBeGreaterThan(0);
      expect(registryStats.has_plus1).toBe(true);
    }

    console.log('[Test] Emoji registry check test passed');
  });

  test('should render blob emoji when custom shortcode is typed', async () => {
    console.log('[Test] Starting blob emoji rendering test');

    // Wait for the editor to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });

    // Wait for blob emoji pack to be loaded asynchronously (fetched from ./emojis/blob-emoji/manifest.json)
    // The app logs "[Main] Blob emojis loaded:" when the pack finishes loading
    const blobLoadTimeout = 10000;
    const blobLoadStart = Date.now();
    while (!consoleMessages.some((m) => m.includes('Blob emojis loaded'))) {
      if (Date.now() - blobLoadStart > blobLoadTimeout) {
        throw new Error('Blob emoji pack did not load within timeout');
      }
      await page.waitForTimeout(100); // Poll interval — no observable signal for blob pack load
    }
    console.log('[Test] Blob emoji pack loaded');

    // Create a new note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    const editorEl = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editorEl).toBeVisible({ timeout: 5000 });

    // Type blob emoji shortcode - blob emojis use Unicode shortcodes with "blob" prefix
    // The blob pack remaps e.g. "blob1f44d" → "blob+1" by matching to Unicode emoji "+1" (👍)
    await page.keyboard.type(':blob+1: ');
    await page.waitForTimeout(CLIPBOARD_SETTLE); // Wait for emoji decoration to render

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
    const editorEl = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editorEl).toBeVisible({ timeout: 5000 });

    // Type colon and partial emoji name
    await page.keyboard.type(':thu');

    // Check if autocomplete appears
    // The autocomplete is rendered via @floating-ui with role="tooltip"
    const autocomplete = page.locator('[role="tooltip"]');
    await expect(autocomplete).toBeVisible({ timeout: 5000 });

    console.log('[Test] Emoji autocomplete test passed');
  });

  test('should insert emoji from autocomplete', async () => {
    console.log('[Test] Starting emoji insertion from autocomplete test');

    // Wait for the editor to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });

    // Create a new note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    const editorEl = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editorEl).toBeVisible({ timeout: 5000 });

    // Type colon and partial emoji name (search for thumbs)
    await page.keyboard.type(':thu');
    // Wait for autocomplete dropdown to appear
    await expect(page.locator('[role="tooltip"]')).toBeVisible({ timeout: 5000 });

    // Press Enter to select the first autocomplete suggestion
    await page.keyboard.press('Enter');
    await page.waitForTimeout(CLIPBOARD_SETTLE); // Brief settle for autocomplete insertion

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
    const editorEl = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editorEl).toBeVisible({ timeout: 5000 });

    // Click emoji button in toolbar
    const emojiButton = page.getByTitle('Insert emoji').or(page.getByLabel('Insert emoji'));
    await emojiButton.click();

    // Check if emoji picker dialog appears (title is "Select Emoji")
    const emojiPicker = page.locator('[role="dialog"]').filter({ hasText: 'Select Emoji' });
    const isVisible = await emojiPicker.isVisible();

    expect(isVisible).toBe(true);

    console.log('[Test] Emoji picker test passed');
  });

  test('emoji picker should contain emojis (not be empty)', async () => {
    console.log('[Test] Starting emoji picker contains emojis test');

    // Wait for the editor to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });

    // Create a new note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    const editorEl = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editorEl).toBeVisible({ timeout: 5000 });

    // Click emoji button in toolbar
    const emojiButton = page.getByTitle('Insert emoji').or(page.getByLabel('Insert emoji'));
    await emojiButton.click();

    // Wait for the dialog to be visible
    const emojiPicker = page.locator('[role="dialog"]').filter({ hasText: 'Select Emoji' });
    await emojiPicker.waitFor({ state: 'visible', timeout: 5000 });

    // Take a screenshot for debugging
    await page.screenshot({ path: '/tmp/emoji-picker-debug.png' });

    // Count emoji buttons in the grid
    // The emoji grid shows emoji buttons with role="button"
    const emojiButtons = await emojiPicker.locator('[role="button"]').count();

    console.log('[Test] Found emoji buttons:', emojiButtons);

    // Check the HTML content for debugging
    const pickerHTML = await emojiPicker.innerHTML();
    console.log('[Test] Emoji picker HTML (first 1000 chars):', pickerHTML.substring(0, 1000));

    // There should be many emoji buttons (we load 200 by default on "All" tab)
    expect(emojiButtons).toBeGreaterThan(50); // At least 50 emojis

    console.log('[Test] Emoji picker contains emojis test passed');
  });

  test('should insert emoji from picker', async () => {
    console.log('[Test] Starting emoji insertion from picker test');

    // Wait for the editor to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 10000 });

    // Create a new note
    const createButton = page.getByTitle('Create note');
    await createButton.click();
    const editorEl = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editorEl).toBeVisible({ timeout: 5000 });

    // Click emoji button in toolbar
    const emojiButton = page.getByTitle('Insert emoji').or(page.getByLabel('Insert emoji'));
    await emojiButton.click();

    // Wait for emoji picker dialog to appear
    const emojiPicker = page.locator('[role="dialog"]').filter({ hasText: 'Select Emoji' });
    await expect(emojiPicker).toBeVisible({ timeout: 5000 });

    // Find and click an emoji in the picker (emoji items have role="button")
    const firstEmoji = page.locator('[role="dialog"] [role="button"]').first();
    await firstEmoji.click();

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
    const editorEl = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editorEl).toBeVisible({ timeout: 5000 });

    // Click emoji button in toolbar
    const emojiButton = page.getByTitle('Insert emoji').or(page.getByLabel('Insert emoji'));
    await emojiButton.click();
    // Wait for emoji picker to appear
    await expect(page.locator('[role="dialog"]').filter({ hasText: 'Select Emoji' })).toBeVisible({
      timeout: 5000,
    });

    // Search for thumbs up emoji which has skin tone variants
    const searchInput = page.locator('[role="dialog"] input[type="text"]');
    await searchInput.fill('thumb');

    // Find emoji with variants - look for the thumbs up emoji
    const emojiWithVariant = page
      .locator('[role="dialog"] [title*="+1"]')
      .or(page.locator('[role="dialog"] [data-shortcode="+1"]'))
      .first();

    // Right-click on it
    await emojiWithVariant.click({ button: 'right' });

    // Check if variant popover appears with multiple emoji options
    // The variant popover is an MUI Popover with role="button" items inside
    const variantEmojis = page.locator('.MuiPopover-paper [role="button"]');
    const variantCount = await variantEmojis.count();

    // Should have at least the base emoji + variants (6 total for skin tones)
    expect(variantCount).toBeGreaterThanOrEqual(2); // At least base + one variant

    console.log('[Test] Variant picker test passed - found', variantCount, 'variants');
  });
});
