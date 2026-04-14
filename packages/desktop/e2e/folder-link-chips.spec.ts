/**
 * E2E Tests for Folder Link Chips
 *
 * Tests that clicking a [[F:id|path]] folder link chip in the editor
 * fires the folder:selected event, which should expand the folder tree
 * to make the target folder visible.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import {
  waitForAppReady,
  waitForFolderTreeUpdate,
  captureNoteIdForNewNoteWait,
} from './utils/e2e-wait-helpers';

test.describe.configure({ mode: 'serial' });

/**
 * Create an Outer folder with an Inner child folder.
 * Because @minoru/react-dnd-treeview doesn't render collapsed children in the DOM,
 * we explicitly click the expand chevron on Outer after creating both folders.
 */
async function createNestedFolders(
  window: Page,
  sdId: string
): Promise<{ outerId: string; innerId: string }> {
  // Create both folders via IPC
  const { outerId, innerId } = await window.evaluate(
    async ({ sdId }) => {
      const oId = await window.electronAPI.folder.create(sdId, null, 'Outer');
      const iId = await window.electronAPI.folder.create(sdId, oId, 'Inner');
      return { outerId: oId, innerId: iId };
    },
    { sdId }
  );

  // Wait for Outer to appear in the tree (folder:updated event + refresh cycle)
  await waitForFolderTreeUpdate(window, outerId);

  // Outer may appear without a chevron until the tree data refresh includes Inner.
  // Expand Outer by clicking its chevron — polling until it appears (tree data lag).
  const outerNode = window.getByTestId(`folder-tree-node-${outerId}`);
  await expect(async () => {
    const chevronRight = outerNode.locator('[data-testid="ChevronRightIcon"]').first();
    const chevronDown = outerNode.locator('[data-testid="ExpandMoreIcon"]').first();

    if (await chevronRight.isVisible()) {
      // Collapsed: click to expand
      await chevronRight.click();
    } else if (await chevronDown.isVisible()) {
      // Already expanded: nothing to do
    } else {
      // No chevron yet — tree hasn't refreshed to include Inner yet, retry
      throw new Error('Outer folder has no chevron yet');
    }
  }).toPass({ timeout: 10000 });

  // Inner should now be visible
  await expect(window.getByTestId(`folder-tree-node-${innerId}`)).toBeVisible({ timeout: 5000 });

  return { outerId, innerId };
}

