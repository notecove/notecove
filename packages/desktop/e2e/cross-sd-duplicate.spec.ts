/**
 * E2E Tests for Cross-SD Duplicate
 *
 * Tests the "Duplicate to..." feature that duplicates a note (with images)
 * from one Storage Directory to another using the FolderPickerDialog.
 *
 * @see plans/cross-sd-duplicate/PLAN.md
 */

import { test, expect, electron, type ElectronApplication, type Page } from './fixtures';
import { MAIN_PATH, clearMacOSSavedState } from './fixtures';
import { join, basename } from 'path';
import { mkdtemp, rm, writeFile, mkdir, readFile } from 'fs/promises';
import { tmpdir } from 'os';
import { getFirstSdId, getAllSdIds } from './utils/sd-helpers';
import {
  DEBOUNCE_SAVE_PERIOD,
  KEYBOARD_SETTLE,
  captureNoteIdForNewNoteWait,
} from './utils/e2e-wait-helpers';

let electronApp: ElectronApplication;
let page: Page;
let testStorageDir: string;
let testStorageDir2: string;
let testUserDataDir: string;
let testImageDir: string;

/**
 * Create a test PNG image using Electron's nativeImage.
 */
async function createTestImageFile(filename: string): Promise<string> {
  const imagePath = join(testImageDir, filename);

  const pngBuffer = await electronApp.evaluate(async ({ nativeImage }) => {
    const width = 10;
    const height = 10;
    const bytesPerPixel = 4;
    const buffer = Buffer.alloc(width * height * bytesPerPixel);

    for (let i = 0; i < width * height; i++) {
      buffer[i * bytesPerPixel] = 255; // R
      buffer[i * bytesPerPixel + 1] = 0; // G
      buffer[i * bytesPerPixel + 2] = 0; // B
      buffer[i * bytesPerPixel + 3] = 255; // A
    }

    const image = nativeImage.createFromBitmap(buffer, { width, height });
    return image.toPNG().toString('base64');
  });

  const pngData = Buffer.from(pngBuffer, 'base64');
  await writeFile(imagePath, pngData);
  return imagePath;
}

/**
 * Drop an image into the ProseMirror editor.
 */
async function dropImageToEditor(imagePath: string, imageData: Buffer): Promise<void> {
  const filename = basename(imagePath);
  const base64Data = imageData.toString('base64');

  await page.evaluate(
    ({ base64, name }) => {
      const binaryString = atob(base64);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      const blob = new Blob([bytes], { type: 'image/png' });
      const file = new File([blob], name, { type: 'image/png' });
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(file);

      const editor = document.querySelector('.ProseMirror');
      if (!editor) return;

      editor.dispatchEvent(
        new DragEvent('dragenter', { dataTransfer, bubbles: true, cancelable: true })
      );
      editor.dispatchEvent(
        new DragEvent('dragover', { dataTransfer, bubbles: true, cancelable: true })
      );
      setTimeout(() => {
        editor.dispatchEvent(
          new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true })
        );
      }, 50);
    },
    { base64: base64Data, name: filename }
  );

  await page.waitForTimeout(KEYBOARD_SETTLE); // Brief settle for drag event dispatch (no observable signal)
}

/** Wait for the settings dialog to open */
async function waitForSettingsDialog(): Promise<void> {
  await expect(page.getByLabel('Settings', { exact: true })).toBeVisible({ timeout: 10000 });
}

/** Wait for the settings dialog to close */
async function waitForSettingsClosed(): Promise<void> {
  await expect(page.getByLabel('Settings', { exact: true })).not.toBeVisible({ timeout: 10000 });
}

/** Wait for the Add Storage Space dialog to open (nested inside Settings) */
async function waitForAddSpaceDialog(): Promise<void> {
  await expect(page.getByRole('dialog', { name: 'Add Storage Space' })).toBeVisible({
    timeout: 10000,
  });
}

/**
 * Add a second Storage Directory via Settings UI.
 */
async function addSecondSD(sdName: string, sdPath: string): Promise<void> {
  const settingsButton = page.locator('[title="Settings"]');
  await settingsButton.click();
  await waitForSettingsDialog();

  const addDirButton = page.locator('button:has-text("Add Space")');
  await addDirButton.click();
  await waitForAddSpaceDialog();

  const dialog = page.locator('div[role="dialog"]');
  const nameInput = dialog.locator('input[type="text"]').first();
  await nameInput.fill(sdName);
  const pathInput = dialog.locator('input[type="text"]').last();
  await pathInput.fill(sdPath);

  const addButton = page.locator('button:has-text("Add")').last();
  await addButton.click();
  // Wait for the SD to be registered
  await expect(page.getByText(sdName)).toBeVisible({ timeout: 5000 });

  // Close settings - retry Escape in case nested dialog focus requires multiple presses
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Settings', { exact: true })).not.toBeVisible({ timeout: 2000 });
  }).toPass({ intervals: [500, 1000, 2000], timeout: 15000 });
}

