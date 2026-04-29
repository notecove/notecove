/**
 * E2E tests for Markdown Export feature
 *
 * Tests exporting notes to markdown format via context menu.
 */

import { test, expect } from './fixtures';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  waitForEditorReady,
  captureNoteIdForNewNoteWait,
  CRDT_SYNC_BARRIER,
} from './utils/e2e-wait-helpers';

/** Time to wait for export file I/O to complete (ms). No observable signal exists. */
const EXPORT_FILE_IO_SETTLE = 4000;

let exportDir: string;

test.beforeEach(async ({ page, electronApp }) => {
  exportDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-export-output-'));

  // Wait for app to be ready
  await page.waitForSelector('text=Folders', { timeout: 10000 });
  await waitForEditorReady(page);

  // Mock Electron dialogs at the main process level
  await electronApp.evaluate(
    ({ dialog }, { exportPath }) => {
      // Mock showOpenDialog to auto-select our export directory
      dialog.showOpenDialog = async () => {
        return { canceled: false, filePaths: [exportPath] };
      };
      // Mock showMessageBox to auto-dismiss completion messages
      dialog.showMessageBox = async () => {
        return { response: 0, checkboxChecked: false };
      };
    },
    { exportPath: exportDir }
  );
});

test.afterEach(async () => {
  // Clean up the export directory
  try {
    rmSync(exportDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }
});

test.describe('Markdown Export - Context Menu', () => {
  test('should show "Export to Markdown" option in context menu', async ({ page }) => {
    // Create a note first
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);

    // Right-click the note
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await expect(firstNote).toBeVisible({ timeout: 5000 });
    await firstNote.click({ button: 'right' });

    // Look for "Export to Markdown" option
    const exportOption = page.locator('[role="menuitem"]:has-text("Export to Markdown")');
    await expect(exportOption).toBeVisible();

    // Close menu
    await page.keyboard.press('Escape');
  });

  test('should export single note to markdown file via context menu', async ({ page }) => {
    // Create a note with specific content
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await createButton.click();
    await waitForNew();

    // Add content to the note - use unique identifier to avoid conflicts
    const uniqueTitle = `Test Export Note ${Date.now()}`;
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type(uniqueTitle);
    await page.keyboard.press('Enter');
    await page.keyboard.type('This is the content of my test note.');

    // Wait for title to appear in notes list (confirms content was saved)
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    await expect(notesList.locator(`li:has-text("${uniqueTitle}")`)).toBeVisible({
      timeout: 10000,
    });

    // Wait for CRDT to fully sync to disk before export
    await page.waitForTimeout(CRDT_SYNC_BARRIER);

    // Right-click the specific note and export
    const targetNote = notesList.locator(`li:has-text("${uniqueTitle}")`);
    await targetNote.click({ button: 'right' });

    const exportOption = page.locator('[role="menuitem"]:has-text("Export to Markdown")');
    await expect(exportOption).toBeVisible({ timeout: 5000 });
    await exportOption.click();

    // Wait for export file I/O to complete — no observable signal exists
    await page.waitForTimeout(EXPORT_FILE_IO_SETTLE);

    // Verify file was created
    const files = readdirSync(exportDir).filter((f) => f.endsWith('.md'));
    console.log('[E2E Export] Files created:', files);
    expect(files.length).toBeGreaterThanOrEqual(1);

    // Find the specific file we exported by timestamp in title
    const testExportFile = files.find((f) => f.includes('Test Export Note'));
    console.log('[E2E Export] Looking for Test Export Note file, found:', testExportFile);
    expect(testExportFile).toBeDefined();

    // Verify content
    const content = readFileSync(join(exportDir, testExportFile!), 'utf-8');
    console.log('[E2E Export] File content:', content);
    expect(content).toContain('Test Export Note');
    expect(content).toContain('This is the content of my test note.');
  });

  test('should show multi-note export option when multiple notes selected', async ({ page }) => {
    // Create first note
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    let waitForNew = await captureNoteIdForNewNoteWait(page);
    await createButton.click();
    await waitForNew();

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('First Note Title');

    // Wait for note to appear in list
    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList.locator('li:has-text("First Note Title")')).toBeVisible({
      timeout: 10000,
    });

    // Create second note
    waitForNew = await captureNoteIdForNewNoteWait(page);
    await createButton.click();
    await waitForNew();

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Second Note Title');

    await expect(notesList.locator('li:has-text("Second Note Title")')).toBeVisible({
      timeout: 10000,
    });

    // Multi-select both notes using Cmd/Ctrl+Click on each
    const notes = notesList.locator('.MuiListItemButton-root');

    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

    // Cmd/Ctrl+Click first note
    await notes.nth(0).click({ modifiers: [modifier] });

    // Cmd/Ctrl+Click second note
    await notes.nth(1).click({ modifiers: [modifier] });

    // Should show selection badge
    const selectionBadge = page.locator('text=/2 notes selected/');
    await expect(selectionBadge).toBeVisible({ timeout: 5000 });

    // Right-click to see context menu
    await notes.first().click({ button: 'right' });

    // Menu should show "Export 2 notes to Markdown"
    const exportOption = page.locator('[role="menuitem"]:has-text("Export 2 notes to Markdown")');
    await expect(exportOption).toBeVisible();

    // Close menu
    await page.keyboard.press('Escape');
  });

  test('should export multiple selected notes', async ({ page }) => {
    // Create first note
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    let waitForNew = await captureNoteIdForNewNoteWait(page);
    await createButton.click();
    await waitForNew();

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('First Export Note');

    // Wait for first note title to appear in list
    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList.locator('li:has-text("First Export Note")')).toBeVisible({
      timeout: 10000,
    });
    // Wait for CRDT to sync to disk before creating next note
    await page.waitForTimeout(CRDT_SYNC_BARRIER);

    // Create second note
    waitForNew = await captureNoteIdForNewNoteWait(page);
    await createButton.click();
    await waitForNew();

    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type('Second Export Note');

    // Wait for second note title to appear in list
    await expect(notesList.locator('li:has-text("Second Export Note")')).toBeVisible({
      timeout: 10000,
    });
    // Wait for CRDT to sync to disk before export
    await page.waitForTimeout(CRDT_SYNC_BARRIER);

    // Multi-select both notes
    const notes = notesList.locator('.MuiListItemButton-root');
    const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

    await notes.nth(0).click({ modifiers: [modifier] });
    await notes.nth(1).click({ modifiers: [modifier] });

    // Right-click and export
    await notes.first().click({ button: 'right' });

    const exportOption = page.locator('[role="menuitem"]:has-text("Export")').first();
    await expect(exportOption).toBeVisible({ timeout: 5000 });
    await exportOption.click();

    // Wait for export file I/O to complete — no observable signal exists
    await page.waitForTimeout(EXPORT_FILE_IO_SETTLE);

    // Verify files were created
    const files = readdirSync(exportDir).filter((f) => f.endsWith('.md'));
    console.log('[E2E Export] Files created:', files);

    // Log content of each file for debugging
    files.forEach((f) => {
      const content = readFileSync(join(exportDir, f), 'utf-8');
      console.log(`[E2E Export] File "${f}" content:`, content.substring(0, 200));
    });

    expect(files.length).toBeGreaterThanOrEqual(2);

    // Verify both notes were exported - check each file individually
    const firstExportFile = files.find((f) => f.includes('First Export Note'));
    const secondExportFile = files.find((f) => f.includes('Second Export Note'));

    console.log('[E2E Export] First export file:', firstExportFile);
    console.log('[E2E Export] Second export file:', secondExportFile);

    expect(firstExportFile).toBeDefined();
    expect(secondExportFile).toBeDefined();

    // Verify content
    const firstContent = readFileSync(join(exportDir, firstExportFile!), 'utf-8');
    const secondContent = readFileSync(join(exportDir, secondExportFile!), 'utf-8');

    expect(firstContent).toContain('First Export Note');
    expect(secondContent).toContain('Second Export Note');
  });
});

