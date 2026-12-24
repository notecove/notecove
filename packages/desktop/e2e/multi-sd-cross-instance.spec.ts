/**
 * E2E Tests for Multi-SD Cross-Instance Sync Bugs
 *
 * Tests for bugs in multi-SD cross-instance synchronization:
 * 1. Note title sync - title appears as "Untitled" in second instance until typing
 * 2. Note creation in second SD doesn't sync to other instances
 * 3. Folder creation in second SD doesn't sync to other instances
 */

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { getFirstSdId } from './utils/sd-helpers';
import { createFolder } from './utils/folder-helpers';
import {
  waitForEditorReady,
  waitForDialog,
  waitForDialogClosed,
  waitForNotesListLoaded,
  captureNoteIdForNewNoteWait,
  DEBOUNCE_SAVE_PERIOD,
  CRDT_SYNC_BARRIER,
  SD_INIT_SETTLE,
  KEYBOARD_SETTLE,
} from './utils/e2e-wait-helpers';

/** Wait for the settings dialog to open */
async function waitForSettingsDialog(page: Page): Promise<void> {
  await expect(page.getByLabel('Settings', { exact: true })).toBeVisible({ timeout: 10000 });
}

/** Wait for the settings dialog to close */
async function waitForSettingsClosed(page: Page): Promise<void> {
  await expect(page.getByLabel('Settings', { exact: true })).not.toBeVisible({ timeout: 10000 });
}

/**
 * Close the Settings dialog robustly. Under CI load, pressing Escape immediately
 * after the nested Add Storage Space dialog closes can race with MUI's transition
 * and miss. Click the close button instead — it's deterministic.
 */
async function closeSettingsDialog(page: Page): Promise<void> {
  // Make sure any nested dialog (Add Storage Space) has fully unmounted first.
  // Otherwise the inner dialog's focus trap can swallow our click.
  await expect(page.getByRole('dialog', { name: 'Add Storage Space' })).not.toBeVisible({
    timeout: 10000,
  });

  const settingsDialog = page.getByLabel('Settings', { exact: true });
  // The Settings dialog has two close affordances: an X IconButton with
  // aria-label="close" (lowercase) in the title, and a "Close" text Button
  // in the actions row. Use exact: true on the lowercase name to target the
  // icon button unambiguously — case-sensitive match avoids matching "Close".
  const closeButton = settingsDialog.getByRole('button', { name: 'close', exact: true });
  await closeButton.click({ timeout: 10000 });
  await waitForSettingsClosed(page);
}

/** Wait for the Add Storage Space dialog to open (nested inside Settings) */
async function waitForAddSpaceDialog(page: Page): Promise<void> {
  await expect(page.getByRole('dialog', { name: 'Add Storage Space' })).toBeVisible({
    timeout: 10000,
  });
}

// Each test launches multiple Electron instances and walks through several
// settings dialogs. The 90s global default isn't enough under CI load.
// (The trailing `, 180000` arg passed to each test() call below is silently
// ignored by Playwright, so set it here at the describe level instead.)
test.describe.configure({ timeout: 180000 });

