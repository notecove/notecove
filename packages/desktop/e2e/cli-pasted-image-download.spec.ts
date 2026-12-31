/**
 * E2E regression test for gh#121: images pasted into the editor must be
 * downloadable via the CLI, not just listed by it.
 *
 * TipTapEditor's paste handler used to unconditionally save pasted images
 * through the legacy flat ImageStorage ('media/' directory, images table),
 * while the CLI attachment-download endpoints only read from the co-located
 * MediaStorage ('attachments/' directory, attachments table) that drag-and-drop
 * and comment-paste already use. This reproduces the literal CLI repro from
 * gh#121 for both a note body and a task body: paste an image, list it via the
 * CLI `attachments` endpoint, then download it via `attachments/:id` and
 * confirm the bytes round-trip byte-for-byte.
 */

import * as http from 'http';
import { test, expect, type Page, type ElectronApplication } from './fixtures';
import {
  getFirstSdId,
  createProject,
  createTask,
  getTestSocketPath,
} from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { selectTaskInMainWindow } from './utils/image-drop-test-helpers';

/**
 * Write a small deterministic red PNG to the clipboard (same construction as
 * image-paste.spec.ts's writeTestImageToClipboard).
 */
async function writeTestImageToClipboard(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(async ({ clipboard, nativeImage, ClipboardItem }) => {
    const width = 10;
    const height = 10;
    const bytesPerPixel = 4;
    const buffer = Buffer.alloc(width * height * bytesPerPixel);
    for (let i = 0; i < width * height; i++) {
      buffer[i * bytesPerPixel] = 255;
      buffer[i * bytesPerPixel + 1] = 0;
      buffer[i * bytesPerPixel + 2] = 0;
      buffer[i * bytesPerPixel + 3] = 255;
    }
    const image = nativeImage.createFromBitmap(buffer, { width, height });
    const png = Buffer.from(image.toPNG());
    await clipboard.write([
      new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) }),
    ]);
  });
}

/**
 * Dispatch a paste event with the clipboard's image data onto the element
 * matching `selector`, and return the exact bytes (base64) that were pasted —
 * reading back through the OS clipboard (rather than the bytes originally
 * written to it) because the write/read round-trip can itself alter bytes
 * (e.g. macOS's clipboard adds a color-profile/EXIF chunk on read), which is
 * unrelated to the save-routing bug under test here.
 */
async function pasteImageToElement(
  electronApp: ElectronApplication,
  page: Page,
  selector: string
): Promise<string> {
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

  await page.evaluate(
    ({ base64Data, selector }) => {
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

      const editor = document.querySelector(selector);
      if (editor) {
        editor.dispatchEvent(pasteEvent);
      }
    },
    { base64Data: pngBase64, selector }
  );

  return pngBase64;
}

/** List attachments via the CLI (JSON response). */
function cliListAttachments(
  socketPath: string,
  path: string
): Promise<{ statusCode: number; body: { attachments: Array<{ attachmentId: string }> } }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { socketPath, path, method: 'GET', headers: { Authorization: 'Bearer test-secret' } },
      (res) => {
        let data = '';
        res.on('data', (chunk: Buffer) => (data += chunk.toString()));
        res.on('end', () => {
          resolve({ statusCode: res.statusCode ?? 0, body: JSON.parse(data || '{}') });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

/**
 * Download an attachment via the CLI, collecting raw bytes. The existing
 * cliRequest() test helper decodes the response as a UTF-8 string, which
 * corrupts arbitrary binary data — this collects Buffer chunks instead.
 */
function cliDownloadAttachment(
  socketPath: string,
  path: string
): Promise<{ statusCode: number; data: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { socketPath, path, method: 'GET', headers: { Authorization: 'Bearer test-secret' } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({ statusCode: res.statusCode ?? 0, data: Buffer.concat(chunks) });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

test.describe('Pasted-image CLI download round-trip (gh#121)', () => {
  test.setTimeout(120000);

  test('an image pasted into a note body downloads correctly via the CLI', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const instanceId = `paste-dl-note-${testId}`;
    const socketPath = getTestSocketPath(instanceId);

    const inst = await launchInstance({ name: instanceId, timeout: 120000 });
    await waitForEditorReady(inst.window, { timeout: 30000 });

    await inst.window.click('button[title="Create note"]');
    await waitForEditorReady(inst.window);

    const noteId = await inst.window
      .locator('[data-testid="note-list-item"].Mui-selected')
      .getAttribute('data-note-id');
    expect(noteId).toBeTruthy();

    const editor = inst.window.locator('.ProseMirror');
    await editor.click();

    await writeTestImageToClipboard(inst.app);
    const expectedBase64 = await pasteImageToElement(inst.app, inst.window, '.ProseMirror');

    const imageNode = inst.window.locator('.ProseMirror .notecove-image');
    await expect(imageNode).toBeVisible({ timeout: 5000 });

    // The CLI reads the CRDT-persisted document, not the live editor state, so
    // give the autosave/CRDT-sync pipeline time to catch up before asserting.
    await expect(async () => {
      const listResult = await cliListAttachments(socketPath, `/cli/notes/${noteId}/attachments`);
      expect(listResult.statusCode).toBe(200);
      expect(listResult.body.attachments.length).toBe(1);

      const attachmentId = listResult.body.attachments[0]?.attachmentId;
      expect(attachmentId).toBeTruthy();

      const downloadResult = await cliDownloadAttachment(
        socketPath,
        `/cli/notes/${noteId}/attachments/${attachmentId}`
      );
      expect(downloadResult.statusCode).toBe(200);
      expect(downloadResult.data.toString('base64')).toBe(expectedBase64);
    }).toPass({ timeout: 30000 });
  });

  test('an image pasted into a task body downloads correctly via the CLI', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const instanceId = `paste-dl-task-${testId}`;
    const socketPath = getTestSocketPath(instanceId);

    const inst = await launchInstance({ name: instanceId, timeout: 120000 });
    await waitForEditorReady(inst.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst.window);
    const project = await createProject(inst.window, sdId, 'Paste DL Task', 'pdt');
    const task = await createTask(inst.window, project.id, 'Paste DL Target');

    await selectTaskInMainWindow(inst.window, task.title);

    const rightPanel = inst.window.locator('#right-panel');
    const taskEditor = rightPanel.locator('.ProseMirror:not([aria-label="Add a comment"])');
    await expect(taskEditor).toBeVisible({ timeout: 5000 });
    await taskEditor.click();

    await writeTestImageToClipboard(inst.app);
    const expectedBase64 = await pasteImageToElement(
      inst.app,
      inst.window,
      '#right-panel .ProseMirror:not([aria-label="Add a comment"])'
    );

    await expect(taskEditor.locator('.notecove-image')).toBeVisible({ timeout: 5000 });

    // The CLI reads the CRDT-persisted document, not the live editor state, so
    // give the autosave/CRDT-sync pipeline time to catch up before asserting.
    await expect(async () => {
      const listResult = await cliListAttachments(socketPath, `/cli/tasks/${task.id}/attachments`);
      expect(listResult.statusCode).toBe(200);
      expect(listResult.body.attachments.length).toBe(1);

      const attachmentId = listResult.body.attachments[0]?.attachmentId;
      expect(attachmentId).toBeTruthy();

      const downloadResult = await cliDownloadAttachment(
        socketPath,
        `/cli/tasks/${task.id}/attachments/${attachmentId}`
      );
      expect(downloadResult.statusCode).toBe(200);
      expect(downloadResult.data.toString('base64')).toBe(expectedBase64);
    }).toPass({ timeout: 30000 });
  });
});
