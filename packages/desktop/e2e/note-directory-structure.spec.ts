/**
 * Note Directory Structure E2E Test
 *
 * Verifies that when a note is created, all required subdirectories
 * (logs/, snapshots/, attachments/) are created upfront to prevent
 * iCloud sync conflicts.
 */

import { test, expect } from './fixtures';
import { existsSync } from 'fs';
import { join } from 'path';

test.describe('Note Directory Structure', () => {
  test('should create logs, snapshots, and attachments directories when creating a note', async ({
    page,
  }) => {
    // Wait for the app to fully initialize
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 30000 });
    await page.waitForTimeout(2000);

    // Get the SD info (path is needed to check filesystem)
    const sdInfo = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return { id: sds[0].id, path: sds[0].path };
    });

    // Create a new note
    const noteId = await page.evaluate(async (sdId: string) => {
      return await window.electronAPI.note.create(sdId, '', '');
    }, sdInfo.id);

    // Wait for the note to be fully created and persisted
    await page.waitForTimeout(2000);

    // Check filesystem directly from test runner (Node.js context)
    // Compute sharded path: notes/{noteId[0]}/{noteId[1]}/{noteId}/
    const first = noteId[0].toLowerCase();
    const second = noteId[1].toLowerCase();
    const noteDir = join(sdInfo.path, 'notes', first, second, noteId);

    expect(existsSync(noteDir)).toBe(true);
    expect(existsSync(join(noteDir, 'logs'))).toBe(true);
    expect(existsSync(join(noteDir, 'snapshots'))).toBe(true);
    expect(existsSync(join(noteDir, 'attachments'))).toBe(true);
  });
});
