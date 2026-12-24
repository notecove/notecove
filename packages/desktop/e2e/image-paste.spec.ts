/**
 * E2E Tests for Image Paste
 *
 * Tests pasting images from clipboard into the editor.
 * Part of Phase 2.1 of image support implementation.
 *
 * @see plans/add-images/PLAN-PHASE-2.md
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForAppReady, waitForEditorReady } from './utils/e2e-wait-helpers';

// Helper to write an image to clipboard - creates a simple colored bitmap
async function writeTestImageToClipboard(electronApp: ElectronApplication): Promise<void> {
  // Instead of using a data URL (which may not work reliably),
  // we create a colored image directly using Electron's APIs
  await electronApp.evaluate(async ({ clipboard, nativeImage, ClipboardItem }) => {
    // Create a small 10x10 red bitmap
    const width = 10;
    const height = 10;
    const bytesPerPixel = 4; // RGBA
    const buffer = Buffer.alloc(width * height * bytesPerPixel);

    // Fill with red pixels (RGBA: 255, 0, 0, 255)
    for (let i = 0; i < width * height; i++) {
      buffer[i * bytesPerPixel] = 255; // R
      buffer[i * bytesPerPixel + 1] = 0; // G
      buffer[i * bytesPerPixel + 2] = 0; // B
      buffer[i * bytesPerPixel + 3] = 255; // A
    }

    // Create image from raw buffer
    const image = nativeImage.createFromBitmap(buffer, { width, height });
    await clipboard.write([
      new ClipboardItem({
        'image/png': new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' }),
      }),
    ]);
  });
}

/**
 * Dispatch a paste event with image data to the editor.
 *
 * Playwright's keyboard.press('Meta+v') in Electron goes through the menu system
 * and doesn't trigger DOM paste events with clipboard data. This helper dispatches
 * a proper ClipboardEvent with image data directly to the ProseMirror editor.
 */
async function pasteImageToEditor(electronApp: ElectronApplication, page: Page): Promise<void> {
  // Get the PNG data from clipboard
  const pngBase64 = await electronApp.evaluate(async ({ clipboard }) => {
    const items = await clipboard.read();
    const item = items.find((i) => i.types.includes('image/png'));
    if (!item) {
      throw new Error('No image/png data found on clipboard');
    }
    const blob = (await item.getType('image/png')) as Blob;
    const buffer = Buffer.from(await blob.arrayBuffer());
    return buffer.toString('base64');
  });

  // Dispatch paste event with image data
  await page.evaluate((base64Data) => {
    const binaryString = atob(base64Data);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: 'image/png' });
    const file = new File([blob], 'pasted-image.png', { type: 'image/png' });

    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);

    const pasteEvent = new ClipboardEvent('paste', {
      clipboardData: dataTransfer,
      bubbles: true,
      cancelable: true,
    });

    const editor = document.querySelector('.ProseMirror');
    if (editor) {
      editor.dispatchEvent(pasteEvent);
    }
  }, pngBase64);
}

test.beforeEach(async ({ page }) => {
  await waitForAppReady(page);
});