test.describe('Folder Link Chips', () => {
  let app: ElectronApplication;
  let window: Page;
  let sdId: string;

  test.beforeEach(async ({ launchInstance, storageDir }) => {
    const instance = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'folder-link-chips-test' },
    });
    app = instance.app;
    window = instance.window;

    await window.waitForLoadState('domcontentloaded');
    await waitForAppReady(window);

    sdId = await getFirstSdId(window);
  });

  test('clicking a folder link chip in a minimal window navigates the main window to that folder', async () => {
    // Step 1: Create Outer → Inner folder structure
    const { outerId, innerId } = await createNestedFolders(window, sdId);
    const innerNode = window.getByTestId(`folder-tree-node-${innerId}`);
    const outerNode = window.getByTestId(`folder-tree-node-${outerId}`);

    // Step 2: Create a note with a [[F:id|path]] link to Inner
    const waitForNew = await captureNoteIdForNewNoteWait(window);
    await window.click('button[title="Create note"]');
    await waitForNew();

    await window.locator('.ProseMirror h1').click();
    await window.keyboard.press('Enter');
    await window.keyboard.type(`See: [[F:${innerId}|Outer / Inner]]`);

    // Wait for the chip to render in main window (async data fetch)
    const mainChip = window.locator(`.ProseMirror .folder-link[data-folder-id="${innerId}"]`);
    await expect(mainChip).toBeVisible({ timeout: 10000 });

    // Get the note ID so we can open it in a minimal window
    const noteId = await window
      .locator('[data-testid="note-list-item"].Mui-selected')
      .getAttribute('data-note-id', { timeout: 5000 });
    expect(noteId).toBeTruthy();

    // Step 3: Open the note in a minimal window via API
    const minimalWindowPromise = app.waitForEvent('window', { timeout: 15000 });
    await window.evaluate(
      (id) => window.electronAPI.window.openNoteInNewWindow(id),
      noteId as string
    );
    const minimalWindow = await minimalWindowPromise;
    await minimalWindow.waitForLoadState('domcontentloaded');

    // Wait for the chip to appear in the minimal window
    const minimalChip = minimalWindow.locator(
      `.ProseMirror .folder-link[data-folder-id="${innerId}"]`
    );
    await expect(minimalChip).toBeVisible({ timeout: 15000 });

    // Step 4: Collapse Outer in main window so Inner is hidden
    const expandedChevron = outerNode.locator('[data-testid="ExpandMoreIcon"]').first();
    await expandedChevron.click();
    await expect(innerNode).not.toBeVisible({ timeout: 3000 });

    // Step 5: Click the folder link chip in the MINIMAL window
    await minimalChip.click();

    // Step 6: The MAIN window should show Inner (main window's folder tree expanded)
    await expect(innerNode).toBeVisible({ timeout: 5000 });
  });

  test('clicking a folder link chip expands the folder tree to reveal a nested folder', async () => {
    // Step 1: Create Outer → Inner folder structure and expand the tree to show both
    const { outerId, innerId } = await createNestedFolders(window, sdId);
    const innerNode = window.getByTestId(`folder-tree-node-${innerId}`);
    const outerNode = window.getByTestId(`folder-tree-node-${outerId}`);

    // Step 2: Create a note with a [[F:id|path]] link to the inner folder
    const waitForNew = await captureNoteIdForNewNoteWait(window);
    await window.click('button[title="Create note"]');
    await waitForNew();

    await window.locator('.ProseMirror h1').click();
    await window.keyboard.press('Enter');
    await window.keyboard.type(`See: [[F:${innerId}|Outer / Inner]]`);

    // Wait for the folder link chip to render (async data fetch)
    const chip = window.locator(`.ProseMirror .folder-link[data-folder-id="${innerId}"]`);
    await expect(chip).toBeVisible({ timeout: 10000 });

    // Step 3: Collapse Outer so that Inner disappears
    const expandedChevron = outerNode.locator('[data-testid="ExpandMoreIcon"]').first();
    await expandedChevron.click();
    await expect(innerNode).not.toBeVisible({ timeout: 3000 });

    // Step 4: Click the folder link chip — this should emit folder:selected and expand Outer
    await chip.click();

    // Step 5: Inner should now be visible (tree expanded to reveal it)
    await expect(innerNode).toBeVisible({ timeout: 5000 });
  });

  test('clicking a folder link chip expands the SD node when it is collapsed', async () => {
    // Step 1: Create Outer → Inner folder structure
    const { innerId } = await createNestedFolders(window, sdId);
    const innerNode = window.getByTestId(`folder-tree-node-${innerId}`);

    // Step 2: Create a note with a folder link to the inner folder
    const waitForNew = await captureNoteIdForNewNoteWait(window);
    await window.click('button[title="Create note"]');
    await waitForNew();

    await window.locator('.ProseMirror h1').click();
    await window.keyboard.press('Enter');
    await window.keyboard.type(`See: [[F:${innerId}|Outer / Inner]]`);

    const chip = window.locator(`.ProseMirror .folder-link[data-folder-id="${innerId}"]`);
    await expect(chip).toBeVisible({ timeout: 10000 });

    // Step 3: Collapse the SD node — this hides all folders under it
    const sdNode = window.getByTestId(`folder-tree-node-sd:${sdId}`);
    await expect(sdNode).toBeVisible();
    const sdChevron = sdNode.locator('[data-testid="ExpandMoreIcon"]').first();
    await sdChevron.click();
    await expect(innerNode).not.toBeVisible({ timeout: 3000 });

    // Step 4: Click the folder link chip
    await chip.click();

    // Step 5: SD and Inner should both be visible (SD expanded to reveal the folder)
    await expect(innerNode).toBeVisible({ timeout: 5000 });
  });
});
