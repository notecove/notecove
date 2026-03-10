/**
 * E2E tests for Task Multiselect (Step 10)
 *
 * Tests Cmd+Click selection, Shift+Click range selection, batch delete,
 * and batch move via context menu.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { clearMacOSSavedState } from './fixtures';

// Run tests serially to avoid Electron process conflicts
test.describe.configure({ mode: 'serial' });

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

test.beforeEach(async () => {
  clearMacOSSavedState();

  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-multiselect-'));
  console.log('[E2E Multiselect] Launching Electron with userData at:', testUserDataDir);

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
  await page.waitForLoadState('domcontentloaded');
  await page.waitForSelector('text=Folders', { timeout: 15000 });
  await page.waitForTimeout(1000);
}, 60000);

test.afterEach(async () => {
  try {
    if (electronApp) {
      await Promise.race([
        electronApp.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 10000)),
      ]).catch((err) => {
        console.error('[E2E Multiselect] Failed to close Electron app:', err);
      });
    }
  } catch (err) {
    console.error('[E2E Multiselect] Error during app cleanup:', err);
  }

  try {
    if (testUserDataDir) {
      rmSync(testUserDataDir, { recursive: true, force: true });
    }
  } catch (err) {
    console.error('[E2E Multiselect] Failed to clean up directory:', err);
  }

  clearMacOSSavedState();
});

// ============================================================================
// Helpers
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

async function createProject(
  sdId: string,
  name: string,
  slugPrefix: string
): Promise<{ id: string; slugPrefix: string }> {
  return page.evaluate(
    async ({ sdId, name, slugPrefix }) => {
      const api = window as unknown as {
        electronAPI: {
          project: {
            create: (input: {
              name: string;
              slugPrefix: string;
              sdId: string;
            }) => Promise<{ id: string; slugPrefix: string }>;
          };
        };
      };
      return api.electronAPI.project.create({ name, slugPrefix, sdId });
    },
    { sdId, name, slugPrefix }
  );
}

async function createTask(
  projectId: string,
  title: string
): Promise<{ id: string; title: string; projectSlugPrefix: string }> {
  return page.evaluate(
    async ({ projectId, title }) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: {
                projectId: string;
                title: string;
              }) => Promise<{ id: string; title: string; projectSlugPrefix: string }>;
            };
          };
        }
      ).electronAPI.task.create({ projectId, title });
    },
    { projectId, title }
  );
}

async function createFolder(
  sdId: string,
  name: string,
  parentId: string | null = null
): Promise<string> {
  return page.evaluate(
    async ({ sdId, name, parentId }) => {
      return (
        window as unknown as {
          electronAPI: {
            folder: {
              create: (sdId: string, parentId: string | null, name: string) => Promise<string>;
            };
          };
        }
      ).electronAPI.folder.create(sdId, parentId, name);
    },
    { sdId, name, parentId }
  );
}

// ============================================================================
// Cmd+Click Multiselect + Batch Delete
// ============================================================================

test.describe('Task Multiselect - Cmd+Click + Batch Delete', () => {
  test('should select multiple tasks with Cmd+Click and batch delete', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Multiselect Delete Project', 'msd');

    // Create 3 tasks
    const task1 = await createTask(project.id, 'Delete Task 1');
    await page.waitForTimeout(500);
    const task2 = await createTask(project.id, 'Delete Task 2');
    await page.waitForTimeout(500);
    const task3 = await createTask(project.id, 'Delete Task 3');

    await page.waitForTimeout(1000);

    // Show tasks only
    const tasksButton = page.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
      await page.waitForTimeout(500);
    }

    const middlePanel = page.locator('#middle-panel [data-testid="notes-list"]');

    // Wait for all 3 task cards
    await expect(middlePanel.locator(`[data-testid="task-card-${task1.id}"]`)).toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task2.id}"]`)).toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task3.id}"]`)).toBeVisible({
      timeout: 5000,
    });

    // Cmd+Click first task to start multi-select
    const card1 = middlePanel.locator(`[data-testid="task-card-${task1.id}"]`);
    const card2 = middlePanel.locator(`[data-testid="task-card-${task2.id}"]`);
    await card1.click({ modifiers: ['Meta'] });
    await page.waitForTimeout(300);

    // Cmd+Click second task to add to selection
    await card2.click({ modifiers: ['Meta'] });
    await page.waitForTimeout(500);

    // The selection badge should show "2 tasks selected"
    await expect(page.locator('text=2 tasks selected')).toBeVisible({ timeout: 5000 });

    // Right-click on one of the selected tasks for context menu
    await card1.click({ button: 'right' });
    await page.waitForTimeout(500);

    // Context menu should show "Delete 2 tasks" (batch text)
    const deleteOption = page.locator('[role="menuitem"]:has-text("Delete 2 tasks")');
    await expect(deleteOption).toBeVisible({ timeout: 3000 });

    // Pin option should be visible as batch action "Pin 2 tasks"
    const pinOption = page.locator('[role="menuitem"]:has-text("Pin 2 tasks")');
    await expect(pinOption).toBeVisible();

    // Click "Delete 2 tasks"
    await deleteOption.click();
    await page.waitForTimeout(500);

    // Confirmation dialog should appear
    const dialog = page.locator('text=Delete 2 Tasks?');
    await expect(dialog).toBeVisible({ timeout: 3000 });

    // Confirm deletion
    const confirmButton = page.locator('button:has-text("Delete")').last();
    await confirmButton.click();
    await page.waitForTimeout(1500);

    // The two deleted tasks should no longer be visible
    await expect(middlePanel.locator(`[data-testid="task-card-${task1.id}"]`)).not.toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task2.id}"]`)).not.toBeVisible({
      timeout: 5000,
    });

    // Third task should still be visible
    await expect(middlePanel.locator(`[data-testid="task-card-${task3.id}"]`)).toBeVisible({
      timeout: 5000,
    });

    // Selection badge should be gone
    await expect(page.locator('text=tasks selected')).not.toBeVisible();
  });
});

// ============================================================================
// Shift+Click Range Selection + Batch Move
// ============================================================================

test.describe('Task Multiselect - Shift+Click + Batch Move', () => {
  test('should range-select tasks with Shift+Click and batch move to folder', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Multiselect Move Project', 'msm');

    // Create a destination folder
    const folderId = await createFolder(sdId, 'Destination Folder');
    await page.waitForTimeout(500);

    // Create 3 tasks
    const task1 = await createTask(project.id, 'Move Task A');
    await page.waitForTimeout(500);
    const task2 = await createTask(project.id, 'Move Task B');
    await page.waitForTimeout(500);
    const task3 = await createTask(project.id, 'Move Task C');

    await page.waitForTimeout(1000);

    // Show tasks only
    const tasksButton = page.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
      await page.waitForTimeout(500);
    }

    const middlePanel = page.locator('#middle-panel [data-testid="notes-list"]');

    // Wait for all task cards
    await expect(middlePanel.locator(`[data-testid="task-card-${task1.id}"]`)).toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task2.id}"]`)).toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task3.id}"]`)).toBeVisible({
      timeout: 5000,
    });

    // Get all task cards in order
    const allCards = middlePanel.locator('[data-testid^="task-card-"]');
    const cardCount = await allCards.count();
    expect(cardCount).toBe(3);

    // Cmd+Click the first task to set the anchor
    await allCards.first().click({ modifiers: ['Meta'] });
    await page.waitForTimeout(300);

    // Shift+Click the last task to range-select all 3
    await allCards.last().click({ modifiers: ['Shift'] });
    await page.waitForTimeout(500);

    // The selection badge should show "3 tasks selected"
    await expect(page.locator('text=3 tasks selected')).toBeVisible({ timeout: 5000 });

    // Right-click on any selected task for batch move
    await allCards.first().click({ button: 'right' });
    await page.waitForTimeout(500);

    // Context menu should show batch move text
    const moveOption = page.locator('[role="menuitem"]:has-text("Move 3 tasks to folder")');
    await expect(moveOption).toBeVisible({ timeout: 3000 });

    // Click "Move 3 tasks to folder..."
    await moveOption.click();
    await page.waitForTimeout(500);

    // Move dialog should appear with title "Move 3 Tasks to Folder"
    const moveDialog = page.locator('[role="dialog"]', { hasText: 'Move 3 Tasks to Folder' });
    await expect(moveDialog).toBeVisible({ timeout: 3000 });
    // Wait for MUI dialog transition to complete
    await page.waitForTimeout(500);

    // Select the destination folder within the move dialog
    const folderLabel = moveDialog.locator('text=Destination Folder').first();
    await folderLabel.click({ force: true });
    await page.waitForTimeout(300);

    // Click Move button
    const moveButton = page.locator('button:has-text("Move")');
    await moveButton.click();
    await page.waitForTimeout(1500);

    // Tasks should no longer appear in "All Notes" folder since they moved to a specific folder
    // Navigate to the destination folder to verify they're there
    const folderNode = page.locator('text=Destination Folder').first();
    await folderNode.click();
    await page.waitForTimeout(1000);

    // All 3 tasks should be visible in the destination folder
    await expect(middlePanel.locator(`[data-testid="task-card-${task1.id}"]`)).toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task2.id}"]`)).toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task3.id}"]`)).toBeVisible({
      timeout: 5000,
    });
  });
});