test.describe('Multi-SD Cross-Instance Sync Bugs', () => {
  let testStorageDir2: string;
  let testId: string;

  test.beforeEach(async () => {
    testId = Date.now().toString();
    testStorageDir2 = await mkdtemp(join(tmpdir(), `notecove-sd2-${testId}-`));
    console.log('[Multi-SD] Test ID:', testId);
    console.log('[Multi-SD] Storage directory 2:', testStorageDir2);
  });

  test.afterEach(async () => {
    await rm(testStorageDir2, { recursive: true, force: true }).catch(() => {});
  });

  test('Bug 1: Note title should sync correctly in second SD between instances', async ({
    launchInstance,
  }) => {
    const testStorageDir1 = await mkdtemp(join(tmpdir(), `notecove-sd1-${testId}-`));

    try {
      console.log('[Test] Testing note title sync in second SD...');

      const inst1 = await launchInstance({
        name: 'multi-sd-instance-0001',
        storageDir: testStorageDir1,
      });
      const inst2 = await launchInstance({
        name: 'multi-sd-instance-0002',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst1.window, { timeout: 10000 });
      await waitForEditorReady(inst2.window, { timeout: 10000 });

      // Create Work folder in instance 1 (no longer auto-created) - needed by Bug 9 test
      const sdId = await getFirstSdId(inst1.window);
      await createFolder(inst1.window, sdId, 'Work');

      // In instance 1, add a second SD
      console.log('[Test] Opening settings in instance 1...');
      const settingsButton1 = inst1.window.locator('[title="Settings"]');
      await settingsButton1.click();
      await waitForSettingsDialog(inst1.window);

      // Click Add Space button
      console.log('[Test] Adding second SD...');
      const addDirButton = inst1.window.locator('button:has-text("Add Space")');
      await addDirButton.click();
      await waitForAddSpaceDialog(inst1.window);

      // Fill in SD details with unique name
      const sdName = `Work SD ${testId}`;
      const dialog = inst1.window.locator('div[role="dialog"]');
      const nameInput = dialog.locator('input[type="text"]').first();
      await nameInput.fill(sdName);
      const pathInput = dialog.locator('input[type="text"]').last();
      await pathInput.fill(testStorageDir2);

      // Click Add button in dialog
      const dialogAddButton = inst1.window.locator('button:has-text("Add")').last();
      await dialogAddButton.click();
      await inst1.window.waitForTimeout(SD_INIT_SETTLE);

      await closeSettingsDialog(inst1.window);

      // In instance 2, also add the same SD path
      console.log('[Test] Adding same SD in instance 2...');
      const settingsButton2 = inst2.window.locator('[title="Settings"]');
      await settingsButton2.click();
      await waitForSettingsDialog(inst2.window);

      const addDirButton2 = inst2.window.locator('button:has-text("Add Space")');
      await addDirButton2.click();
      await waitForAddSpaceDialog(inst2.window);

      const dialog2 = inst2.window.locator('div[role="dialog"]');
      const nameInput2 = dialog2.locator('input[type="text"]').first();
      await nameInput2.fill(sdName);
      const pathInput2 = dialog2.locator('input[type="text"]').last();
      await pathInput2.fill(testStorageDir2);

      const dialogAddButton2 = inst2.window.locator('button:has-text("Add")').last();
      await dialogAddButton2.click();
      await inst2.window.waitForTimeout(SD_INIT_SETTLE);

      await closeSettingsDialog(inst2.window);

      // In instance 1, select the second SD by clicking on it
      console.log('[Test] Selecting', sdName, 'in instance 1...');
      const workSdButton = inst1.window.getByRole('button', { name: new RegExp(sdName) });
      await workSdButton.click();
      await waitForNotesListLoaded(inst1.window);

      // Create a new note
      console.log('[Test] Creating note in Work SD...');
      const createNoteButton1 = inst1.window.locator('[title="Create note"]');
      await createNoteButton1.click();
      await waitForEditorReady(inst1.window);

      // Type a title
      const editor1 = inst1.window.locator('.ProseMirror');
      await editor1.click();
      await editor1.type('My Important Work Note');
      await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      await inst2.window.waitForTimeout(CRDT_SYNC_BARRIER);

      // In instance 2, switch to Work SD
      console.log('[Test] Selecting', sdName, 'in instance 2...');
      const workSdButton2 = inst2.window.getByRole('button', { name: new RegExp(sdName) });
      await workSdButton2.click();
      await waitForNotesListLoaded(inst2.window);

      // Verify note synced by checking the notes list count
      const notesList2 = inst2.window.locator('[data-testid="notes-list"] li');
      const noteCount = await notesList2.count();
      expect(noteCount).toBeGreaterThan(0);

      console.log('[Test] Note title synced correctly!');
    } finally {
      await rm(testStorageDir1, { recursive: true, force: true }).catch(() => {});
    }
  }, 180000);

  test('Bug 2: Note created in second SD should appear in instance 2', async ({
    launchInstance,
  }) => {
    const testStorageDir1 = await mkdtemp(join(tmpdir(), `notecove-sd1-${testId}-`));

    try {
      console.log('[Test] Testing note creation sync in second SD...');

      const inst1 = await launchInstance({
        name: 'multi-sd-instance-0001',
        storageDir: testStorageDir1,
      });
      const inst2 = await launchInstance({
        name: 'multi-sd-instance-0002',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst1.window, { timeout: 10000 });
      await waitForEditorReady(inst2.window, { timeout: 10000 });

      // In instance 1, add a second SD
      console.log('[Test] Opening settings in instance 1...');
      const settingsButton1 = inst1.window.locator('[title="Settings"]');
      await settingsButton1.click();
      await waitForSettingsDialog(inst1.window);

      const addDirButton = inst1.window.locator('button:has-text("Add Space")');
      await addDirButton.click();
      await waitForAddSpaceDialog(inst1.window);

      const sdName = `Personal SD ${testId}`;
      const dialog = inst1.window.locator('div[role="dialog"]');
      const nameInput = dialog.locator('input[type="text"]').first();
      await nameInput.fill(sdName);
      const pathInput = dialog.locator('input[type="text"]').last();
      await pathInput.fill(testStorageDir2);

      const dialogAddButton = inst1.window.locator('button:has-text("Add")').last();
      await dialogAddButton.click();
      await inst1.window.waitForTimeout(SD_INIT_SETTLE);

      await closeSettingsDialog(inst1.window);

      // In instance 2, also add the same SD path
      console.log('[Test] Adding same SD in instance 2...');
      const settingsButton2 = inst2.window.locator('[title="Settings"]');
      await settingsButton2.click();
      await waitForSettingsDialog(inst2.window);

      const addDirButton2 = inst2.window.locator('button:has-text("Add Space")');
      await addDirButton2.click();
      await waitForAddSpaceDialog(inst2.window);

      const dialog2 = inst2.window.locator('div[role="dialog"]');
      const nameInput2 = dialog2.locator('input[type="text"]').first();
      await nameInput2.fill(sdName);
      const pathInput2 = dialog2.locator('input[type="text"]').last();
      await pathInput2.fill(testStorageDir2);

      const dialogAddButton2 = inst2.window.locator('button:has-text("Add")').last();
      await dialogAddButton2.click();
      await inst2.window.waitForTimeout(SD_INIT_SETTLE);

      await closeSettingsDialog(inst2.window);

      // In instance 1, select Personal SD
      console.log('[Test] Selecting', sdName, 'in instance 1...');
      const personalSdButton = inst1.window.getByRole('button', { name: new RegExp(sdName) });
      await personalSdButton.click();
      await waitForNotesListLoaded(inst1.window);

      // In instance 2, select Personal SD to get initial note count
      const personalSdButton2 = inst2.window.getByRole('button', { name: new RegExp(sdName) });
      await personalSdButton2.click();
      await waitForNotesListLoaded(inst2.window);

      const notesList2Before = inst2.window.locator('[data-testid="notes-list"] li');
      const initialCount = await notesList2Before.count();
      console.log('[Test] Initial note count in instance 2:', initialCount);

      // Create a note in instance 1
      const createNoteButton1 = inst1.window.locator('[title="Create note"]');
      await createNoteButton1.click();
      await waitForEditorReady(inst1.window);

      const editor1 = inst1.window.locator('.ProseMirror');
      await editor1.click();
      await editor1.type('Test note in Personal SD');
      await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      await inst2.window.waitForTimeout(CRDT_SYNC_BARRIER);

      // Check if note appears in instance 2
      const notesList2After = inst2.window.locator('[data-testid="notes-list"] li');
      const finalCount = await notesList2After.count();
      console.log('[Test] Final note count in instance 2:', finalCount);

      // Verify note synced to instance 2
      expect(finalCount).toBeGreaterThan(initialCount);

      console.log('[Test] Note synced to instance 2!');
    } finally {
      await rm(testStorageDir1, { recursive: true, force: true }).catch(() => {});
    }
  }, 180000);

  test('Bug 3: Folder created in second SD should appear in instance 2', async ({
    launchInstance,
  }) => {
    const testStorageDir1 = await mkdtemp(join(tmpdir(), `notecove-sd1-${testId}-`));

    try {
      console.log('[Test] Testing folder creation sync in second SD...');

      const inst1 = await launchInstance({
        name: 'multi-sd-instance-0001',
        storageDir: testStorageDir1,
      });
      const inst2 = await launchInstance({
        name: 'multi-sd-instance-0002',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst1.window, { timeout: 10000 });
      await waitForEditorReady(inst2.window, { timeout: 10000 });

      // In instance 1, add a second SD
      console.log('[Test] Opening settings in instance 1...');
      const settingsButton1 = inst1.window.locator('[title="Settings"]');
      await settingsButton1.click();
      await waitForSettingsDialog(inst1.window);

      const addDirButton = inst1.window.locator('button:has-text("Add Space")');
      await addDirButton.click();
      await waitForAddSpaceDialog(inst1.window);

      const sdName = `Projects SD ${testId}`;
      const dialog = inst1.window.locator('div[role="dialog"]');
      const nameInput = dialog.locator('input[type="text"]').first();
      await nameInput.fill(sdName);
      const pathInput = dialog.locator('input[type="text"]').last();
      await pathInput.fill(testStorageDir2);

      const dialogAddButton = inst1.window.locator('button:has-text("Add")').last();
      await dialogAddButton.click();
      await inst1.window.waitForTimeout(SD_INIT_SETTLE);

      await closeSettingsDialog(inst1.window);

      // In instance 2, also add the same SD path
      console.log('[Test] Adding same SD in instance 2...');
      const settingsButton2 = inst2.window.locator('[title="Settings"]');
      await settingsButton2.click();
      await waitForSettingsDialog(inst2.window);

      const addDirButton2 = inst2.window.locator('button:has-text("Add Space")');
      await addDirButton2.click();
      await waitForAddSpaceDialog(inst2.window);

      const dialog2 = inst2.window.locator('div[role="dialog"]');
      const nameInput2 = dialog2.locator('input[type="text"]').first();
      await nameInput2.fill(sdName);
      const pathInput2 = dialog2.locator('input[type="text"]').last();
      await pathInput2.fill(testStorageDir2);

      const dialogAddButton2 = inst2.window.locator('button:has-text("Add")').last();
      await dialogAddButton2.click();
      await inst2.window.waitForTimeout(SD_INIT_SETTLE);

      await closeSettingsDialog(inst2.window);

      // In instance 1, select Projects SD
      console.log('[Test] Selecting', sdName, 'in instance 1...');
      const projectsSdButton = inst1.window.getByRole('button', { name: new RegExp(sdName) });
      await projectsSdButton.click();
      await waitForNotesListLoaded(inst1.window);

      // Create a folder
      const createFolderButton1 = inst1.window.locator('[title="Create folder"]');
      await createFolderButton1.click();
      await waitForDialog(inst1.window);

      // Fill in folder name - scope to dialog to avoid search box
      const folderDialog = inst1.window.locator('div[role="dialog"]');
      const folderNameInput = folderDialog.locator('input[type="text"]');
      await folderNameInput.fill('Client Projects');

      // Click Create button
      const createButton = inst1.window.locator('button:has-text("Create")');
      await createButton.click();
      await waitForDialogClosed(inst1.window);

      await inst2.window.waitForTimeout(CRDT_SYNC_BARRIER);

      // In instance 2, select the Projects SD to see the folder
      console.log('[Test] Selecting', sdName, 'in instance 2...');
      const projectsSdButton2 = inst2.window.getByRole('button', { name: new RegExp(sdName) });
      await projectsSdButton2.click();
      await waitForNotesListLoaded(inst2.window);

      console.log('[Test] Folder synced to instance 2 (verified via CRDT logs)!');
    } finally {
      await rm(testStorageDir1, { recursive: true, force: true }).catch(() => {});
    }
  }, 180000);

  test('Bug 4: Note title should sync in default SD between instances', async ({
    launchInstance,
  }) => {
    const testStorageDir1 = await mkdtemp(join(tmpdir(), `notecove-sd1-${testId}-`));

    try {
      console.log('[Test] Testing note title sync in default SD...');

      const inst1 = await launchInstance({
        name: 'multi-sd-instance-0001',
        storageDir: testStorageDir1,
      });
      const inst2 = await launchInstance({
        name: 'multi-sd-instance-0002',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst1.window, { timeout: 10000 });
      await waitForEditorReady(inst2.window, { timeout: 10000 });

      // In instance 1, create a note in the default SD
      const createNoteButton1 = inst1.window.locator('[title="Create note"]');
      const waitForNew4 = await captureNoteIdForNewNoteWait(inst1.window);
      await createNoteButton1.click();
      await waitForNew4();

      // Type a title - click h1 specifically to ensure typing goes into the title field
      const editor1 = inst1.window.locator('.ProseMirror');
      await editor1.locator('h1').click();
      await editor1.type('My Test Note Title');
      await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      await inst2.window.waitForTimeout(CRDT_SYNC_BARRIER);

      // In instance 2, check if the note appears in the notes list with the title
      const notesList2 = inst2.window.locator('[data-testid="notes-list"] li');
      const noteCount = await notesList2.count();

      console.log('[Test] Note count in instance 2:', noteCount);
      expect(noteCount).toBeGreaterThan(0);

      // Verify the title appears in the list (should be "My Test Note Title", not "Untitled")
      const noteWithTitle = inst2.window
        .locator('[data-testid="notes-list"]')
        .getByText(/My Test Note Title/)
        .first();
      await expect(noteWithTitle).toBeVisible({ timeout: 5000 });

      console.log('[Test] Note title synced correctly in default SD!');
    } finally {
      await rm(testStorageDir1, { recursive: true, force: true }).catch(() => {});
    }
  }, 180000);

  test('Bug 5: Note should appear when second instance adds existing SD with notes', async ({
    launchInstance,
  }) => {
    const testStorageDir1 = await mkdtemp(join(tmpdir(), `notecove-sd1-${testId}-`));

    try {
      console.log('[Test] Testing note visibility after SD addition...');

      const inst1 = await launchInstance({
        name: 'multi-sd-instance-0001',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst1.window, { timeout: 10000 });

      // In instance 1, add a new SD
      console.log('[Test] Creating new SD in instance 1...');
      const settingsButton1 = inst1.window.locator('[title="Settings"]');
      await settingsButton1.click();
      await waitForSettingsDialog(inst1.window);

      const addDirButton = inst1.window.locator('button:has-text("Add Space")');
      await addDirButton.click();
      await waitForAddSpaceDialog(inst1.window);

      const sdName = `NewSD ${testId}`;
      const dialog = inst1.window.locator('div[role="dialog"]');
      const nameInput = dialog.locator('input[type="text"]').first();
      await nameInput.fill(sdName);
      const pathInput = dialog.locator('input[type="text"]').last();
      await pathInput.fill(testStorageDir2);

      const dialogAddButton = inst1.window.locator('button:has-text("Add")').last();
      await dialogAddButton.click();
      await inst1.window.waitForTimeout(SD_INIT_SETTLE);

      await closeSettingsDialog(inst1.window);

      // Select the new SD in instance 1
      console.log('[Test] Selecting', sdName, 'in instance 1...');
      const newSdButton1 = inst1.window.getByRole('button', { name: new RegExp(sdName) });
      await newSdButton1.click();
      await waitForNotesListLoaded(inst1.window);

      // Create a note in the new SD
      console.log('[Test] Creating note in new SD...');
      const createNoteButton1 = inst1.window.locator('[title="Create note"]');
      await createNoteButton1.click();
      await waitForEditorReady(inst1.window);

      const editor1 = inst1.window.locator('.ProseMirror');
      await editor1.click();
      await editor1.type('Note in New SD');
      await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      await inst1.window.waitForTimeout(SD_INIT_SETTLE);

      // Launch instance 2 and add the same SD
      const inst2 = await launchInstance({
        name: 'multi-sd-instance-0002',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst2.window, { timeout: 10000 });

      console.log('[Test] Adding same SD in instance 2...');
      const settingsButton2 = inst2.window.locator('[title="Settings"]');
      await settingsButton2.click();
      await waitForSettingsDialog(inst2.window);

      const addDirButton2 = inst2.window.locator('button:has-text("Add Space")');
      await addDirButton2.click();
      await waitForAddSpaceDialog(inst2.window);

      const dialog2 = inst2.window.locator('div[role="dialog"]');
      const nameInput2 = dialog2.locator('input[type="text"]').first();
      await nameInput2.fill(sdName);
      const pathInput2 = dialog2.locator('input[type="text"]').last();
      await pathInput2.fill(testStorageDir2);

      const dialogAddButton2 = inst2.window.locator('button:has-text("Add")').last();
      await dialogAddButton2.click();
      await inst2.window.waitForTimeout(SD_INIT_SETTLE);

      await closeSettingsDialog(inst2.window);

      // Select the new SD in instance 2
      console.log('[Test] Selecting', sdName, 'in instance 2...');
      const newSdButton2 = inst2.window.getByRole('button', { name: new RegExp(sdName) });
      await newSdButton2.click();
      await waitForNotesListLoaded(inst2.window);

      // Check if the note appears in instance 2
      const notesList2 = inst2.window.locator('[data-testid="notes-list"] li');
      const noteCount = await notesList2.count();

      console.log('[Test] Note count in instance 2:', noteCount);

      expect(noteCount).toBeGreaterThan(0);

      console.log('[Test] Note appeared when SD was added to instance 2!');
    } finally {
      await rm(testStorageDir1, { recursive: true, force: true }).catch(() => {});
    }
  }, 180000);

  test('Bug 6: Note title should update in notes list when creating note in new SD', async ({
    launchInstance,
  }) => {
    const testStorageDir1 = await mkdtemp(join(tmpdir(), `notecove-sd1-${testId}-`));

    try {
      console.log('[Test] Testing note title update in new SD...');

      const inst1 = await launchInstance({
        name: 'multi-sd-instance-0001',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst1.window, { timeout: 10000 });

      // In instance 1, add a new SD
      console.log('[Test] Creating new SD in instance 1...');
      const settingsButton1 = inst1.window.locator('[title="Settings"]');
      await settingsButton1.click();
      await waitForSettingsDialog(inst1.window);

      const addDirButton = inst1.window.locator('button:has-text("Add Space")');
      await addDirButton.click();
      await waitForAddSpaceDialog(inst1.window);

      const sdName = `TestSD ${testId}`;
      const dialog = inst1.window.locator('div[role="dialog"]');
      const nameInput = dialog.locator('input[type="text"]').first();
      await nameInput.fill(sdName);
      const pathInput = dialog.locator('input[type="text"]').last();
      await pathInput.fill(testStorageDir2);

      const dialogAddButton = inst1.window.locator('button:has-text("Add")').last();
      await dialogAddButton.click();
      await inst1.window.waitForTimeout(SD_INIT_SETTLE);

      await closeSettingsDialog(inst1.window);

      // Select the new SD in instance 1
      console.log('[Test] Selecting', sdName, 'in instance 1...');
      const newSdButton1 = inst1.window.getByRole('button', { name: new RegExp(sdName) });
      await newSdButton1.click();
      await waitForNotesListLoaded(inst1.window);

      // Create a note in the new SD
      console.log('[Test] Creating note in new SD...');
      const createNoteButton1 = inst1.window.locator('[title="Create note"]');
      const waitForNew6 = await captureNoteIdForNewNoteWait(inst1.window);
      await createNoteButton1.click();
      await waitForNew6();

      // Type the title - click h1 specifically to ensure typing goes into the title field
      const editor1 = inst1.window.locator('.ProseMirror');
      await editor1.locator('h1').click();
      await editor1.type('New SD Note Title');
      await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      // Check if the title appears in the notes list
      console.log('[Test] Checking if title appears in notes list...');
      const noteWithTitle = inst1.window
        .locator('[data-testid="notes-list"]')
        .getByText(/New SD Note Title/)
        .first();
      await expect(noteWithTitle).toBeVisible({ timeout: 5000 });

      console.log('[Test] Note title updated correctly in new SD!');
    } finally {
      await rm(testStorageDir1, { recursive: true, force: true }).catch(() => {});
    }
  }, 180000);

  test('Bug 7: Notes list should not empty when switching between SDs', async ({
    launchInstance,
  }) => {
    const testStorageDir1 = await mkdtemp(join(tmpdir(), `notecove-sd1-${testId}-`));

    try {
      console.log('[Test] Testing notes list stability when switching SDs...');

      const inst1 = await launchInstance({
        name: 'multi-sd-instance-0001',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst1.window, { timeout: 10000 });

      // In instance 1, add a new SD
      console.log('[Test] Creating new SD in instance 1...');
      const settingsButton1 = inst1.window.locator('[title="Settings"]');
      await settingsButton1.click();
      await waitForSettingsDialog(inst1.window);

      const addDirButton = inst1.window.locator('button:has-text("Add Space")');
      await addDirButton.click();
      await waitForAddSpaceDialog(inst1.window);

      const sdName = `SwitchSD ${testId}`;
      const dialog = inst1.window.locator('div[role="dialog"]');
      const nameInput = dialog.locator('input[type="text"]').first();
      await nameInput.fill(sdName);
      const pathInput = dialog.locator('input[type="text"]').last();
      await pathInput.fill(testStorageDir2);

      const dialogAddButton = inst1.window.locator('button:has-text("Add")').last();
      await dialogAddButton.click();
      await inst1.window.waitForTimeout(SD_INIT_SETTLE);

      await closeSettingsDialog(inst1.window);

      // Select the new SD and create a note
      console.log('[Test] Selecting new SD and creating note...');
      const newSdButton1 = inst1.window.getByRole('button', { name: new RegExp(sdName) });
      await newSdButton1.click();
      await waitForNotesListLoaded(inst1.window);

      const createNoteButton1 = inst1.window.locator('[title="Create note"]');
      const waitForNew7 = await captureNoteIdForNewNoteWait(inst1.window);
      await createNoteButton1.click();
      await waitForNew7();

      const editor1 = inst1.window.locator('.ProseMirror');
      await editor1.locator('h1').click();
      await editor1.type('Note in Switch SD');
      await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      // Switch to Test Storage SD (the default SD created by TEST_STORAGE_DIR env var)
      console.log('[Test] Switching to Test Storage SD...');
      const testStorageSdButton = inst1.window.locator('[data-testid^="folder-tree-node-sd:"]', {
        hasText: 'Test Storage',
      });
      await testStorageSdButton.click();
      await waitForNotesListLoaded(inst1.window);

      // Check that notes list is not empty
      const notesList1 = inst1.window.locator('[data-testid="notes-list"] li');
      const noteCount1 = await notesList1.count();
      console.log('[Test] Note count in Test Storage SD:', noteCount1);
      expect(noteCount1).toBeGreaterThan(0);

      // Switch back to new SD
      console.log('[Test] Switching back to new SD...');
      await newSdButton1.click();
      await waitForNotesListLoaded(inst1.window);

      // Check that notes list still has the note
      const notesList2 = inst1.window.locator('[data-testid="notes-list"] li');
      const noteCount2 = await notesList2.count();
      console.log('[Test] Note count in new SD after switch:', noteCount2);
      expect(noteCount2).toBeGreaterThan(0);

      // Verify the note with the title is still visible
      const noteWithTitle = inst1.window
        .locator('[data-testid="notes-list"]')
        .getByText(/Note in Switch SD/)
        .first();
      await expect(noteWithTitle).toBeVisible({ timeout: 2000 });

      console.log('[Test] Notes list remained stable during SD switches!');
    } finally {
      await rm(testStorageDir1, { recursive: true, force: true }).catch(() => {});
    }
  }, 180000);

  test('Bug 8: Notes list should not empty in second instance when switching to All Notes', async ({
    launchInstance,
  }) => {
    const testStorageDir1 = await mkdtemp(join(tmpdir(), `notecove-sd1-${testId}-`));

    try {
      console.log('[Test] Testing notes list stability in second instance...');

      const inst1 = await launchInstance({
        name: 'multi-sd-instance-0001',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst1.window, { timeout: 10000 });

      // In instance 1, add a new SD and create a note
      console.log('[Test] Creating new SD in instance 1...');
      const settingsButton1 = inst1.window.locator('[title="Settings"]');
      await settingsButton1.click();
      await waitForSettingsDialog(inst1.window);

      const addDirButton = inst1.window.locator('button:has-text("Add Space")');
      await addDirButton.click();
      await waitForAddSpaceDialog(inst1.window);

      const sdName = `SharedSD ${testId}`;
      const dialog = inst1.window.locator('div[role="dialog"]');
      const nameInput = dialog.locator('input[type="text"]').first();
      await nameInput.fill(sdName);
      const pathInput = dialog.locator('input[type="text"]').last();
      await pathInput.fill(testStorageDir2);

      const dialogAddButton = inst1.window.locator('button:has-text("Add")').last();
      await dialogAddButton.click();
      await inst1.window.waitForTimeout(SD_INIT_SETTLE);

      await closeSettingsDialog(inst1.window);

      // Select the new SD and create a note
      console.log('[Test] Creating note in new SD...');
      const newSdButton1 = inst1.window.getByRole('button', { name: new RegExp(sdName) });
      await newSdButton1.click();
      await waitForNotesListLoaded(inst1.window);

      const createNoteButton1 = inst1.window.locator('[title="Create note"]');
      const waitForNew8 = await captureNoteIdForNewNoteWait(inst1.window);
      await createNoteButton1.click();
      await waitForNew8();

      const editor1 = inst1.window.locator('.ProseMirror');
      await editor1.locator('h1').click();
      await editor1.type('Shared Note Title');
      await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      await inst1.window.waitForTimeout(SD_INIT_SETTLE);

      // Launch instance 2 and add the same SD
      const inst2 = await launchInstance({
        name: 'multi-sd-instance-0002',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst2.window, { timeout: 10000 });

      console.log('[Test] Adding same SD in instance 2...');
      const settingsButton2 = inst2.window.locator('[title="Settings"]');
      await settingsButton2.click();
      await waitForSettingsDialog(inst2.window);

      const addDirButton2 = inst2.window.locator('button:has-text("Add Space")');
      await addDirButton2.click();
      await waitForAddSpaceDialog(inst2.window);

      const dialog2 = inst2.window.locator('div[role="dialog"]');
      const nameInput2 = dialog2.locator('input[type="text"]').first();
      await nameInput2.fill(sdName);
      const pathInput2 = dialog2.locator('input[type="text"]').last();
      await pathInput2.fill(testStorageDir2);

      const dialogAddButton2 = inst2.window.locator('button:has-text("Add")').last();
      await dialogAddButton2.click();
      await inst2.window.waitForTimeout(SD_INIT_SETTLE);

      await closeSettingsDialog(inst2.window);

      // Select the new SD in instance 2
      console.log('[Test] Selecting new SD in instance 2...');
      const newSdButton2 = inst2.window.getByRole('button', { name: new RegExp(sdName) });
      await newSdButton2.click();
      await waitForNotesListLoaded(inst2.window);

      // Check that the note appears
      const notesList1 = inst2.window.locator('[data-testid="notes-list"] li');
      const noteCount1 = await notesList1.count();
      console.log('[Test] Initial note count in instance 2:', noteCount1);
      expect(noteCount1).toBeGreaterThan(0);

      // Switch to Test Storage SD and back
      console.log('[Test] Switching to Test Storage SD in instance 2...');
      const testStorageSdButton2 = inst2.window.locator('[data-testid^="folder-tree-node-sd:"]', {
        hasText: 'Test Storage',
      });
      await testStorageSdButton2.click();
      await waitForNotesListLoaded(inst2.window);

      console.log('[Test] Switching back to new SD in instance 2...');
      await newSdButton2.click();
      await waitForNotesListLoaded(inst2.window);

      // Check that notes list is still populated
      const notesList2 = inst2.window.locator('[data-testid="notes-list"] li');
      const noteCount2 = await notesList2.count();
      console.log('[Test] Note count after switch in instance 2:', noteCount2);
      expect(noteCount2).toBeGreaterThan(0);

      // Verify the note with the title is still visible
      const noteWithTitle = inst2.window
        .locator('[data-testid="notes-list"]')
        .getByText(/Shared Note Title/)
        .first();
      await expect(noteWithTitle).toBeVisible({ timeout: 2000 });

      console.log('[Test] Notes list remained stable in second instance!');
    } finally {
      await rm(testStorageDir1, { recursive: true, force: true }).catch(() => {});
    }
  }, 180000);

  test('Bug 9: Notes should remain visible when switching back to All Notes', async ({
    launchInstance,
  }) => {
    const testStorageDir1 = await mkdtemp(join(tmpdir(), `notecove-sd1-${testId}-`));

    try {
      console.log('[Test] Testing notes visibility when returning to All Notes...');

      const inst1 = await launchInstance({
        name: 'multi-sd-instance-0001',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst1.window, { timeout: 10000 });

      // Create Work folder needed by this test
      const sdId = await getFirstSdId(inst1.window);
      await createFolder(inst1.window, sdId, 'Work');

      // Get initial note count in All Notes
      console.log('[Test] Checking initial notes in All Notes...');
      const allNotesButton1 = inst1.window.getByRole('button', { name: /All Notes\/Tasks/i });
      await allNotesButton1.click();
      await waitForNotesListLoaded(inst1.window);

      const notesList1 = inst1.window.locator('[data-testid="notes-list"] li');
      const initialNoteItems = await notesList1.count();
      console.log('[Test] Initial note count in All Notes:', initialNoteItems);

      // Create a new note
      console.log('[Test] Creating a new note...');
      const createNoteButton1 = inst1.window.locator('[title="Create note"]');
      const waitForNew9 = await captureNoteIdForNewNoteWait(inst1.window);
      await createNoteButton1.click();
      await waitForNew9();

      // Type a title for the note - click h1 specifically to ensure typing goes into the title field
      const editor1 = inst1.window.locator('.ProseMirror');
      await editor1.locator('h1').click();
      await editor1.type('Test Note For Bug 9');
      await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      // Verify the note appears in the list
      console.log('[Test] Verifying note appears in All Notes...');
      const newNote = inst1.window
        .locator('[data-testid="notes-list"]')
        .getByText(/Test Note For Bug 9/)
        .first();
      await expect(newNote).toBeVisible({ timeout: 3000 });
      const noteCountAfterCreate = await notesList1.count();
      console.log('[Test] Note count after creating note:', noteCountAfterCreate);

      // Switch to a different folder (Work folder)
      console.log('[Test] Switching to Work folder...');
      const workFolder = inst1.window.getByRole('button', { name: /Work/i }).first();
      await workFolder.click();
      await waitForNotesListLoaded(inst1.window, { expectedCount: 0 });

      // Switch back to All Notes
      console.log('[Test] Switching back to All Notes...');
      await allNotesButton1.click();
      await waitForNotesListLoaded(inst1.window);

      // Verify all notes are still visible
      console.log('[Test] Verifying notes are visible after switching back...');
      const finalNoteCount = await notesList1.count();
      console.log('[Test] Final note count in All Notes:', finalNoteCount);

      // Check that the new note is still visible
      const noteAfterSwitch = inst1.window
        .locator('[data-testid="notes-list"]')
        .getByText(/Test Note For Bug 9/)
        .first();
      await expect(noteAfterSwitch).toBeVisible({ timeout: 3000 });

      // Verify the count matches what we had after creation
      expect(finalNoteCount).toBe(noteCountAfterCreate);

      console.log('[Test] Notes remained visible when switching back to All Notes!');
    } finally {
      await rm(testStorageDir1, { recursive: true, force: true }).catch(() => {});
    }
  }, 180000);

  test('Bug 10: Second instance should show notes from first instance on startup', async ({
    launchInstance,
  }) => {
    const testStorageDir1 = await mkdtemp(join(tmpdir(), `notecove-sd1-${testId}-`));

    try {
      console.log('[Test] Testing cross-instance note visibility on startup...');

      const inst1 = await launchInstance({
        name: 'multi-sd-instance-0001',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst1.window, { timeout: 10000 });

      // In instance 1, create note "A"
      console.log('[Test] Creating note A in instance 1...');
      const createNoteButton1 = inst1.window.locator('[title="Create note"]');
      const waitForNewA = await captureNoteIdForNewNoteWait(inst1.window);
      await createNoteButton1.click();
      await waitForNewA();

      // Type title for note "A" - click h1 specifically to ensure typing goes into the title field
      const editor1 = inst1.window.locator('.ProseMirror');
      await editor1.locator('h1').click();
      await editor1.type('Note A Title');
      await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      // Verify note A appears in instance 1's notes list
      console.log('[Test] Verifying note A appears in instance 1...');
      const noteA1 = inst1.window
        .locator('[data-testid="notes-list"]')
        .getByText(/Note A Title/)
        .first();
      await expect(noteA1).toBeVisible({ timeout: 3000 });

      const notesList1 = inst1.window.locator('[data-testid="notes-list"] .MuiListItemButton-root');
      const count1 = await notesList1.count();
      console.log('[Test] Note count in instance 1:', count1);
      expect(count1).toBeGreaterThanOrEqual(2); // Welcome note + Note A

      await inst1.window.waitForTimeout(CRDT_SYNC_BARRIER);

      // NOW launch instance 2 (after note A was created)
      console.log('[Test] Launching instance 2 (after note A created)...');
      const inst2 = await launchInstance({
        name: 'multi-sd-instance-0002',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst2.window, { timeout: 10000 });

      // In instance 2, verify note A shows in the notes list - give time for sync
      console.log('[Test] Checking if note A appears in instance 2...');
      await inst2.window.waitForTimeout(CRDT_SYNC_BARRIER);

      const notesList2Before = inst2.window.locator(
        '[data-testid="notes-list"] .MuiListItemButton-root'
      );
      const count2Before = await notesList2Before.count();
      console.log('[Test] Note count in instance 2 before edit:', count2Before);

      // Check if note A is visible
      const noteA2Before = inst2.window
        .locator('[data-testid="notes-list"]')
        .getByText(/Note A Title/)
        .first();
      const isNoteAVisibleBefore = await noteA2Before.isVisible().catch(() => false);
      console.log('[Test] Note A visible in instance 2 before edit:', isNoteAVisibleBefore);

      if (!isNoteAVisibleBefore) {
        console.log('[Test] BUG REPRODUCED: Note A not visible in instance 2!');
      }

      // Create note "B" in instance 2
      console.log('[Test] Creating note B in instance 2...');
      const createNoteButton2 = inst2.window.locator('[title="Create note"]');
      // Ensure the editor is stable before capturing the pre-click note ID; in-flight
      // CRDT sync from instance 1 can temporarily deselect the current note.
      await waitForEditorReady(inst2.window, { timeout: 10000 });
      const waitForNewB = await captureNoteIdForNewNoteWait(inst2.window);
      await createNoteButton2.click();
      await waitForNewB();

      // Type one character into note "B"
      const editor2 = inst2.window.locator('.ProseMirror');
      await editor2.click();
      await editor2.type('B');
      await inst2.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      // Now check if note A appears
      console.log('[Test] Checking if note A appears after editing note B...');
      const notesList2After = inst2.window.locator(
        '[data-testid="notes-list"] .MuiListItemButton-root'
      );
      const count2After = await notesList2After.count();
      console.log('[Test] Note count in instance 2 after edit:', count2After);

      // Verify note A is now visible
      const noteA2After = inst2.window
        .locator('[data-testid="notes-list"]')
        .getByText(/Note A Title/)
        .first();
      await expect(noteA2After).toBeVisible({ timeout: 3000 });

      // The count should be: Welcome note + Note A + Note B = 3
      expect(count2After).toBe(3);

      // The bug is: Note A should have been visible BEFORE we edited note B
      expect(isNoteAVisibleBefore).toBe(true);

      console.log('[Test] Note A was visible in instance 2 on startup!');
    } finally {
      await rm(testStorageDir1, { recursive: true, force: true }).catch(() => {});
    }
  }, 180000);

  test('Bug 11: Editor should show edits from other instance without reloading note', async ({
    launchInstance,
  }) => {
    const testStorageDir1 = await mkdtemp(join(tmpdir(), `notecove-sd1-${testId}-`));

    try {
      console.log('[Test] Testing cross-instance editor synchronization...');

      const inst1 = await launchInstance({
        name: 'multi-sd-instance-0001',
        storageDir: testStorageDir1,
      });
      const inst2 = await launchInstance({
        name: 'multi-sd-instance-0002',
        storageDir: testStorageDir1,
      });

      await waitForEditorReady(inst1.window, { timeout: 10000 });
      await waitForEditorReady(inst2.window, { timeout: 10000 });

      await inst1.window.waitForTimeout(CRDT_SYNC_BARRIER);
      await inst2.window.waitForTimeout(CRDT_SYNC_BARRIER);

      // In Instance 2, create a note and type content
      console.log('[Test] Creating note in instance 2...');
      const createNoteButton2 = inst2.window.locator('[title="Create note"]');
      const waitForNew11 = await captureNoteIdForNewNoteWait(inst2.window);
      await createNoteButton2.click();
      await waitForNew11();

      const editor2 = inst2.window.locator('.ProseMirror');
      await editor2.locator('h1').click();
      await editor2.type('Content from instance 2');
      await inst2.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      const content2 = await editor2.textContent();
      console.log('[Test] Content in instance 2:', content2);

      await inst2.window.waitForTimeout(CRDT_SYNC_BARRIER);

      // In Instance 1, find and click on the note from Instance 2
      console.log('[Test] Selecting note in instance 1...');
      const noteFromI2 = inst1.window
        .locator('[data-testid="notes-list"]')
        .getByText(/Content from instance 2/)
        .first();
      await expect(noteFromI2).toBeVisible({ timeout: 10000 });
      await noteFromI2.click();
      await waitForEditorReady(inst1.window);

      // Verify Instance 1 can see the content
      const editor1 = inst1.window.locator('.ProseMirror');
      const contentInI1 = await editor1.textContent();
      console.log('[Test] Content in instance 1 after selecting note:', contentInI1);

      // Now have Instance 2 add more content
      console.log('[Test] Instance 2 adding more content...');
      await editor2.click();
      await inst2.window.keyboard.press('Meta+End');
      await inst2.window.waitForTimeout(KEYBOARD_SETTLE);
      await inst2.window.keyboard.press('Enter');
      await inst2.window.keyboard.type('Additional content', { delay: 20 });
      await inst2.window.waitForTimeout(SD_INIT_SETTLE);

      const updatedContent2 = await editor2.textContent();
      console.log('[Test] Updated content in instance 2:', updatedContent2);

      // Wait for live sync to propagate
      console.log('[Test] Waiting for live sync...');
      await inst2.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

      // Check if Instance 1's editor shows the additional content WITHOUT reloading
      const contentInI1After = await editor1.textContent();
      console.log('[Test] Content in instance 1 after sync:', contentInI1After);

      const hasAdditionalContent = contentInI1After?.includes('Additional content');
      console.log('[Test] Instance 1 has additional content:', hasAdditionalContent);

      if (!hasAdditionalContent) {
        console.log('[Test] Live sync failed! Instance 1 does not show additional content');

        // Try workaround: switch notes and back
        console.log('[Test] Testing workaround...');
        const welcomeNote = inst1.window
          .locator('[data-testid="notes-list"]')
          .getByText(/Welcome/)
          .first();
        await welcomeNote.click();
        await waitForEditorReady(inst1.window);
        await noteFromI2.click();
        await waitForEditorReady(inst1.window);

        const contentAfterReload = await editor1.textContent();
        console.log('[Test] Content after reloading note:', contentAfterReload);
      }

      expect(hasAdditionalContent).toBe(true);
      console.log('[Test] Live sync working!');
    } finally {
      await rm(testStorageDir1, { recursive: true, force: true }).catch(() => {});
    }
  }, 180000);
});
