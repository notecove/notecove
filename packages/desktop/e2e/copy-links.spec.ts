/**
 * E2E Tests for "Copy ... Link" actions
 *
 * Verifies that the copy-link actions (folder context menu, note list context menu,
 * note editor breadcrumb) put the expected [[...]] syntax on the system clipboard,
 * and that pasting a copied folder link renders as a folder-link chip.
 *
 * Note: Tests run serially because they share the system clipboard.
 */

import { test, expect } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import {
  waitForContextMenu,
  waitForFolderTreeUpdate,
  captureNoteIdForNewNoteWait,
  CLIPBOARD_SETTLE,
  DEBOUNCE_SAVE_PERIOD,
} from './utils/e2e-wait-helpers';

test.describe.configure({ mode: 'serial' });

test.describe('Copy links', () => {
  test('Copy Folder Link puts [[F:id|path]] on the clipboard and pastes as a chip', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getFirstSdId(page);
    const folderId = await page.evaluate(
      (sd) => window.electronAPI.folder.create(sd, null, 'LinkTarget'),
      sdId
    );
    await waitForFolderTreeUpdate(page, folderId);

    await page.getByTestId(`folder-tree-node-${folderId}`).click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menu"]').getByText('Copy Folder Link').click();
    await page.waitForTimeout(CLIPBOARD_SETTLE); // No observable signal for clipboard write completion

    const copied = await electronApp.evaluate(({ clipboard }) => clipboard.readText());
    expect(copied).toMatch(new RegExp(`^\\[\\[F:${folderId}\\|.+ / LinkTarget\\]\\]$`));

    // Paste the copied link into a new note and verify it renders as a folder chip
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.press('Enter');
    await page.keyboard.type(copied);

    await expect(
      page.locator(`.ProseMirror .folder-link[data-folder-id="${folderId}"]`)
    ).toBeVisible({ timeout: 10000 });
  });

  test('Copy Note Link in the note list context menu copies [[noteId|title]]', async ({
    page,
    electronApp,
  }) => {
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Link Source Note');

    const noteItem = page.locator('[data-testid="note-list-item"].Mui-selected');
    const noteId = await noteItem.getAttribute('data-note-id', { timeout: 5000 });
    expect(noteId).toBeTruthy();

    await noteItem.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menu"]').getByText('Copy Note Link').click();
    await page.waitForTimeout(CLIPBOARD_SETTLE); // No observable signal for clipboard write completion

    const copied = await electronApp.evaluate(({ clipboard }) => clipboard.readText());
    expect(copied).toBe(`[[${noteId as string}|Link Source Note]]`);
  });

  test('breadcrumb Copy note ID / Copy note link buttons copy the ID and link', async ({
    page,
    electronApp,
  }) => {
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Breadcrumb Note');

    const noteId = await page
      .locator('[data-testid="note-list-item"].Mui-selected')
      .getAttribute('data-note-id', { timeout: 5000 });
    expect(noteId).toBeTruthy();

    const breadcrumb = page.getByTestId('note-breadcrumb');

    await breadcrumb.getByLabel('Copy note ID').click();
    await page.waitForTimeout(CLIPBOARD_SETTLE); // No observable signal for clipboard write completion
    expect(await electronApp.evaluate(({ clipboard }) => clipboard.readText())).toBe(noteId);

    // The breadcrumb's title comes from an async note.onTitleUpdated round trip
    // (editor debounce-save -> main process persist -> broadcast), which lags behind
    // the just-typed title, so retry the copy until the save/broadcast has caught up.
    await expect(async () => {
      await breadcrumb.getByLabel('Copy note link').click();
      await page.waitForTimeout(CLIPBOARD_SETTLE); // No observable signal for clipboard write completion
      const copied = await electronApp.evaluate(({ clipboard }) => clipboard.readText());
      expect(copied).toBe(`[[${noteId as string}|Breadcrumb Note]]`);
    }).toPass({ timeout: DEBOUNCE_SAVE_PERIOD + 5000 });
  });
});
