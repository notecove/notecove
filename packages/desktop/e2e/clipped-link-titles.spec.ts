/**
 * E2E Tests for hover text on clipped link chips (GH #58)
 *
 * A folder chip wider than its 400px cap is ellipsised; hovering it shows the full path as a
 * native title. A chip that fits gets no title.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import {
  waitForAppReady,
  waitForFolderTreeUpdate,
  captureNoteIdForNewNoteWait,
} from './utils/e2e-wait-helpers';

test.describe.configure({ mode: 'serial' });

test.describe('Clipped link chip titles', () => {
  let app: ElectronApplication;
  let window: Page;
  let sdId: string;

  test.beforeEach(async ({ launchInstance, storageDir }) => {
    const instance = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'clipped-link-titles-test' },
    });
    app = instance.app;
    window = instance.window;
    await window.waitForLoadState('domcontentloaded');
    await waitForAppReady(window);
    sdId = await getFirstSdId(window);
  });

  async function linkToFolder(name: string): Promise<string> {
    const folderId = await window.evaluate(
      async ({ sdId, name }) => window.electronAPI.folder.create(sdId, null, name),
      { sdId, name }
    );
    await waitForFolderTreeUpdate(window, folderId);
    return folderId;
  }

  test('shows the full folder path on hover only when the chip is clipped', async () => {
    const longName = 'Quarterly planning and roadmap review for the whole platform team '.repeat(2);
    const longId = await linkToFolder(longName);
    const shortId = await linkToFolder('Short');

    const waitForNew = await captureNoteIdForNewNoteWait(window);
    await window.click('button[title="Create note"]');
    await waitForNew();

    await window.locator('.ProseMirror h1').click();
    await window.keyboard.press('Enter');
    await window.keyboard.type(`[[F:${longId}|x]] and [[F:${shortId}|y]]`);

    const longChip = window.locator(`.ProseMirror .folder-link[data-folder-id="${longId}"]`);
    const shortChip = window.locator(`.ProseMirror .folder-link[data-folder-id="${shortId}"]`);
    await expect(longChip).toContainText('Quarterly');
    await expect(shortChip).toContainText('Short');

    await longChip.hover();
    await expect(longChip).toHaveAttribute('title', new RegExp(`${longName.trim()}$`));

    await shortChip.hover();
    await expect(shortChip).not.toHaveAttribute('title', /.+/);
  });
});
