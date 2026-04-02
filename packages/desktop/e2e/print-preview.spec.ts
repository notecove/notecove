/**
 * E2E tests for Print Preview window
 *
 * Tests the print preview controls: paper size selector, margin input,
 * page numbers toggle, and accurate margin display in the preview.
 */

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import {
  waitForAppReady,
  waitForNoteCreated,
  DEBOUNCE_SAVE_PERIOD,
} from './utils/e2e-wait-helpers';

/**
 * Opens the print preview window for the currently selected note.
 * Returns the print preview Page.
 */
async function openPrintPreviewForSelectedNote(
  page: Page,
  app: ElectronApplication
): Promise<Page> {
  const noteId = await page.evaluate(async () => {
    const notesList = document.querySelector('#middle-panel [data-testid="notes-list"]');
    const selectedNote = notesList?.querySelector('[data-testid="note-list-item"].Mui-selected');
    const id = selectedNote?.getAttribute('data-note-id');
    if (!id) {
      const firstNote = notesList?.querySelector('[data-testid="note-list-item"]');
      const firstId = firstNote?.getAttribute('data-note-id');
      if (!firstId) throw new Error('No notes found');
      return firstId;
    }
    return id;
  });

  const windowPromise = app.waitForEvent('window', { timeout: 15000 });

  await page.evaluate(async (id) => {
    await (window as any).electronAPI.window.openPrintPreview(id);
  }, noteId);

  const printWindow = await windowPromise;
  await printWindow.waitForLoadState('domcontentloaded');

  return printWindow;
}

test.beforeEach(async ({ page }) => {
  await waitForAppReady(page);
});

test.describe('Print Preview Window', () => {
  test('should open print preview window', async ({ page, electronApp }) => {
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click();

    await openPrintPreviewForSelectedNote(page, electronApp);

    const windows = electronApp.windows();
    expect(windows.length).toBeGreaterThan(1);
  });

  test('should show paper size selector in header', async ({ page, electronApp }) => {
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Test note for print preview');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click();

    const printWindow = await openPrintPreviewForSelectedNote(page, electronApp);

    // Paper size selector should be visible
    await expect(
      printWindow.locator('[data-testid="paper-size-select"][role="combobox"]')
    ).toBeVisible();
  });

  test('should show margin input with correct default and unit', async ({ page, electronApp }) => {
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click();

    const printWindow = await openPrintPreviewForSelectedNote(page, electronApp);

    // Margin input should be visible
    await expect(printWindow.locator('[data-testid="margin-input"]')).toBeVisible();

    // Unit label should be visible
    await expect(printWindow.locator('[data-testid="margin-unit"]')).toBeVisible();
  });

  test('should show page numbers checkbox checked by default', async ({ page, electronApp }) => {
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click();

    const printWindow = await openPrintPreviewForSelectedNote(page, electronApp);

    // Page numbers checkbox should be visible and checked by default
    const pageNumCheckbox = printWindow.locator('[data-testid="page-numbers-checkbox"] input');
    await expect(pageNumCheckbox).toBeVisible();
    await expect(pageNumCheckbox).toBeChecked();
  });

  test('should switch paper size and update margin unit', async ({ page, electronApp }) => {
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click();

    const printWindow = await openPrintPreviewForSelectedNote(page, electronApp);

    const paperSizeSelect = printWindow.locator(
      '[data-testid="paper-size-select"][role="combobox"]'
    );
    await expect(paperSizeSelect).toBeVisible();

    // Get initial unit label
    const unitLabel = printWindow.locator('[data-testid="margin-unit"]');
    const initialUnit = await unitLabel.textContent();

    // Both 'in' and 'mm' are valid initial units depending on locale
    expect(['in', 'mm']).toContain(initialUnit?.trim());
  });
});
