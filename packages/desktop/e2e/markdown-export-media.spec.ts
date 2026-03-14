/**
 * Markdown Export with Media E2E Tests
 *
 * Phase 16.1: Test markdown export with ordinal-based media system
 *
 * Tests:
 * - Export notes with ordinal-based media references
 * - Media files copied to attachments folder with original filenames
 * - Markdown image syntax with correct relative paths
 * - Multiple media attachments with unique filenames
 * - Backward compatibility with legacy hash-based media (if present)
 */

import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { resolve, join } from 'path';
import { mkdtempSync, rmSync, readdirSync, readFileSync, existsSync, statSync } from 'fs';
import { tmpdir } from 'os';
import {
  waitForEditorReady,
  DEBOUNCE_SAVE_PERIOD,
  CRDT_SYNC_BARRIER,
} from './utils/e2e-wait-helpers';

/** No observable signal for export file I/O completion; must use a raw timeout. */
const EXPORT_FILE_IO_SETTLE = 4000;

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;
let exportDir: string;

test.beforeEach(async () => {
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-media-export-'));
  exportDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-media-export-output-'));
  console.log('[E2E Media Export] Launching Electron with userData at:', testUserDataDir);
  console.log('[E2E Media Export] Export directory:', exportDir);

  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    timeout: 120000,
  });

  page = await electronApp.firstWindow({ timeout: 120000 });

  page.on('console', (msg) => {
    console.log('[Renderer Console]:', msg.text());
  });

  await page.waitForSelector('text=Folders', { timeout: 30000 });
  await waitForEditorReady(page);

  // Mock Electron dialogs
  await electronApp.evaluate(
    ({ dialog }, { exportPath }) => {
      dialog.showOpenDialog = async () => {
        return { canceled: false, filePaths: [exportPath] };
      };
      dialog.showMessageBox = async () => {
        return { response: 0, checkboxChecked: false };
      };
    },
    { exportPath: exportDir }
  );
}, 180000);

test.afterEach(async () => {
  await electronApp.close();

  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
    rmSync(exportDir, { recursive: true, force: true });
    console.log('[E2E Media Export] Cleaned up test directories');
  } catch (err) {
    console.error('[E2E Media Export] Failed to clean up test directories:', err);
  }
});

