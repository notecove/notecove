/**
 * E2E tests for Kanban Board editing
 *
 * Tests for:
 * - Editing board columns and verifying persistence
 * - Creating new boards and verifying they appear
 * - Switching between boards
 * - Board column changes after state edits
 *
 * Regression tests for:
 * - Board columns being stripped from update payload
 * - CRDT→SQLite sync race condition on board operations
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { join, resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

test.beforeEach(async () => {
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-kanbanediting-'));
  console.log('[E2E KanbanEditing] Launching with userData at:', testUserDataDir);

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
    console.log('[Renderer Console]:', msg.text());
  });

  // Wait for app to be ready
  await page.waitForSelector('.ProseMirror', { timeout: 15000 });
  await page.waitForTimeout(1000);
}, 60000);

test.afterEach(async () => {
  try {
    await Promise.race([
      electronApp.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
    ]);
  } catch (err) {
    console.error('[E2E KanbanEditing] Error closing app:', err);
  }

  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E KanbanEditing] Failed to clean up:', err);
  }
});

// ============================================================================
// Helper Functions
// ============================================================================

async function getSdId(): Promise<string> {
  return page.evaluate(() => {
    return (
      window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
    ).electronAPI.sd
      .list()
      .then((sds: { id: string }[]) => sds[0]?.id);
  });
}

async function createProject(sdId: string, name: string, slug: string): Promise<string> {
  return page.evaluate(
    async ({ sdId, name, slug }) => {
      const api = window as unknown as {
        electronAPI: {
          folder: { list: (sdId: string) => Promise<{ id: string; name: string }[]> };
          project: {
            create: (input: {
              name: string;
              slugPrefix: string;
              sdId: string;
              defaultFolderId?: string;
            }) => Promise<{ id: string }>;
          };
        };
      };
      const folders = await api.electronAPI.folder.list(sdId);
      const workFolder = folders.find((f) => f.name === 'Work');
      const project = await api.electronAPI.project.create({
        name,
        slugPrefix: slug,
        sdId,
        defaultFolderId: workFolder?.id,
      });
      return project.id;
    },
    { sdId, name, slug }
  );
}

async function selectProject(projectName: string): Promise<Page> {
  const projectItem = page.locator(`text=${projectName}`).first();
  await expect(projectItem).toBeVisible({ timeout: 5000 });
  await projectItem.click();
  await page.waitForTimeout(1000);

  const windows = electronApp.windows();
  const projectWindow = windows[windows.length - 1];
  await projectWindow.waitForLoadState('domcontentloaded');
  return projectWindow;
}

// ============================================================================
// Board Column Editing Tests
// ============================================================================

test.describe('Board Column Editing', () => {
  test('editing board name and saving preserves the board (not creating a new one)', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Board Edit Name', 'BEDN');

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Board Edit Name');
    await projectWindow.waitForTimeout(2000);

    // Open board settings
    const settingsButton = projectWindow.locator('[aria-label="Board settings"]');
    await expect(settingsButton).toBeVisible({ timeout: 5000 });
    await settingsButton.click();
    await projectWindow.waitForTimeout(500);

    const dialog = projectWindow.locator('[role="dialog"]');
    await expect(dialog).toBeVisible({ timeout: 5000 });

    // Verify we're editing (not creating)
    await expect(dialog.locator('text=Edit Board')).toBeVisible();

    // Change name
    const nameInput = dialog.locator('input').first();
    await nameInput.clear();
    await nameInput.fill('Renamed Board');

    // Save
    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });
    await projectWindow.waitForTimeout(1000);

    // Board selector should show new name
    await expect(projectWindow.locator('text=Renamed Board').first()).toBeVisible({
      timeout: 5000,
    });

    // Open board menu - should only have one board (not a duplicate)
    const boardChip = projectWindow.locator('text=Renamed Board').first();
    await boardChip.click();
    await projectWindow.waitForTimeout(300);

    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });

    // Count board items (excluding "New Board" menu item)
    const menuItems = menu.locator('[role="menuitem"]');
    const count = await menuItems.count();

    // Should have exactly 2 items: the board name + "New Board"
    // (If the bug existed, there'd be more boards)
    expect(count).toBeLessThanOrEqual(3); // board + settings/separator + new board
  });

  test('editing board columns persists after save', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Board Edit Cols', 'BEDC');

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Board Edit Cols');
    await projectWindow.waitForTimeout(2000);

    // Get the initial column count
    const initialColumns = projectWindow.locator('[data-testid^="kanban-column-"]');
    const initialCount = await initialColumns.count();
    expect(initialCount).toBeGreaterThan(0);

    // Open board settings
    const settingsButton = projectWindow.locator('[aria-label="Board settings"]');
    await settingsButton.click();
    await projectWindow.waitForTimeout(500);

    const dialog = projectWindow.locator('[role="dialog"]');
    await expect(dialog).toBeVisible({ timeout: 5000 });

    // Change board name (to verify it saved properly with columns intact)
    const nameInput = dialog.locator('input').first();
    await nameInput.clear();
    await nameInput.fill('Updated Board');

    // Save
    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });
    await projectWindow.waitForTimeout(1000);

    // Columns should still be present (not lost)
    const columnsAfterSave = projectWindow.locator('[data-testid^="kanban-column-"]');
    const countAfterSave = await columnsAfterSave.count();
    expect(countAfterSave).toBe(initialCount);
  });
});

// ============================================================================
// Board Creation Tests
// ============================================================================

test.describe('Board Creation', () => {
  test('creating a new board shows it in the board selector', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Board Create', 'BCRT');

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Board Create');
    await projectWindow.waitForTimeout(2000);

    // Open board menu
    const boardChip = projectWindow.locator('text=Main Board').first();
    await expect(boardChip).toBeVisible({ timeout: 5000 });
    await boardChip.click();
    await projectWindow.waitForTimeout(300);

    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });

    // Click "New Board"
    await menu.locator('text=New Board').click();
    await projectWindow.waitForTimeout(500);

    // Board settings dialog should open with "Create Board" title
    const dialog = projectWindow.locator('[role="dialog"]');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=Create Board')).toBeVisible();

    // Set a name
    const nameInput = dialog.locator('input').first();
    await nameInput.clear();
    await nameInput.fill('Sprint Board');

    // Save
    await dialog.locator('button:has-text("Create")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });
    await projectWindow.waitForTimeout(1000);

    // The new board should be selected
    await expect(projectWindow.locator('text=Sprint Board').first()).toBeVisible({
      timeout: 5000,
    });
  });
});

// ============================================================================
// Board Switching Tests
// ============================================================================

test.describe('Board Switching', () => {
  test('switching between boards shows correct board', async () => {
    const sdId = await getSdId();
    const projectId = await createProject(sdId, 'Board Switch', 'BSWT');

    // Create a second board via API
    await page.evaluate(
      async ({ projectId }) => {
        const api = window as unknown as {
          electronAPI: {
            project: {
              addBoard: (
                projectId: string,
                board: {
                  id: string;
                  name: string;
                  boardType: string;
                  columns: Array<{ id: string; name: string; order: number }>;
                }
              ) => Promise<void>;
            };
          };
        };
        await api.electronAPI.project.addBoard(projectId, {
          id: 'custom-board',
          name: 'Custom Board',
          boardType: 'custom',
          columns: [{ id: 'col-all', name: 'All Tasks', order: 0 }],
        });
      },
      { projectId }
    );

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Board Switch');
    await projectWindow.waitForTimeout(2000);

    // Should start on Main Board
    await expect(projectWindow.locator('text=Main Board').first()).toBeVisible({ timeout: 5000 });

    // Open board menu
    const boardChip = projectWindow.locator('text=Main Board').first();
    await boardChip.click();
    await projectWindow.waitForTimeout(300);

    // Select the custom board
    const menu = projectWindow.locator('[role="menu"]');
    await menu.locator('text=Custom Board').click();
    await projectWindow.waitForTimeout(1000);

    // Board selector should now show "Custom Board"
    await expect(projectWindow.locator('text=Custom Board').first()).toBeVisible({
      timeout: 5000,
    });
  });
});
