/**
 * Shared helpers for E2E tests that simulate dragging/dropping an image file
 * (via a synthetic DragEvent) onto a ProseMirror editor or comment composer.
 *
 * Extracted from gh#106's drag-drop test suite, where each spec file had
 * reimplemented its own copy of these three functions.
 */

import { ElectronApplication, Page } from 'playwright';
import { expect } from '@playwright/test';
import fs from 'fs/promises';
import path from 'path';

/** Create a small synthetic PNG file on disk for drag-drop tests. */
export async function createTestImageFile(
  electronApp: ElectronApplication,
  dir: string,
  filename: string,
  rgb: [number, number, number] = [0, 255, 0]
): Promise<string> {
  const imagePath = path.join(dir, filename);

  const pngBuffer = await electronApp.evaluate(async ({ nativeImage }, [r, g, b]) => {
    const width = 10;
    const height = 10;
    const bytesPerPixel = 4;
    const buffer = Buffer.alloc(width * height * bytesPerPixel);
    for (let i = 0; i < width * height; i++) {
      buffer[i * bytesPerPixel] = r;
      buffer[i * bytesPerPixel + 1] = g;
      buffer[i * bytesPerPixel + 2] = b;
      buffer[i * bytesPerPixel + 3] = 255;
    }
    const image = nativeImage.createFromBitmap(buffer, { width, height });
    return image.toPNG().toString('base64');
  }, rgb);

  const pngData = Buffer.from(pngBuffer, 'base64');
  await fs.writeFile(imagePath, pngData);

  return imagePath;
}

/** Dispatch a drop event with file data onto a given element (by selector). */
export async function dropImageToElement(
  page: Page,
  selector: string,
  imagePath: string,
  imageData: Buffer
): Promise<void> {
  const filename = path.basename(imagePath);
  const base64Data = imageData.toString('base64');

  await page.evaluate(
    ({ base64, name, sel }) => {
      const binaryString = atob(base64);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      const blob = new Blob([bytes], { type: 'image/png' });
      const file = new File([blob], name, { type: 'image/png' });

      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(file);

      const target = document.querySelector(sel);
      if (!target) {
        console.error('[Test] Drop target not found for selector:', sel);
        return;
      }

      const dragEnterEvent = new DragEvent('dragenter', {
        dataTransfer,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(dragEnterEvent);

      const dragOverEvent = new DragEvent('dragover', {
        dataTransfer,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(dragOverEvent);

      setTimeout(() => {
        const dropEvent = new DragEvent('drop', {
          dataTransfer,
          bubbles: true,
          cancelable: true,
        });
        target.dispatchEvent(dropEvent);
      }, 50);
    },
    { base64: base64Data, name: filename, sel: selector }
  );

  await page.waitForTimeout(200);
}

/** Switch the main window's task list filter to "All" (if shown) and open the given task. */
export async function selectTaskInMainWindow(page: Page, taskTitle: string): Promise<void> {
  const allButton = page.locator('button[value="all"]');
  if (await allButton.isVisible()) {
    await allButton.click();
  }

  const taskElement = page.locator(`text=${taskTitle}`).first();
  await expect(taskElement).toBeVisible({ timeout: 5000 });
  await taskElement.click();
}