/**
 * Right-click a note in the notes list to open context menu.
 */
async function rightClickFirstNote(): Promise<void> {
  const noteItem = page.locator('[data-testid="notes-list"] li').first();
  await noteItem.click({ button: 'right' });
  await expect(page.locator('[role="menu"]')).toBeVisible({ timeout: 3000 });
}

test.describe('Cross-SD Duplicate', () => {
  test.beforeEach(async () => {
    clearMacOSSavedState();

    const testId = Date.now().toString();
    testUserDataDir = await mkdtemp(join(tmpdir(), `notecove-e2e-crossdup-${testId}-`));
    testImageDir = join(testUserDataDir, 'test-images');
    await mkdir(testImageDir, { recursive: true });
    testStorageDir2 = await mkdtemp(join(tmpdir(), `notecove-e2e-sd2-${testId}-`));

    console.log('[CrossSDDup] userData:', testUserDataDir);
    console.log('[CrossSDDup] SD2 path:', testStorageDir2);

    electronApp = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
      },
      timeout: 60000,
    });

    page = await electronApp.firstWindow();
    await page.waitForSelector('.ProseMirror[contenteditable="true"]', { timeout: 10000 });

    // Capture the auto-created SD path
    testStorageDir = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds[0]?.path ?? '';
    });
    console.log('[CrossSDDup] Default SD path:', testStorageDir);
  });

  test.afterEach(async () => {
    if (electronApp) {
      try {
        await Promise.race([
          electronApp.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
        ]);
      } catch {
        // Ignore close errors
      }
    }

    try {
      if (testUserDataDir) await rm(testUserDataDir, { recursive: true, force: true });
      if (testStorageDir) await rm(testStorageDir, { recursive: true, force: true });
      if (testStorageDir2) await rm(testStorageDir2, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  test('should duplicate a note with image to a different SD', async () => {
    // Step 1: Create a note with an image in the default SD
    console.log('[CrossSDDup] Creating note with image...');
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type('Note with image');
    await page.keyboard.press('Enter');

    // Drop an image
    const imagePath = await createTestImageFile('test-crossdup.png');
    const imageData = await readFile(imagePath);
    await dropImageToEditor(imagePath, imageData);

    // Verify image was inserted
    const imageNode = page.locator('.ProseMirror .notecove-image');
    await expect(imageNode).toBeVisible({ timeout: 5000 });
    console.log('[CrossSDDup] Image inserted in note');

    // Step 2: Add a second SD
    const sdName = `Second SD`;
    await addSecondSD(sdName, testStorageDir2);
    console.log('[CrossSDDup] Added second SD');

    // Step 3: Right-click the note and select "Duplicate to..."
    await rightClickFirstNote();

    const duplicateToMenuItem = page.locator('li[role="menuitem"]:has-text("Duplicate to...")');
    await expect(duplicateToMenuItem).toBeVisible({ timeout: 3000 });
    await duplicateToMenuItem.click();

    // Step 4: In the FolderPickerDialog, select the second SD's "All Notes"
    const dialog = page.locator('div[role="dialog"]:has-text("Duplicate Note to Folder")');
    await expect(dialog).toBeVisible({ timeout: 3000 });

    // Click "All Notes" under the second SD
    // The dialog shows SD headers with "All Notes (No Folder)" items
    const sdHeader = dialog.locator(`text="${sdName}"`);
    await expect(sdHeader).toBeVisible({ timeout: 3000 });

    // Find the "All Notes" item under the second SD
    const allNotesItems = dialog.locator('text="All Notes (No Folder)"');
    // The second "All Notes" is for the second SD
    const secondAllNotes = allNotesItems.last();
    await secondAllNotes.click();

    // Click "Duplicate"
    const duplicateButton = dialog.locator('button:has-text("Duplicate")');
    await duplicateButton.click();
    // Wait for duplicate to complete by checking for toast or dialog close
    await expect(dialog).not.toBeVisible({ timeout: 10000 });
    console.log('[CrossSDDup] Duplicate initiated');

    // Step 5: Navigate to the second SD and verify the duplicate
    const sdIds = await getAllSdIds(page);
    expect(sdIds.length).toBe(2);

    // Click on the second SD header to expand it
    const sd2Header = page.getByRole('button', { name: new RegExp(sdName) });
    await sd2Header.click();

    // Click on "All Notes/Tasks" under the second SD to select that view
    // The second "All Notes/Tasks" item belongs to SD2
    const allNotesButton = page.locator('[aria-label="All Notes/Tasks"]').nth(1);
    await allNotesButton.click();

    // Verify the duplicated note appears
    const notesList = page.locator('[data-testid="notes-list"] li');
    await expect(notesList).toHaveCount(1, { timeout: 5000 });

    // Verify "Copy of" prefix in the note title
    const noteTitle = notesList.first();
    await expect(noteTitle).toContainText('Copy of', { timeout: 5000 });
    console.log('[CrossSDDup] Duplicate note found in second SD');

    // Click the duplicate note to open it
    await noteTitle.click();

    // Verify the image is present in the duplicate
    const dupImageNode = page.locator('.ProseMirror .notecove-image');
    await expect(dupImageNode).toBeVisible({ timeout: 5000 });
    console.log('[CrossSDDup] Image visible in duplicate note');
  }, 120000);

  test('should preserve original note when duplicating to another SD', async () => {
    // Create a note with some content
    console.log('[CrossSDDup] Creating original note...');
    await page.click('button[title="Create note"]');

    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await page.keyboard.type('Original note content');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for debounce auto-save (no observable signal)

    // Get the initial SD ID
    const firstSdId = await getFirstSdId(page);

    // Add second SD
    const sdName = `Target SD`;
    await addSecondSD(sdName, testStorageDir2);

    // Remember how many notes we have in the first SD
    const notesListBefore = page.locator('[data-testid="notes-list"] li');
    const countBefore = await notesListBefore.count();

    // Right-click and duplicate to second SD
    await rightClickFirstNote();
    const duplicateToMenuItem = page.locator('li[role="menuitem"]:has-text("Duplicate to...")');
    await duplicateToMenuItem.click();

    const dialog = page.locator('div[role="dialog"]:has-text("Duplicate Note to Folder")');
    await expect(dialog).toBeVisible({ timeout: 3000 });

    // Select second SD's All Notes
    const allNotesItems = dialog.locator('text="All Notes (No Folder)"');
    await allNotesItems.last().click();

    const duplicateButton = dialog.locator('button:has-text("Duplicate")');
    await duplicateButton.click();
    // Wait for duplicate to complete by checking for toast or dialog close
    await expect(dialog).not.toBeVisible({ timeout: 10000 });

    // Verify original note is still in first SD (count unchanged)
    const notesListAfter = page.locator('[data-testid="notes-list"] li');
    const countAfter = await notesListAfter.count();
    expect(countAfter).toBe(countBefore);

    // Verify the original note still has its content
    await notesListAfter.first().click();
    await expect(editor).toContainText('Original note content');
    console.log('[CrossSDDup] Original note preserved');

    // Navigate to second SD and verify duplicate exists
    // Click on SD header to expand it
    const sdHeader = page.getByRole('button', { name: new RegExp(sdName) });
    await sdHeader.click();

    // Click on "All Notes/Tasks" under the second SD
    const allNotesButton = page.locator('[aria-label="All Notes/Tasks"]').nth(1);
    await allNotesButton.click();

    const dupNotesList = page.locator('[data-testid="notes-list"] li');
    await expect(dupNotesList).toHaveCount(1, { timeout: 5000 });
    await expect(dupNotesList.first()).toContainText('Copy of', { timeout: 5000 });
    console.log('[CrossSDDup] Duplicate exists in second SD');
  }, 120000);

  test('should add "Copy of" prefix to duplicate title', async () => {
    // Create a note
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await page.click('button[title="Create note"]');
    await waitForNew();

    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('My Important Note');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for debounce auto-save (no observable signal)

    // Add second SD
    const sdName = `Prefix Test SD`;
    await addSecondSD(sdName, testStorageDir2);

    // Duplicate to second SD
    await rightClickFirstNote();
    const duplicateToMenuItem = page.locator('li[role="menuitem"]:has-text("Duplicate to...")');
    await duplicateToMenuItem.click();

    const dialog = page.locator('div[role="dialog"]:has-text("Duplicate Note to Folder")');
    await expect(dialog).toBeVisible({ timeout: 3000 });
    const allNotesItems = dialog.locator('text="All Notes (No Folder)"');
    await allNotesItems.last().click();

    const duplicateButton = dialog.locator('button:has-text("Duplicate")');
    await duplicateButton.click();
    // Wait for duplicate to complete by checking for toast or dialog close
    await expect(dialog).not.toBeVisible({ timeout: 10000 });

    // Navigate to second SD
    // Click on SD header to expand it
    const sdHeader = page.getByRole('button', { name: new RegExp(sdName) });
    await sdHeader.click();

    // Click on "All Notes/Tasks" under the second SD
    const allNotesButton = page.locator('[aria-label="All Notes/Tasks"]').nth(1);
    await allNotesButton.click();

    // Click the duplicate note and check the editor content
    const notesList = page.locator('[data-testid="notes-list"] li');
    await expect(notesList).toHaveCount(1, { timeout: 5000 });
    await notesList.first().click();

    await expect(editor).toContainText('Copy of My Important Note');
    console.log('[CrossSDDup] Title prefix verified');
  }, 120000);
});
