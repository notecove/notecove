/**
 * E2E Tests: Project Window Lifecycle
 *
 * Tests project window opening, focusing, persistence, and multi-window behavior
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
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-project-window-'));
  console.log('[E2E Project Window] Launching Electron with userData at:', testUserDataDir);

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
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
  } catch (error) {
    console.error('[E2E Project Window] Error closing Electron:', error);
  }

  // Cleanup test directory
  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch (error) {
    console.error('[E2E Project Window] Error cleaning up test directory:', error);
  }
});

test.describe('Project Window Lifecycle', () => {
  test('should open a project window when clicking a project', async () => {
    // Create a test project
    await page.click('[title="Create project"]');
    await page.fill('input[placeholder="Project name"]', 'Test Project 1');
    await page.click('button:has-text("Create")');

    // Wait for project window to open
    await page.waitForTimeout(1000);

    // Verify a new window was created
    const windows = electronApp.windows();
    expect(windows.length).toBe(2); // Main window + project window

    // Get the project window
    const projectWindow = windows[1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Verify the project window is showing the project
    const projectHeader = await projectWindow.locator('[data-testid="project-window-header"]');
    await expect(projectHeader).toBeVisible();

    // Close project window
    await projectWindow.close();
  });

  test('should focus existing window when clicking same project again', async () => {
    // Create a test project
    await page.click('[title="Create project"]');
    await page.fill('input[placeholder="Project name"]', 'Test Focus Project');
    await page.click('button:has-text("Create")');

    // Wait for project window to open
    await page.waitForTimeout(1000);

    const windowsAfterFirstClick = electronApp.windows();
    const initialWindowCount = windowsAfterFirstClick.length;

    // Click the same project again
    const projectItem = page
      .locator('[data-testid="project-item"]')
      .filter({ hasText: 'Test Focus Project' });
    await projectItem.click();
    await page.waitForTimeout(500);

    // Verify no new window was created
    const windowsAfterSecondClick = electronApp.windows();
    expect(windowsAfterSecondClick.length).toBe(initialWindowCount);

    // Close project window
    const projectWindow = windowsAfterFirstClick[windowsAfterFirstClick.length - 1];
    await projectWindow.close();
  });

  test('should allow multiple project windows to be open simultaneously', async () => {
    const initialWindows = electronApp.windows();
    const initialCount = initialWindows.length;

    // Create first project
    await page.click('[title="Create project"]');
    await page.fill('input[placeholder="Project name"]', 'Multi Window Project 1');
    await page.click('button:has-text("Create")');
    await page.waitForTimeout(1000);

    // Create second project
    await page.click('[title="Create project"]');
    await page.fill('input[placeholder="Project name"]', 'Multi Window Project 2');
    await page.click('button:has-text("Create")');
    await page.waitForTimeout(1000);

    // Create third project
    await page.click('[title="Create project"]');
    await page.fill('input[placeholder="Project name"]', 'Multi Window Project 3');
    await page.click('button:has-text("Create")');
    await page.waitForTimeout(1000);

    // Verify we have 4 windows: main + 3 project windows
    const windows = electronApp.windows();
    expect(windows.length).toBe(initialCount + 3);

    // Close all project windows
    for (let i = initialCount; i < windows.length; i++) {
      await windows[i].close();
    }
  });

  test('should select task and show detail panel in right pane', async () => {
    // Create a test project
    await page.click('[title="Create project"]');
    await page.fill('input[placeholder="Project name"]', 'Test Task Selection');
    await page.click('button:has-text("Create")');

    // Wait for project window to open
    await page.waitForTimeout(1000);
    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Create a task
    await projectWindow.keyboard.press('Meta+N');
    await projectWindow.fill('[placeholder="Untitled task"]', 'Test Task Detail');
    await projectWindow.keyboard.press('Enter');
    await projectWindow.waitForTimeout(1000);

    // Click on the task
    const taskCard = projectWindow.locator('[data-testid="task-card"]').first();
    await taskCard.click();
    await projectWindow.waitForTimeout(500);

    // Verify task detail panel is visible in right pane
    const taskDetailPanel = projectWindow.locator('[data-testid="task-detail-panel"]');
    await expect(taskDetailPanel).toBeVisible();

    // Verify the task title is shown in detail panel
    const detailTitle = taskDetailPanel.locator('text=Test Task Detail');
    await expect(detailTitle).toBeVisible();

    // Close project window
    await projectWindow.close();
  });

  test('should toggle between Kanban and List view modes', async () => {
    // Create a test project
    await page.click('[title="Create project"]');
    await page.fill('input[placeholder="Project name"]', 'Test View Toggle');
    await page.click('button:has-text("Create")');

    // Wait for project window to open
    await page.waitForTimeout(1000);
    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Find and click the view toggle button
    const viewToggle = projectWindow.locator('[aria-label="Toggle view mode"]');
    await expect(viewToggle).toBeVisible();

    // Should start in Kanban view
    const kanbanView = projectWindow.locator('[data-testid="kanban-board"]');
    await expect(kanbanView).toBeVisible();

    // Toggle to list view
    await viewToggle.click();
    await projectWindow.waitForTimeout(500);

    // List view should now be visible
    const listView = projectWindow.locator('[data-testid="task-list-view"]');
    await expect(listView).toBeVisible();

    // Kanban view should be hidden
    await expect(kanbanView).not.toBeVisible();

    // Toggle back to Kanban
    await viewToggle.click();
    await projectWindow.waitForTimeout(500);

    // Kanban view should be visible again
    await expect(kanbanView).toBeVisible();
    await expect(listView).not.toBeVisible();

    // Close project window
    await projectWindow.close();
  });
});

test.describe('Project Window Persistence', () => {
  // TODO: These tests require app restart functionality that needs special handling
  // Skipping for now - can be added later with proper restart infrastructure
  test.skip('should restore window position and size across app restart', async () => {
    // Create a test project
    await page.click('[title="Create project"]');
    await page.fill('input[placeholder="Project name"]', 'Test Window Persistence');
    await page.click('button:has-text("Create")');

    // Wait for project window to open
    await page.waitForTimeout(1000);
    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Get initial window bounds
    const initialBounds = await projectWindow.evaluate(() => ({
      x: window.screenX,
      y: window.screenY,
      width: window.outerWidth,
      height: window.outerHeight,
    }));

    // Resize and move the window
    await projectWindow.setViewportSize({ width: 1000, height: 700 });
    await projectWindow.waitForTimeout(500);

    // Get new bounds after resize
    const resizedBounds = await projectWindow.evaluate(() => ({
      x: window.screenX,
      y: window.screenY,
      width: window.outerWidth,
      height: window.outerHeight,
    }));

    // Verify the window was resized
    expect(resizedBounds.width).toBeLessThan(initialBounds.width);

    // Close the app
    await electronApp.close();
    await page.waitForTimeout(1000);

    // Relaunch the app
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

    // Get the main window
    page = await electronApp.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await page.waitForSelector('[data-testid="folder-tree"]', { timeout: 30000 });

    // Wait for windows to restore
    await page.waitForTimeout(2000);

    // Check if project window was restored
    const restoredWindows = electronApp.windows();

    // Should have main window + restored project window
    expect(restoredWindows.length).toBeGreaterThanOrEqual(2);

    // Find the project window (not the main window)
    let restoredProjectWindow: Page | undefined;
    for (const win of restoredWindows) {
      const url = win.url();
      if (url.includes('projectWindow=')) {
        restoredProjectWindow = win;
        break;
      }
    }

    // Verify project window was restored
    expect(restoredProjectWindow).toBeDefined();

    if (restoredProjectWindow) {
      // Verify the window size was persisted (within reasonable margin)
      const restoredBounds = await restoredProjectWindow.evaluate(() => ({
        width: window.outerWidth,
        height: window.outerHeight,
      }));

      expect(Math.abs(restoredBounds.width - resizedBounds.width)).toBeLessThan(50);
      expect(Math.abs(restoredBounds.height - resizedBounds.height)).toBeLessThan(50);
    }
  });

  test.skip('should restore view mode preference across app restart', async () => {
    // Create a test project
    await page.click('[title="Create project"]');
    await page.fill('input[placeholder="Project name"]', 'Test View Mode Persistence');
    await page.click('button:has-text("Create")');

    // Wait for project window to open
    await page.waitForTimeout(1000);
    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Toggle to list view
    const viewToggle = projectWindow.locator('[aria-label="Toggle view mode"]');
    await viewToggle.click();
    await projectWindow.waitForTimeout(1000);

    // Verify list view is showing
    const listView = projectWindow.locator('[data-testid="task-list-view"]');
    await expect(listView).toBeVisible();

    // Close the app
    await electronApp.close();
    await page.waitForTimeout(1000);

    // Relaunch the app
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

    // Get the main window
    page = await electronApp.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    await page.waitForSelector('[data-testid="folder-tree"]', { timeout: 30000 });

    // Wait for windows to restore
    await page.waitForTimeout(2000);

    // Find the restored project window
    const restoredWindows = electronApp.windows();
    let restoredProjectWindow: Page | undefined;
    for (const win of restoredWindows) {
      const url = win.url();
      if (url.includes('projectWindow=')) {
        restoredProjectWindow = win;
        break;
      }
    }

    expect(restoredProjectWindow).toBeDefined();

    if (restoredProjectWindow) {
      await restoredProjectWindow.waitForLoadState('domcontentloaded');
      await restoredProjectWindow.waitForTimeout(1000);

      // Verify list view is still showing (view mode was persisted)
      const restoredListView = restoredProjectWindow.locator('[data-testid="task-list-view"]');
      await expect(restoredListView).toBeVisible();
    }
  });
});
