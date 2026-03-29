/**
 * E2E Tests: File Attachment Insertion
 *
 * Tests the complete workflow of inserting generic file attachments into notes.
 * Verifies addFile IPC handler, storage, database records, and retrieval.
 *
 * @see plans/file-attachments/PLAN.md Phase 4
 */

import { test, expect } from './fixtures';
import { getFirstSdId, createNote } from './cross-machine-sync-helpers';
import { waitForAppReady } from './utils/e2e-wait-helpers';
import { writeFileSync, mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

/**
 * Create a temp file with the given content and extension for testing
 */
function createTempFile(filename: string, content: string): string {
  const tempDir = mkdtempSync(join(tmpdir(), 'notecove-file-test-'));
  const filePath = join(tempDir, filename);
  writeFileSync(filePath, content, 'utf-8');
  return filePath;
}

test.describe('File Attachment Insertion', () => {
  test('should add file attachment via IPC and return attachmentId', async ({ page }) => {
    await waitForAppReady(page);
    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId);

    const filePath = createTempFile('document.txt', 'Hello, world!');

    const result = await page.evaluate(
      async ({ noteId, sdId, filePath }) => {
        return window.electronAPI.attachment.addFile('note', noteId, sdId, filePath, 'text/plain');
      },
      { noteId, sdId, filePath }
    );

    expect(result.attachmentId).toBeTruthy();
    expect(typeof result.attachmentId).toBe('string');
    expect(result.attachmentId.length).toBe(26); // base32 ID
    expect(result.filename).toBe('document.txt');
    expect(result.mimeType).toBe('text/plain');
    expect(result.size).toBeGreaterThan(0);
  });

  test('should retrieve file path after adding file attachment', async ({ page }) => {
    await waitForAppReady(page);
    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId);

    const filePath = createTempFile('report.docx', 'fake docx content');

    const result = await page.evaluate(
      async ({ noteId, sdId, filePath }) => {
        return window.electronAPI.attachment.addFile(
          'note',
          noteId,
          sdId,
          filePath,
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        );
      },
      { noteId, sdId, filePath }
    );

    const retrievedPath = await page.evaluate(
      async ({ noteId, sdId, attachmentId }) => {
        return window.electronAPI.attachment.getFilePath('note', noteId, sdId, attachmentId);
      },
      { noteId, sdId, attachmentId: result.attachmentId }
    );

    expect(retrievedPath).toBeTruthy();
    expect(typeof retrievedPath).toBe('string');
    // Extension should come from filename, not MIME type mapping
    expect(retrievedPath).toContain('.docx');
    expect(retrievedPath).toContain(result.attachmentId);
  });

  test('should delete file attachment (soft delete) via IPC', async ({ page }) => {
    await waitForAppReady(page);
    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId);

    const filePath = createTempFile('archive.zip', 'fake zip content');

    const result = await page.evaluate(
      async ({ noteId, sdId, filePath }) => {
        return window.electronAPI.attachment.addFile(
          'note',
          noteId,
          sdId,
          filePath,
          'application/zip'
        );
      },
      { noteId, sdId, filePath }
    );

    // Soft delete
    await page.evaluate(
      async ({ attachmentId }) => {
        return window.electronAPI.attachment.deleteFile(attachmentId);
      },
      { attachmentId: result.attachmentId }
    );

    // After soft delete, getFilePath should return null
    const pathAfterDelete = await page.evaluate(
      async ({ noteId, sdId, attachmentId }) => {
        return window.electronAPI.attachment.getFilePath('note', noteId, sdId, attachmentId);
      },
      { noteId, sdId, attachmentId: result.attachmentId }
    );

    expect(pathAfterDelete).toBeNull();
  });

  test('should add file with application/octet-stream MIME type', async ({ page }) => {
    await waitForAppReady(page);
    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId);

    const filePath = createTempFile('data.bin', 'binary data');

    const result = await page.evaluate(
      async ({ noteId, sdId, filePath }) => {
        return window.electronAPI.attachment.addFile(
          'note',
          noteId,
          sdId,
          filePath,
          'application/octet-stream'
        );
      },
      { noteId, sdId, filePath }
    );

    expect(result.attachmentId).toBeTruthy();
    expect(result.filename).toBe('data.bin');

    // Verify file is retrievable
    const retrievedPath = await page.evaluate(
      async ({ noteId, sdId, attachmentId }) => {
        return window.electronAPI.attachment.getFilePath('note', noteId, sdId, attachmentId);
      },
      { noteId, sdId, attachmentId: result.attachmentId }
    );

    expect(retrievedPath).toBeTruthy();
    expect(retrievedPath).toContain('.bin');
  });

  test('should reject blocked file extensions', async ({ page }) => {
    await waitForAppReady(page);
    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId);

    const filePath = createTempFile('malware.exe', 'not real malware');

    const error = await page.evaluate(
      async ({ noteId, sdId, filePath }) => {
        try {
          await window.electronAPI.attachment.addFile(
            'note',
            noteId,
            sdId,
            filePath,
            'application/octet-stream'
          );
          return null;
        } catch (e) {
          return (e as Error).message;
        }
      },
      { noteId, sdId, filePath }
    );

    expect(error).toBeTruthy();
    expect(error).toContain('Blocked file type');
  });

  test('should store file with correct directory structure', async ({ page }) => {
    await waitForAppReady(page);
    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId);

    const filePath = createTempFile('notes.csv', 'col1,col2\nval1,val2');

    const result = await page.evaluate(
      async ({ noteId, sdId, filePath }) => {
        return window.electronAPI.attachment.addFile('note', noteId, sdId, filePath, 'text/csv');
      },
      { noteId, sdId, filePath }
    );

    const retrievedPath = await page.evaluate(
      async ({ noteId, sdId, attachmentId }) => {
        return window.electronAPI.attachment.getFilePath('note', noteId, sdId, attachmentId);
      },
      { noteId, sdId, attachmentId: result.attachmentId }
    );

    // Path should be in the notes/<shard>/<id>/attachments/ structure
    expect(retrievedPath).toContain('notes');
    expect(retrievedPath).toContain('attachments');
    expect(retrievedPath).toContain('.csv');
  });
});
