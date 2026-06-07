/**
 * E2E Tests: Attachments Panel
 *
 * Tests the "View All Attachments" side panel that lists all non-deleted
 * attachments for the currently open note, regardless of whether they
 * are embedded in the editor body.
 *
 * The panel is opened via a Collections icon button in the EditorToolbar.
 */

import { test, expect } from './fixtures';
import { getFirstSdId, createNote } from './cross-machine-sync-helpers';
import { waitForAppReady, waitForEditorReady } from './utils/e2e-wait-helpers';
import { writeFileSync, mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

function createTempFile(filename: string, content: string): string {
  const tempDir = mkdtempSync(join(tmpdir(), 'notecove-attach-panel-'));
  const filePath = join(tempDir, filename);
  writeFileSync(filePath, content, 'utf-8');
  return filePath;
}

test.describe('Attachments Panel', () => {
  test('toolbar button opens the attachments panel', async ({ page }) => {
    await waitForAppReady(page);
    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId, null, 'Attachments Panel Test');

    // Navigate to the note by clicking it in the list
    const noteItem = page.locator(`[data-testid="note-list-item"]`).first();
    await expect(noteItem).toBeVisible({ timeout: 10000 });
    await noteItem.click();
    await waitForEditorReady(page);

    // Panel should not be visible yet
    const panelHeader = page.getByTestId('attachments-panel');
    await expect(panelHeader).not.toBeVisible();

    // Click the toolbar Collections button
    const toolbarButton = page.getByTestId('toolbar-attachments-panel-button');
    await expect(toolbarButton).toBeVisible({ timeout: 5000 });
    await toolbarButton.click();

    // Panel header must appear
    await expect(panelHeader).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('Attachments', { exact: true })).toBeVisible({ timeout: 5000 });
  });

  test('panel lists attachments added via IPC', async ({ page }) => {
    await waitForAppReady(page);
    const sdId = await getFirstSdId(page);
    const { id: noteId } = await createNote(page, sdId, null, 'Panel Attachments List Test');

    // Add a file attachment via IPC
    const filePath = createTempFile('report.txt', 'Test attachment content');
    await page.evaluate(
      async ({ noteId, sdId, filePath }) => {
        return window.electronAPI.attachment.addFile('note', noteId, sdId, filePath, 'text/plain');
      },
      { noteId, sdId, filePath }
    );

    // Navigate to the note. Target it by id — fresh instances also contain the
    // seeded "Welcome to NoteCove" note, so `.first()` can race onto the wrong
    // note and show an empty attachments panel.
    const noteItem = page.locator(`[data-testid="note-list-item"][data-note-id="${noteId}"]`);
    await expect(noteItem).toBeVisible({ timeout: 10000 });
    await noteItem.click();
    await waitForEditorReady(page);

    // Open the panel
    const toolbarButton = page.getByTestId('toolbar-attachments-panel-button');
    await expect(toolbarButton).toBeVisible({ timeout: 5000 });
    await toolbarButton.click();

    // Panel must show the attachment filename
    await expect(page.getByTestId('attachments-panel')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('report.txt')).toBeVisible({ timeout: 5000 });
  });

  test('panel shows empty state when note has no attachments', async ({ page }) => {
    await waitForAppReady(page);
    const sdId = await getFirstSdId(page);
    await createNote(page, sdId, null, 'Empty Attachments Test');

    // Navigate to the note
    const noteItem = page.locator('[data-testid="note-list-item"]').first();
    await expect(noteItem).toBeVisible({ timeout: 10000 });
    await noteItem.click();
    await waitForEditorReady(page);

    // Open the panel
    const toolbarButton = page.getByTestId('toolbar-attachments-panel-button');
    await expect(toolbarButton).toBeVisible({ timeout: 5000 });
    await toolbarButton.click();

    // Panel must show an empty state message
    await expect(page.getByTestId('attachments-panel')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('No attachments', { exact: false })).toBeVisible({ timeout: 5000 });
  });

  test('close button hides the attachments panel', async ({ page }) => {
    await waitForAppReady(page);
    const sdId = await getFirstSdId(page);
    await createNote(page, sdId, null, 'Close Panel Test');

    // Navigate to the note
    const noteItem = page.locator('[data-testid="note-list-item"]').first();
    await expect(noteItem).toBeVisible({ timeout: 10000 });
    await noteItem.click();
    await waitForEditorReady(page);

    // Open the panel
    const toolbarButton = page.getByTestId('toolbar-attachments-panel-button');
    await toolbarButton.click();
    const panel = page.getByTestId('attachments-panel');
    await expect(panel).toBeVisible({ timeout: 5000 });

    // Click close button inside the panel
    const closeButton = page.getByTestId('attachments-panel-close');
    await expect(closeButton).toBeVisible({ timeout: 3000 });
    await closeButton.click();

    await expect(panel).not.toBeVisible({ timeout: 5000 });
  });

  test('toolbar button toggles panel off when already open', async ({ page }) => {
    await waitForAppReady(page);
    const sdId = await getFirstSdId(page);
    await createNote(page, sdId, null, 'Toggle Panel Test');

    // Navigate to the note
    const noteItem = page.locator('[data-testid="note-list-item"]').first();
    await expect(noteItem).toBeVisible({ timeout: 10000 });
    await noteItem.click();
    await waitForEditorReady(page);

    const toolbarButton = page.getByTestId('toolbar-attachments-panel-button');
    const panel = page.getByTestId('attachments-panel');

    // Open
    await toolbarButton.click();
    await expect(panel).toBeVisible({ timeout: 5000 });

    // Toggle off by clicking the button again
    await toolbarButton.click();
    await expect(panel).not.toBeVisible({ timeout: 5000 });
  });
});
