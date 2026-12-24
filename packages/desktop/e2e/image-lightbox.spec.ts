/**
 * E2E Tests: Image Lightbox
 *
 * Tests that clicking an image opens the lightbox and displays it correctly
 * for Phase 12 format images (media.saveForNote / mediaRef IDs).
 *
 * Regression test for: lightbox calling only image.getDataUrl (legacy API),
 * which returns null for Phase 12 mediaRef IDs like "notes_{noteId}_{attachmentId}",
 * causing "Failed to load image" when trying to view an image full-size.
 */

import { test, expect } from './fixtures';
import { waitForAppReady, waitForEditorReady, KEYBOARD_SETTLE } from './utils/e2e-wait-helpers';

/**
 * Minimal 1×1 transparent PNG for testing.
 */
function createMinimalPng(): number[] {
  return [
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a, // PNG signature
    0x00,
    0x00,
    0x00,
    0x0d,
    0x49,
    0x48,
    0x44,
    0x52, // IHDR chunk
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    0x00,
    0x00,
    0x01, // 1x1 dimensions
    0x08,
    0x06,
    0x00,
    0x00,
    0x00,
    0x1f,
    0x15,
    0xc4, // RGBA, CRC
    0x89,
    0x00,
    0x00,
    0x00,
    0x0a,
    0x49,
    0x44,
    0x41, // IDAT chunk
    0x54,
    0x78,
    0x9c,
    0x63,
    0x00,
    0x01,
    0x00,
    0x00,
    0x05,
    0x00,
    0x01,
    0x0d,
    0x0a,
    0x2d,
    0xb4,
    0x00, // CRC
    0x00,
    0x00,
    0x00,
    0x49,
    0x45,
    0x4e,
    0x44,
    0xae, // IEND chunk
    0x42,
    0x60,
    0x82,
  ];
}

/**
 * Simulate dropping a PNG image into the editor via synthetic DragEvent.
 * Playwright does not support native file drag-drop into Electron windows.
 */
async function dropImageToEditor(
  page: import('@playwright/test').Page,
  imageBytes: number[]
): Promise<void> {
  const base64 = Buffer.from(imageBytes).toString('base64');

  await page.evaluate(
    ({ b64 }: { b64: string }) => {
      const binaryString = atob(b64);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      const blob = new Blob([bytes], { type: 'image/png' });
      const file = new File([blob], 'test-lightbox.png', { type: 'image/png' });
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(file);

      const editor = document.querySelector('.ProseMirror');
      if (!editor) throw new Error('ProseMirror editor not found');

      editor.dispatchEvent(
        new DragEvent('dragenter', { dataTransfer, bubbles: true, cancelable: true })
      );
      editor.dispatchEvent(
        new DragEvent('dragover', { dataTransfer, bubbles: true, cancelable: true })
      );

      setTimeout(() => {
        editor.dispatchEvent(
          new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true })
        );
      }, 50);
    },
    { b64: base64 }
  );

  // Wait for the in-browser setTimeout(50) + async IPC save to complete
  await page.waitForTimeout(KEYBOARD_SETTLE + 500);
}

test.describe('Image Lightbox', () => {
  test.beforeEach(async ({ page }) => {
    await waitForAppReady(page);
  });

  test('Phase 12 image opens in lightbox without error', async ({ page }) => {
    // Create a new note — gives us a noteId so the drop uses media.saveForNote (Phase 12 format).
    // Phase 12 stores images as notes_{noteId}_{attachmentId} (mediaRef), not in the legacy
    // hash-based images table. The lightbox must call media.getByRef, not only image.getDataUrl.
    await page.click('button[title="Create note"]');
    await waitForEditorReady(page);

    const editor = page.locator('.ProseMirror');
    await editor.click();

    // Drop the image — saved via media.saveForNote because noteId is present in the editor
    await dropImageToEditor(page, createMinimalPng());

    // Verify the notecoveImage node was inserted
    const imageNode = page.locator('.ProseMirror .notecove-image');
    await expect(imageNode).toBeVisible({ timeout: 8000 });

    // Wait for the inline image to finish loading via media.getByRef (IntersectionObserver)
    const imgElement = page.locator('.ProseMirror .notecove-image-element');
    await expect(imgElement).toBeVisible({ timeout: 8000 });
    // Image src should be a data URL once loaded
    await expect(imgElement).toHaveAttribute('src', /^data:image\//, { timeout: 8000 });

    // Click the image to trigger the lightbox
    await imgElement.click();
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // The lightbox close button confirms the overlay is open
    const closeButton = page.locator('button[aria-label="Close lightbox"]');
    await expect(closeButton).toBeVisible({ timeout: 5000 });

    // The lightbox must NOT show the error text
    await expect(page.locator('text="Failed to load image"')).not.toBeVisible();

    // The lightbox must show the full-size image as a data URL.
    // The lightbox img is rendered by ImageLightbox into document.body via createPortal.
    // We distinguish it from the inline editor img (class: notecove-image-element) using :not().
    const lightboxImg = page.locator('img[src^="data:image/"]:not(.notecove-image-element)');
    await expect(lightboxImg).toBeVisible({ timeout: 5000 });

    // Close the lightbox
    await page.keyboard.press('Escape');
    await expect(closeButton).not.toBeVisible({ timeout: 3000 });
  });
});