test.describe('Markdown Export - File Menu', () => {
  test('should export all notes via File menu "Export All Notes to Markdown..."', async ({
    page,
    electronApp,
  }) => {
    // Create first note with specific content
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);

    let editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('First Menu Export Note');
    await editor.press('Enter');
    await editor.type('Content of the first note.');
    // Wait for CRDT to sync to disk before creating next note
    await page.waitForTimeout(CRDT_SYNC_BARRIER);

    // Create second note with specific content
    await createButton.click();
    await waitForEditorReady(page);

    editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Second Menu Export Note');
    await editor.press('Enter');
    await editor.type('Content of the second note.');
    // Wait for CRDT to sync to disk before export
    await page.waitForTimeout(CRDT_SYNC_BARRIER);

    // Click "Export All Notes to Markdown..." from File menu
    await electronApp.evaluate(({ Menu }) => {
      const menu = Menu.getApplicationMenu();
      if (!menu) throw new Error('No application menu found');
      const fileMenu = menu.items.find((item) => item.label === 'File');
      if (!fileMenu || !fileMenu.submenu) throw new Error('File menu not found');
      const exportAllItem = fileMenu.submenu.items.find(
        (item) => item.label === 'Export All Notes to Markdown...'
      );
      if (!exportAllItem) throw new Error('Export All Notes menu item not found');
      if (exportAllItem.click) {
        exportAllItem.click({}, undefined as any, undefined as any);
      }
    });

    // Wait for export file I/O to complete — no observable signal exists
    await page.waitForTimeout(EXPORT_FILE_IO_SETTLE);

    // Verify files were created
    const files = readdirSync(exportDir).filter((f) => f.endsWith('.md'));
    console.log('[E2E Export] Files created via File menu:', files);
    expect(files.length).toBeGreaterThanOrEqual(2);

    // Verify both notes were exported
    const allContent = files.map((f) => readFileSync(join(exportDir, f), 'utf-8')).join('\n');
    expect(allContent).toContain('First Menu Export Note');
    expect(allContent).toContain('Second Menu Export Note');
    expect(allContent).toContain('Content of the first note.');
    expect(allContent).toContain('Content of the second note.');
  });

  test('should export notes from folder when viewing a specific folder', async ({
    page,
    electronApp,
  }) => {
    // Select "All Notes" first to ensure we create a root-level folder
    await page.locator('text=All Notes/Tasks').first().click();

    // Create a folder first
    const folderPanel = page.locator('#left-panel');
    const createFolderButton = folderPanel.locator('button[title="Create folder"]');
    await createFolderButton.click();

    // Wait for create dialog to appear
    await page.waitForSelector('text=Create New Folder');

    // Name the folder
    const folderDialog = page.locator('div[role="dialog"]');
    const folderNameInput = folderDialog.locator('input[type="text"]');
    await folderNameInput.fill('Test Export Folder');

    // Click Create button
    const createButton = folderDialog.locator('button:has-text("Create")');
    await createButton.click();

    // Wait for dialog to close and folder to appear
    await page.waitForSelector('text=Create New Folder', { state: 'hidden' });
    await page.waitForSelector('text=Test Export Folder', { timeout: 5000 });

    // Click on the folder to select it
    const testFolder = folderPanel.locator('text=Test Export Folder');
    await testFolder.click();

    // Create a note in this folder
    const createNoteButton = page.locator('#middle-panel button[title="Create note"]');
    await createNoteButton.click();
    await waitForEditorReady(page);

    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Note in Folder');
    await editor.press('Enter');
    await editor.type('This note is inside the Test Export Folder.');
    // Wait for CRDT to sync to disk before export
    await page.waitForTimeout(CRDT_SYNC_BARRIER);

    // Click "Export All Notes to Markdown..." from File menu
    await electronApp.evaluate(({ Menu }) => {
      const menu = Menu.getApplicationMenu();
      if (!menu) throw new Error('No application menu found');
      const fileMenu = menu.items.find((item) => item.label === 'File');
      if (!fileMenu || !fileMenu.submenu) throw new Error('File menu not found');
      const exportAllItem = fileMenu.submenu.items.find(
        (item) => item.label === 'Export All Notes to Markdown...'
      );
      if (!exportAllItem) throw new Error('Export All Notes menu item not found');
      if (exportAllItem.click) {
        exportAllItem.click({}, undefined as any, undefined as any);
      }
    });

    // Wait for export file I/O to complete — no observable signal exists
    await page.waitForTimeout(EXPORT_FILE_IO_SETTLE);

    // Verify files were created (should include the note in folder)
    const rootFiles = readdirSync(exportDir).filter((f) => f.endsWith('.md'));
    console.log('[E2E Export] Files created via File menu from folder view:', rootFiles);

    // Check that folder structure was created
    const exportDirContents = readdirSync(exportDir);
    console.log('[E2E Export] Export directory contents:', exportDirContents);

    // The note should be in the folder subdirectory
    const folderPath = join(exportDir, 'Test Export Folder');
    const folderExists = readdirSync(exportDir).includes('Test Export Folder');
    expect(folderExists).toBe(true);

    // Check files in the folder
    const folderFiles = readdirSync(folderPath).filter((f) => f.endsWith('.md'));
    console.log('[E2E Export] Files in folder:', folderFiles);

    // Collect all content from root and folder
    let allContent = rootFiles.map((f) => readFileSync(join(exportDir, f), 'utf-8')).join('\n');
    allContent += folderFiles.map((f) => readFileSync(join(folderPath, f), 'utf-8')).join('\n');
    expect(allContent).toContain('Note in Folder');
    expect(allContent).toContain('This note is inside the Test Export Folder.');
  });

  test('should include YAML frontmatter in exported markdown', async ({ page }) => {
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    const waitForNew = await captureNoteIdForNewNoteWait(page);
    await createButton.click();
    await waitForNew();

    const uniqueTitle = `Frontmatter Test ${Date.now()}`;
    await page.locator('.ProseMirror h1').click();
    await page.keyboard.type(uniqueTitle);
    await page.keyboard.press('Enter');
    await page.keyboard.type('Content to verify frontmatter export.');

    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    await expect(notesList.locator(`li:has-text("${uniqueTitle}")`)).toBeVisible({
      timeout: 10000,
    });

    await page.waitForTimeout(CRDT_SYNC_BARRIER);

    const targetNote = notesList.locator(`li:has-text("${uniqueTitle}")`);
    await targetNote.click({ button: 'right' });

    const exportOption = page.locator('[role="menuitem"]:has-text("Export to Markdown")');
    await expect(exportOption).toBeVisible({ timeout: 5000 });
    await exportOption.click();

    await page.waitForTimeout(EXPORT_FILE_IO_SETTLE);

    const files = readdirSync(exportDir).filter((f) => f.endsWith('.md'));
    const testFile = files.find((f) => f.includes('Frontmatter Test'));
    expect(testFile).toBeDefined();

    const content = readFileSync(join(exportDir, testFile!), 'utf-8');
    // Frontmatter block must be present
    expect(content).toMatch(/^---\n/);
    expect(content).toContain('created:');
    expect(content).toContain('modified:');
    expect(content).toContain('pinned:');
    // Frontmatter must close before body content
    expect(content).toMatch(/---\n[\s\S]*Content to verify frontmatter export\./);
  });
});