test.describe.serial('Markdown Export - Media with Ordinal System', () => {
  test.setTimeout(300000); // 5 minutes for media export tests

  async function createTestImage(width: number, height: number): Promise<Buffer> {
    // Create a minimal 1x1 transparent PNG for testing
    // This is a valid PNG file (1x1 pixel, transparent)
    // We ignore width/height params since we just need any valid PNG for tests
    const png = Buffer.from([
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
      0x00, // Compressed data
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
      0x82, // CRC
    ]);
    return png;
  }

  // TODO: This test requires note.get() and note.update() API methods that don't currently exist.
  // The note API only provides CRDT operations (load/unload/getState/applyUpdate), not direct content access.
  // To properly test this, we would need to either:
  // 1. Add note.get()/update() methods to the preload API
  // 2. Manipulate note content through CRDT updates
  // 3. Simulate UI interactions to insert images
  test.skip('should export note with single media attachment to attachments folder', async () => {
    // Create a note
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);

    const uniqueTitle = `Media Export Test ${Date.now()}`;
    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type(uniqueTitle);
    await editor.press('Enter');
    await editor.type('Note with an image attachment.');

    // Wait for note to appear in list
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    await expect(notesList.locator(`li:has-text("${uniqueTitle}")`)).toBeVisible({
      timeout: 10000,
    });

    // Get the note ID and SD ID for media attachment
    const { noteId, sdId } = await page.evaluate(async () => {
      const api = window as unknown as {
        electronAPI: {
          note: {
            list: (
              sdId: string,
              folderId?: string | null
            ) => Promise<{ id: string; title: string; sdId: string }[]>;
          };
          sd: {
            list: () => Promise<{ id: string }[]>;
          };
        };
      };
      const sds = await api.electronAPI.sd.list();
      const sdId = sds[0]?.id;
      if (!sdId) throw new Error('No SD found');
      const notes = await api.electronAPI.note.list(sdId);
      return { noteId: notes[0]?.id, sdId };
    });

    console.log('[E2E Media Export] Note ID:', noteId, 'SD ID:', sdId);

    // Add media to the note via IPC
    const testImage = await createTestImage(100, 100);
    const mediaResult = await page.evaluate(
      async ({ sdId, noteId, imageData, filename }) => {
        const api = window as unknown as {
          electronAPI: {
            media: {
              saveForNote: (
                sdId: string,
                noteId: string,
                data: Uint8Array,
                mimeType: string,
                originalFilename: string
              ) => Promise<{
                ordinal: number;
                filename: string;
                metadataFilename: string;
                mediaRef: string;
              }>;
            };
          };
        };

        const uint8Array = new Uint8Array(imageData);
        return api.electronAPI.media.saveForNote(sdId, noteId, uint8Array, 'image/png', filename);
      },
      { sdId, noteId, imageData: Array.from(testImage), filename: 'test-photo.png' }
    );

    console.log('[E2E Media Export] Media added:', mediaResult);

    // Insert the image into the note content
    await page.evaluate(
      async ({ noteId, ordinal, sdId }) => {
        const api = window as unknown as {
          electronAPI: {
            note: {
              get: (noteId: string) => Promise<{ content: unknown }>;
              update: (noteId: string, updates: { content: unknown }) => Promise<unknown>;
            };
          };
        };

        // Get current content
        const note = await api.electronAPI.note.get(noteId);
        const content = note.content as { type: string; content?: unknown[] };

        // Build the image reference in ordinal format
        const imageId = `notes_${noteId}_${ordinal}`;

        // Insert image node after first paragraph
        const newContent = {
          ...content,
          content: [
            ...(content.content || []),
            {
              type: 'notecoveImage',
              attrs: {
                imageId,
                sdId,
                alt: 'Test Photo',
              },
            },
          ],
        };

        return api.electronAPI.note.update(noteId, { content: newContent });
      },
      { noteId, ordinal: mediaResult.ordinal, sdId: mediaResult.sdId }
    );

    await page.waitForTimeout(CRDT_SYNC_BARRIER); // No observable signal for CRDT sync to disk

    // Export the note
    const targetNote = notesList.locator(`li:has-text("${uniqueTitle}")`);
    await targetNote.click({ button: 'right' });

    const exportOption = page.locator('[role="menuitem"]:has-text("Export to Markdown")');
    await expect(exportOption).toBeVisible({ timeout: 5000 });
    await exportOption.click();

    await page.waitForTimeout(EXPORT_FILE_IO_SETTLE); // No observable signal for export file I/O

    // Verify markdown file was created
    const files = readdirSync(exportDir).filter((f) => f.endsWith('.md'));
    console.log('[E2E Media Export] Markdown files created:', files);
    expect(files.length).toBeGreaterThanOrEqual(1);

    const testFile = files.find((f) => f.includes('Media Export Test'));
    expect(testFile).toBeDefined();

    // Verify attachments folder was created
    const baseFilename = testFile!.replace(/\.md$/, '');
    const attachmentsFolder = `${baseFilename}_attachments`;
    const attachmentsFolderPath = join(exportDir, attachmentsFolder);

    console.log('[E2E Media Export] Looking for attachments folder:', attachmentsFolder);
    expect(existsSync(attachmentsFolderPath)).toBe(true);

    // Verify media file was copied with original filename
    const mediaFiles = readdirSync(attachmentsFolderPath);
    console.log('[E2E Media Export] Media files in attachments:', mediaFiles);

    // Should have the original filename (or similar)
    const bmpFile = mediaFiles.find((f) => f.endsWith('.png'));
    expect(bmpFile).toBeDefined();

    // Verify markdown content has correct image reference
    const markdownContent = readFileSync(join(exportDir, testFile!), 'utf-8');
    console.log('[E2E Media Export] Markdown content:', markdownContent);

    expect(markdownContent).toContain('Media Export Test');
    expect(markdownContent).toContain('Note with an image attachment.');

    // Should have markdown image syntax: ![alt text](path/to/image.png)
    expect(markdownContent).toMatch(/!\[.*\]\(.*\.png\)/);

    // The path should reference the attachments folder
    expect(markdownContent).toContain(attachmentsFolder);

    console.log('[E2E Media Export] ✅ Note with media exported correctly');
  });

  // TODO: Same as above - requires note.get()/update() API methods
  test.skip('should export note with multiple media attachments preserving original filenames', async () => {
    // Create a note
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);

    const uniqueTitle = `Multi Media Export ${Date.now()}`;
    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type(uniqueTitle);
    await editor.press('Enter');
    await editor.type('Note with multiple images.');

    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    await expect(notesList.locator(`li:has-text("${uniqueTitle}")`)).toBeVisible({
      timeout: 10000,
    });

    const { noteId, sdId } = await page.evaluate(async () => {
      const api = window as unknown as {
        electronAPI: {
          note: {
            list: () => Promise<{ id: string; title: string }[]>;
          };
          sd: {
            list: () => Promise<{ id: string }[]>;
          };
        };
      };
      const notes = await api.electronAPI.note.list();
      const sds = await api.electronAPI.sd.list();
      return { noteId: notes[0]?.id, sdId: sds[0]?.id };
    });

    // Add three images with different filenames
    const image1 = await createTestImage(100, 100);
    const image2 = await createTestImage(200, 200);
    const image3 = await createTestImage(150, 150);

    const images = [
      { data: image1, filename: 'photo1.png', alt: 'First Photo' },
      { data: image2, filename: 'diagram.png', alt: 'Diagram' },
      { data: image3, filename: 'screenshot.png', alt: 'Screenshot' },
    ];

    const mediaResults: Array<{
      ordinal: number;
      filename: string;
      metadataFilename: string;
      mediaRef: string;
    }> = [];

    for (const image of images) {
      const result = await page.evaluate(
        async ({ sdId, noteId, imageData, filename }) => {
          const api = window as unknown as {
            electronAPI: {
              media: {
                saveForNote: (
                  sdId: string,
                  noteId: string,
                  data: Uint8Array,
                  mimeType: string,
                  originalFilename: string
                ) => Promise<{
                  ordinal: number;
                  filename: string;
                  metadataFilename: string;
                  mediaRef: string;
                }>;
              };
            };
          };

          const uint8Array = new Uint8Array(imageData);
          return api.electronAPI.media.saveForNote(sdId, noteId, uint8Array, 'image/png', filename);
        },
        { sdId, noteId, imageData: Array.from(image.data), filename: image.filename }
      );

      mediaResults.push(result);
      console.log('[E2E Media Export] Added media:', image.filename, 'ordinal:', result.ordinal);
    }

    // Insert all images into the note
    await page.evaluate(
      async ({ noteId, mediaResults, images }) => {
        const api = window as unknown as {
          electronAPI: {
            note: {
              get: (noteId: string) => Promise<{ content: unknown }>;
              update: (noteId: string, updates: { content: unknown }) => Promise<unknown>;
            };
          };
        };

        const note = await api.electronAPI.note.get(noteId);
        const content = note.content as { type: string; content?: unknown[] };

        const imageNodes = mediaResults.map((result, idx) => ({
          type: 'notecoveImage',
          attrs: {
            imageId: `notes_${noteId}_${result.ordinal}`,
            sdId: result.sdId,
            alt: images[idx]?.alt || 'Image',
          },
        }));

        const newContent = {
          ...content,
          content: [...(content.content || []), ...imageNodes],
        };

        return api.electronAPI.note.update(noteId, { content: newContent });
      },
      { noteId, mediaResults, images: images.map((img) => ({ alt: img.alt })) }
    );

    await page.waitForTimeout(CRDT_SYNC_BARRIER); // No observable signal for CRDT sync to disk

    // Export the note
    const targetNote = notesList.locator(`li:has-text("${uniqueTitle}")`);
    await targetNote.click({ button: 'right' });

    const exportOption = page.locator('[role="menuitem"]:has-text("Export to Markdown")');
    await expect(exportOption).toBeVisible({ timeout: 5000 });
    await exportOption.click();

    await page.waitForTimeout(EXPORT_FILE_IO_SETTLE); // No observable signal for export file I/O

    // Verify export
    const files = readdirSync(exportDir).filter((f) => f.endsWith('.md'));
    const testFile = files.find((f) => f.includes('Multi Media Export'));
    expect(testFile).toBeDefined();

    const baseFilename = testFile!.replace(/\.md$/, '');
    const attachmentsFolder = `${baseFilename}_attachments`;
    const attachmentsFolderPath = join(exportDir, attachmentsFolder);

    expect(existsSync(attachmentsFolderPath)).toBe(true);

    // Verify all media files were copied
    const mediaFiles = readdirSync(attachmentsFolderPath);
    console.log('[E2E Media Export] Media files:', mediaFiles);

    const bmpFiles = mediaFiles.filter((f) => f.endsWith('.png'));
    expect(bmpFiles.length).toBe(3);

    // Verify markdown content has all three images
    const markdownContent = readFileSync(join(exportDir, testFile!), 'utf-8');
    console.log('[E2E Media Export] Markdown with multiple images:', markdownContent);

    // Count image references
    const imageMatches = markdownContent.match(/!\[.*?\]\(.*?\.png\)/g);
    expect(imageMatches?.length).toBe(3);

    // Verify all alt texts are present
    expect(markdownContent).toContain('First Photo');
    expect(markdownContent).toContain('Diagram');
    expect(markdownContent).toContain('Screenshot');

    console.log('[E2E Media Export] ✅ Note with multiple media exported correctly');
  });

  test('should handle filename collisions with numeric suffixes', async () => {
    // Create two notes with the same title, each with an embedded image.
    // We use the clipboard + paste approach (same as image-paste.spec.ts) to properly
    // insert images into the note content via TipTap's handlePaste.
    const createButton = page.locator('#middle-panel button[title="Create note"]');

    // Helper to write a test image to clipboard using Electron's native API
    async function writeTestImageToClipboard(): Promise<void> {
      await electronApp.evaluate(async ({ clipboard, nativeImage }) => {
        // Create a small 10x10 colored bitmap
        const width = 10;
        const height = 10;
        const bytesPerPixel = 4; // RGBA
        const buffer = Buffer.alloc(width * height * bytesPerPixel);

        // Fill with colored pixels
        for (let i = 0; i < width * height; i++) {
          buffer[i * bytesPerPixel] = 255; // R
          buffer[i * bytesPerPixel + 1] = 0; // G
          buffer[i * bytesPerPixel + 2] = 0; // B
          buffer[i * bytesPerPixel + 3] = 255; // A
        }

        const image = nativeImage.createFromBitmap(buffer, { width, height });
        clipboard.writeImage(image);
      });
    }

    // Helper to paste image from clipboard into the editor
    async function pasteImageToEditor(): Promise<void> {
      // Get the PNG data from clipboard
      const pngBase64 = await electronApp.evaluate(async ({ clipboard }) => {
        const image = clipboard.readImage();
        const png = image.toPNG();
        return png.toString('base64');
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

      // Wait for image processing and debounce auto-save to complete
      await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);
    }

    // Note 1
    await createButton.click();
    await waitForEditorReady(page);

    let editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Duplicate Title');
    await editor.press('Enter');
    await editor.type('First note content.');
    await editor.press('Enter');

    // Insert image into note 1 via clipboard paste
    await writeTestImageToClipboard();
    await pasteImageToEditor();

    // Verify image was inserted
    const imageNode1 = page.locator('.ProseMirror .notecove-image');
    await expect(imageNode1).toBeVisible({ timeout: 5000 });
    console.log('[E2E Media Export] Image inserted into note 1');

    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for auto-save debounce to flush

    // Note 2 with same title
    await createButton.click();
    await waitForEditorReady(page);

    editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Duplicate Title');
    await editor.press('Enter');
    await editor.type('Second note content.');
    await editor.press('Enter');

    // Insert image into note 2 via clipboard paste
    await writeTestImageToClipboard();
    await pasteImageToEditor();

    // Verify image was inserted
    const imageNode2 = page.locator('.ProseMirror .notecove-image');
    await expect(imageNode2).toBeVisible({ timeout: 5000 });
    console.log('[E2E Media Export] Image inserted into note 2');

    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for auto-save debounce to flush

    // Multi-select both notes and export
    const notesList = page.locator('[data-testid="notes-list"]');
    const notes = notesList.locator('.MuiListItemButton-root');
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

    await notes.nth(0).click({ modifiers: [modifier] });
    await notes.nth(1).click({ modifiers: [modifier] });

    // Export
    await notes.first().click({ button: 'right' });
    const exportMenu = page.locator('[role="menuitem"]:has-text("Export")').first();
    await expect(exportMenu).toBeVisible({ timeout: 5000 });

    await exportMenu.click();

    await page.waitForTimeout(EXPORT_FILE_IO_SETTLE); // No observable signal for export file I/O

    // Verify files
    const files = readdirSync(exportDir).filter((f) => f.endsWith('.md'));
    console.log('[E2E Media Export] Files with duplicate titles:', files);

    // Should have two files with different names (collision handling)
    // E.g., "Duplicate Title.md" and "Duplicate Title (2).md"
    const duplicateFiles = files.filter(
      (f) => f.includes('Duplicate Title') || f.includes('Duplicate-Title')
    );
    expect(duplicateFiles.length).toBe(2);

    // Verify both attachments folders exist
    const exportContents = readdirSync(exportDir);
    const attachmentsFolders = exportContents.filter((item) => {
      const fullPath = join(exportDir, item);
      const isDir = statSync(fullPath).isDirectory();
      return isDir && item.includes('attachments');
    });

    console.log('[E2E Media Export] Attachments folders:', attachmentsFolders);
    expect(attachmentsFolders.length).toBeGreaterThanOrEqual(2);

    console.log('[E2E Media Export] ✅ Filename collision handling works');
  });

  test('should export empty note without creating attachments folder', async () => {
    // Create an empty note
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);

    const uniqueTitle = `Empty Note ${Date.now()}`;
    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type(uniqueTitle);

    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    await expect(notesList.locator(`li:has-text("${uniqueTitle}")`)).toBeVisible({
      timeout: 10000,
    });

    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for auto-save debounce to flush

    // Export
    const targetNote = notesList.locator(`li:has-text("${uniqueTitle}")`);
    await targetNote.click({ button: 'right' });

    const exportOption = page.locator('[role="menuitem"]:has-text("Export to Markdown")');
    await expect(exportOption).toBeVisible({ timeout: 5000 });
    await exportOption.click();

    await page.waitForTimeout(EXPORT_FILE_IO_SETTLE); // No observable signal for export file I/O

    // Verify markdown file was created
    const files = readdirSync(exportDir).filter((f) => f.endsWith('.md'));
    const testFile = files.find((f) => f.includes('Empty Note'));
    expect(testFile).toBeDefined();

    // Verify NO attachments folder was created
    const baseFilename = testFile!.replace(/\.md$/, '');
    const attachmentsFolder = `${baseFilename}_attachments`;
    const attachmentsFolderPath = join(exportDir, attachmentsFolder);

    expect(existsSync(attachmentsFolderPath)).toBe(false);

    // Verify markdown content is minimal
    const markdownContent = readFileSync(join(exportDir, testFile!), 'utf-8');
    expect(markdownContent).toContain('Empty Note');
    expect(markdownContent).not.toMatch(/!\[/); // No images

    console.log('[E2E Media Export] ✅ Empty note export without attachments folder');
  });
});