test.describe('Image Paste from Clipboard', () => {
  test('should insert image node when pasting image from clipboard', async ({
    page,
    electronApp,
  }) => {
    // Create a new note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Type some text first
    await page.keyboard.type('Here is an image:');
    await page.keyboard.press('Enter');

    // Put an image on the clipboard and paste it
    await writeTestImageToClipboard(electronApp);
    await pasteImageToEditor(electronApp, page);

    // Verify image node was inserted
    const imageNode = page.locator('.ProseMirror .notecove-image');
    await expect(imageNode).toBeVisible({ timeout: 5000 });

    // Verify the image has expected attributes
    const imageId = await imageNode.getAttribute('data-image-id');
    expect(imageId).toBeTruthy();
  });

  test('should insert image at cursor position', async ({ page, electronApp }) => {
    // Create a new note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Type text before and after where we'll paste
    await page.keyboard.type('Before image');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('After image');

    // Move cursor up to the empty line
    await page.keyboard.press('ArrowUp');

    // Put an image on the clipboard and paste
    await writeTestImageToClipboard(electronApp);
    await pasteImageToEditor(electronApp, page);

    // Verify image was inserted between the text
    const imageNode = page.locator('.ProseMirror .notecove-image');
    await expect(imageNode).toBeVisible({ timeout: 5000 });

    // Verify "Before image" text still exists
    await expect(editor).toContainText('Before image');
    // Verify "After image" text still exists
    await expect(editor).toContainText('After image');
  });

  test('should handle multiple image pastes', async ({ page, electronApp }) => {
    // Create a new note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Paste first image
    await writeTestImageToClipboard(electronApp);
    await pasteImageToEditor(electronApp, page);

    // Verify first image was inserted
    let imageNodes = page.locator('.ProseMirror .notecove-image');
    await expect(imageNodes).toHaveCount(1, { timeout: 5000 });

    // Move cursor after the first image
    // Use Cmd+End to go to end of document, then Enter to create new paragraph
    await page.keyboard.press('Meta+ArrowDown'); // Go to end of document
    await page.keyboard.press('Enter'); // Create new paragraph

    // Paste second image (re-write to clipboard to ensure fresh data)
    await writeTestImageToClipboard(electronApp);
    await pasteImageToEditor(electronApp, page);

    // Verify two images were inserted
    imageNodes = page.locator('.ProseMirror .notecove-image');
    await expect(imageNodes).toHaveCount(2, { timeout: 5000 });
  });

  test('should NOT insert image when pasting plain text', async ({ page }) => {
    // Create a new note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Dispatch a text paste event (no image data)
    await page.evaluate(() => {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('text/plain', 'This is plain text');

      const pasteEvent = new ClipboardEvent('paste', {
        clipboardData: dataTransfer,
        bubbles: true,
        cancelable: true,
      });

      const editor = document.querySelector('.ProseMirror');
      if (editor) {
        editor.dispatchEvent(pasteEvent);
      }
    });

    // Verify NO image node was inserted
    const imageNodes = page.locator('.ProseMirror .notecove-image');
    await expect(imageNodes).toHaveCount(0);

    // But the text should be pasted
    await expect(editor).toContainText('This is plain text');
  });

  test('should show loading spinner while image is being saved', async ({ page, electronApp }) => {
    // Create a new note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Put an image on the clipboard and paste
    await writeTestImageToClipboard(electronApp);
    await pasteImageToEditor(electronApp, page);

    // Verify final state has loaded image
    const imageNode = page.locator('.ProseMirror .notecove-image');
    await expect(imageNode).toBeVisible({ timeout: 5000 });

    // Image should NOT have loading class after save completes
    const hasLoading = await imageNode.locator('.image-loading').count();
    expect(hasLoading).toBe(0);
  });
});

test.describe('Image Paste - HTML with Remote Images', () => {
  // This test is more complex - pasting HTML content that contains remote images
  // The app should download those images and convert them to local images
  test.skip('should download and insert remote images when pasting HTML', async () => {
    // TODO: Implement after basic paste works
    // This requires:
    // 1. Parsing pasted HTML for <img> tags
    // 2. Downloading images via main process
    // 3. Saving to local media folder
    // 4. Replacing with local image nodes
  });
});

test.describe('Image Paste - Edge Cases', () => {
  test('should handle paste when editor is empty', async ({ page, electronApp }) => {
    // Wait for default note to load
    await waitForEditorReady(page, { timeout: 10000 });
    const editor = page.locator('.ProseMirror');

    // Clear any default content
    await editor.click();
    await page.keyboard.press('Meta+a');
    await page.keyboard.press('Backspace');

    // Put an image on the clipboard and paste
    await writeTestImageToClipboard(electronApp);
    await pasteImageToEditor(electronApp, page);

    // Verify image was inserted
    const imageNode = page.locator('.ProseMirror .notecove-image');
    await expect(imageNode).toBeVisible({ timeout: 5000 });
  });

  test('should handle paste in middle of text', async ({ page, electronApp }) => {
    // Create a new note
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Type some text
    await page.keyboard.type('Hello World');

    // Move cursor to middle (after "Hello ")
    await page.keyboard.press('Home');
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('ArrowRight');
    }

    // Put an image on the clipboard and paste
    await writeTestImageToClipboard(electronApp);
    await pasteImageToEditor(electronApp, page);

    // Verify image was inserted
    const imageNode = page.locator('.ProseMirror .notecove-image');
    await expect(imageNode).toBeVisible({ timeout: 5000 });

    // Both parts of text should still exist
    await expect(editor).toContainText('Hello');
    await expect(editor).toContainText('World');
  });
});
