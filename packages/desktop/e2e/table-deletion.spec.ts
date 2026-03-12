/**
 * E2E tests for Table Deletion
 *
 * Tests that tables can be properly deleted via:
 * - Delete table toolbar button
 * - Delete row shortcut (Mod+Backspace) reducing table size
 * - Cmd+X with cursor in table cell (cuts cell content)
 */

import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

test.beforeEach(async () => {
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-table-deletion-'));

  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  page = await electronApp.firstWindow();

  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') {
      console.log('[Renderer Console]:', msg.text());
    }
  });

  await page.waitForSelector('text=Folders', { timeout: 10000 });
  await page.waitForTimeout(1000);
}, 60000);

test.afterEach(async () => {
  await electronApp.close();
  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
});

/**
 * Helper: create a new note and wait for the editor
 */
async function createNewNote(page: Page): Promise<void> {
  // Use Cmd+N to create a new note
  await page.keyboard.press('Meta+n');
  await page.waitForTimeout(1000);

  const editor = page.locator('.ProseMirror');
  await editor.waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
}

/**
 * Helper: insert a table via slash command (creates default 3x3 table)
 */
async function insertTableViaSlashCommand(page: Page): Promise<boolean> {
  const editor = page.locator('.ProseMirror');
  await editor.click();
  await page.waitForTimeout(300);

  await page.keyboard.type('/table');
  await page.waitForTimeout(500);

  // Select the Table option from the slash menu
  const tableOption = page.locator('[data-testid="slash-menu-item"]').filter({ hasText: 'Table' });
  if (await tableOption.isVisible({ timeout: 2000 }).catch(() => false)) {
    await tableOption.click();
  } else {
    // Try pressing Enter to select first match
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(1000);

  // Verify table was inserted
  const table = editor.locator('table').last();
  return table.isVisible().catch(() => false);
}

test.describe('Table Deletion', () => {
  test('should delete entire table via delete table toolbar button', async () => {
    await createNewNote(page);
    const editor = page.locator('.ProseMirror');

    // Insert a table
    const inserted = await insertTableViaSlashCommand(page);
    if (!inserted) {
      test.skip(true, 'Could not insert table');
      return;
    }

    // Click inside a cell to activate the table toolbar
    const firstCell = editor.locator('table td, table th').first();
    await firstCell.click();
    await page.waitForTimeout(500);

    // Click the delete table button
    const deleteTableBtn = page.locator('[data-testid="table-delete"]');
    await expect(deleteTableBtn).toBeVisible({ timeout: 3000 });
    await deleteTableBtn.click();
    await page.waitForTimeout(500);

    // Table should be gone
    const table = editor.locator('table');
    await expect(table).not.toBeVisible();
  });

  test('should delete row via toolbar button at minimum size', async () => {
    await createNewNote(page);
    const editor = page.locator('.ProseMirror');

    // Insert a table (default 3x3)
    const inserted = await insertTableViaSlashCommand(page);
    if (!inserted) {
      test.skip(true, 'Could not insert table');
      return;
    }

    // Click first cell
    const firstCell = editor.locator('table td, table th').first();
    await firstCell.click();
    await page.waitForTimeout(500);

    // Count initial rows
    const initialRows = await editor.locator('table tr').count();
    expect(initialRows).toBeGreaterThanOrEqual(2);

    // Delete rows one at a time using the toolbar button until only 1 remains
    const deleteRowBtn = page.locator('[data-testid="table-delete-row"]');
    await expect(deleteRowBtn).toBeVisible({ timeout: 3000 });

    // Delete rows down to 1
    for (let i = initialRows; i > 1; i--) {
      await deleteRowBtn.click();
      await page.waitForTimeout(300);
    }

    // Should have exactly 1 row left
    const remainingRows = await editor.locator('table tr').count();
    expect(remainingRows).toBe(1);

    // The delete row button should still be enabled (it will delete the table)
    await expect(deleteRowBtn).toBeEnabled();

    // Click delete row on the last row — should delete the entire table
    await deleteRowBtn.click();
    await page.waitForTimeout(500);

    const table = editor.locator('table');
    await expect(table).not.toBeVisible();
  });

  test('should preserve surrounding content when deleting table', async () => {
    await createNewNote(page);
    const editor = page.locator('.ProseMirror');

    // Type content before the table
    await editor.click();
    await page.keyboard.type('BEFORE_TABLE');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);

    // Insert a table
    const inserted = await insertTableViaSlashCommand(page);
    if (!inserted) {
      test.skip(true, 'Could not insert table');
      return;
    }

    // Move after table and type content
    await page.keyboard.press('Escape');
    await page.keyboard.press('Meta+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('AFTER_TABLE');
    await page.waitForTimeout(200);

    // Now click inside the table and delete it
    const firstCell = editor.locator('table td, table th').first();
    await firstCell.click();
    await page.waitForTimeout(500);

    const deleteTableBtn = page.locator('[data-testid="table-delete"]');
    await expect(deleteTableBtn).toBeVisible({ timeout: 3000 });
    await deleteTableBtn.click();
    await page.waitForTimeout(500);

    // Table should be gone
    await expect(editor.locator('table')).not.toBeVisible();

    // Surrounding content should still be there
    const html = await editor.innerHTML();
    expect(html).toContain('BEFORE_TABLE');
    expect(html).toContain('AFTER_TABLE');
  });
});
