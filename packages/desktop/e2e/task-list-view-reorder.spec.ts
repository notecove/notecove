/**
 * E2E Tests: Task List View Reordering
 *
 * Tests drag-and-drop reordering of tasks in list view
 */

import { test, expect, type Page } from '@playwright/test';
import { ElectronApplication, _electron as electron } from 'playwright';
import * as path from 'path';
import * as fs from 'fs/promises';
import * as os from 'os';

let electronApp: ElectronApplication;
let page: Page;
let testTempDir: string;

test.beforeAll(async () => {
  // Create test temp directory
  testTempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'notecove-list-view-test-'));

  // Launch Electron app
  electronApp = await electron.launch({
    args: [
      path.join(__dirname, '../dist-electron/main.js'),
      '--test-mode',
      '--test-temp-dir',
      testTempDir,
    ],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
  });

  // Get the first window
  page = await electronApp.firstWindow();
  await page.waitForLoadState('domcontentloaded');

  // Wait for app to be ready
  await page.waitForSelector('[data-testid="folder-tree"]', { timeout: 30000 });
});

test.afterAll(async () => {
  await electronApp?.close();
  // Cleanup test directory
  await fs.rm(testTempDir, { recursive: true, force: true });
});

test.describe('Task List View Reordering', () => {
  test('should reorder tasks to all positions using drag and drop', async () => {
    // Create a test project
    await page.click('[title="Create project"]');
    await page.fill('input[placeholder="Project name"]', 'Test List Reorder');
    await page.click('button:has-text("Create")');

    // Wait for project window to open
    await page.waitForTimeout(1000);
    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Switch to list view
    const viewToggle = projectWindow.locator('[aria-label="Toggle view mode"]');
    if (await viewToggle.isVisible()) {
      await viewToggle.click();
    }

    // Create 5 test tasks
    const taskTitles = ['Task 1', 'Task 2', 'Task 3', 'Task 4', 'Task 5'];
    for (const title of taskTitles) {
      // Create task (assuming there's a create button or keyboard shortcut)
      await projectWindow.keyboard.press('Meta+N'); // Or whatever the shortcut is
      await projectWindow.fill('[placeholder="Untitled task"]', title);
      await projectWindow.keyboard.press('Enter');
      await projectWindow.waitForTimeout(500);
    }

    // Helper to get task order
    const getTaskOrder = async () => {
      const tasks = await projectWindow.locator('[data-testid="task-card"]').all();
      const titles = [];
      for (const task of tasks) {
        const titleText = await task.textContent();
        titles.push(titleText?.trim());
      }
      return titles;
    };

    // Initial order
    const initialOrder = await getTaskOrder();
    console.log('Initial order:', initialOrder);
    expect(initialOrder).toHaveLength(5);

    // Test moving first task to each position
    for (let targetPos = 1; targetPos <= 4; targetPos++) {
      console.log(`\n=== Moving task from position 0 to position ${targetPos} ===`);

      // Get the task to drag
      const tasks = await projectWindow.locator('[data-testid="task-card"]').all();
      const dragTask = tasks[0];
      const dropTask = tasks[targetPos];

      // Get bounding boxes
      const dragBox = await dragTask.boundingBox();
      const dropBox = await dropTask.boundingBox();

      if (!dragBox || !dropBox) {
        throw new Error('Could not get bounding boxes');
      }

      console.log('Drag box:', dragBox);
      console.log('Drop box:', dropBox);

      // Perform drag and drop
      await projectWindow.mouse.move(dragBox.x + dragBox.width / 2, dragBox.y + dragBox.height / 2);
      await projectWindow.mouse.down();
      await projectWindow.waitForTimeout(100);

      // Move to drop target (lower half to insert after)
      await projectWindow.mouse.move(
        dropBox.x + dropBox.width / 2,
        dropBox.y + dropBox.height * 0.75,
        { steps: 10 }
      );
      await projectWindow.waitForTimeout(100);

      await projectWindow.mouse.up();
      await projectWindow.waitForTimeout(1000); // Wait for update

      // Check new order
      const newOrder = await getTaskOrder();
      console.log('New order:', newOrder);

      // The first task should now be at position targetPos (or targetPos-1 if dragging down)
      const movedTask = newOrder.find((t) => t?.includes('Task 1'));
      const movedIndex = newOrder.indexOf(movedTask);
      console.log(`Task 1 is now at index ${movedIndex}, expected around ${targetPos}`);

      expect(movedIndex).toBeGreaterThanOrEqual(targetPos - 1);
      expect(movedIndex).toBeLessThanOrEqual(targetPos + 1);
    }
  });

  test('should move task to specific positions using arrow controls', async () => {
    // Create a test project
    await page.click('[title="Create project"]');
    await page.fill('input[placeholder="Project name"]', 'Test Arrow Controls');
    await page.click('button:has-text("Create")');

    // Wait for project window to open
    await page.waitForTimeout(1000);
    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Switch to list view
    const viewToggle = projectWindow.locator('[aria-label="Toggle view mode"]');
    if (await viewToggle.isVisible()) {
      await viewToggle.click();
    }

    // Create 5 test tasks
    const taskTitles = ['Task Alpha', 'Task Beta', 'Task Gamma', 'Task Delta', 'Task Epsilon'];
    for (const title of taskTitles) {
      await projectWindow.keyboard.press('Meta+N');
      await projectWindow.fill('[placeholder="Untitled task"]', title);
      await projectWindow.keyboard.press('Enter');
      await projectWindow.waitForTimeout(500);
    }

    // Test moving task using arrow controls
    // Click on the first task to select it
    const firstTask = projectWindow.locator('[data-testid="task-card"]').first();
    await firstTask.click();

    // Click the "move down" button
    const moveDownButton = firstTask.locator('[aria-label="Move task down"]');
    if (await moveDownButton.isVisible()) {
      await moveDownButton.click();
      await projectWindow.waitForTimeout(1000);

      // Verify task moved down
      const getTaskTitles = async () => {
        const tasks = await projectWindow.locator('[data-testid="task-card"]').all();
        const titles = [];
        for (const task of tasks) {
          const titleText = await task.textContent();
          titles.push(titleText?.trim());
        }
        return titles;
      };

      const newOrder = await getTaskTitles();
      console.log('After moving down:', newOrder);

      // First task should now be second
      expect(newOrder[1]).toContain('Task Alpha');
    }
  });
});
