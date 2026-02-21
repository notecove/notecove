/**
 * E2E tests for Project Settings editing
 *
 * Tests for:
 * - Adding/editing/deleting/reordering workflow states
 * - Adding/editing/deleting/reordering task types
 * - Editing project description
 *
 * These tests verify that UI updates immediately after edits
 * (regression tests for the CRDT→SQLite sync race condition).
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
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-projsettings-'));
  console.log('[E2E ProjectSettings] Launching with userData at:', testUserDataDir);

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
    console.error('[E2E ProjectSettings] Error closing app:', err);
  }

  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E ProjectSettings] Failed to clean up:', err);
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

/** Open Settings dialog and navigate to the Projects tab */
async function openProjectsTab(): Promise<void> {
  const isMac = process.platform === 'darwin';
  const modifier = isMac ? 'Meta' : 'Control';
  await page.keyboard.press(`${modifier}+Comma`);

  const settingsDialog = page.locator('[role="dialog"]', { hasText: 'Settings' });
  await expect(settingsDialog).toBeVisible({ timeout: 5000 });

  // Click Projects tab
  await settingsDialog.locator('button[role="tab"]', { hasText: 'Projects' }).click();
  await page.waitForTimeout(500);
}

/** Click the settings gear icon for a project by name */
async function openProjectSettings(projectName: string): Promise<void> {
  const projectRow = page.locator('li', { hasText: projectName });
  await expect(projectRow).toBeVisible({ timeout: 5000 });
  const settingsButton = projectRow.locator('[aria-label="settings"]');
  await settingsButton.click();
  await page.waitForTimeout(500);
}

/**
 * Get the innermost dialog (the one most recently opened).
 * MUI nests dialogs, so when Add State dialog opens on top of Settings dialog,
 * we want the last one in the DOM.
 */
function getInnermostDialog(): ReturnType<Page['locator']> {
  return page.locator('[role="dialog"]').last();
}

/**
 * In a state/type list item, the icon buttons are in order:
 * [0] Move Up, [1] Move Down, [2] Edit, [3] Delete
 * This helper clicks the Nth button in the given list item.
 */
async function clickListItemButton(
  listItem: ReturnType<Page['locator']>,
  index: number
): Promise<void> {
  const buttons = listItem
    .locator('button[class*="IconButton"], button[class*="iconButton"], button svg')
    .locator('..');
  // MUI renders IconButton as <button> with an SVG child. Let's just get all buttons in the item.
  const allButtons = listItem.locator('button');
  await allButtons.nth(index).click();
}

// ============================================================================
// State Configuration Tests
// ============================================================================

test.describe('State Configuration', () => {
  test('adding a state shows it in the list immediately', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'State Add Test', 'STAD');

    await openProjectsTab();
    await openProjectSettings('State Add Test');

    // Should see the default states
    await expect(page.locator('text=To Do').first()).toBeVisible({ timeout: 5000 });

    // Click "Add State" button
    const addButton = page.locator('button', { hasText: 'Add State' });
    await addButton.click();
    await page.waitForTimeout(300);

    // Fill in the state name in the innermost dialog
    const dialog = getInnermostDialog();
    await expect(dialog.locator('text=Add State')).toBeVisible({ timeout: 5000 });

    const nameInput = dialog.locator('input[type="text"]').first();
    await nameInput.fill('In Review');

    // Save
    await dialog.locator('button', { hasText: 'Save' }).click();
    await page.waitForTimeout(1000);

    // The new state should appear in the list immediately
    await expect(page.locator('text=In Review').first()).toBeVisible({ timeout: 5000 });
  });

  test('editing a state name shows the change immediately', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'State Edit Test', 'STED');

    await openProjectsTab();
    await openProjectSettings('State Edit Test');

    // Wait for states to load
    await expect(page.locator('text=Doing').first()).toBeVisible({ timeout: 5000 });

    // Find the "Doing" list item. States are in a <ul> with <li> items.
    // Each li has 4 buttons: up, down, edit, delete. Edit is the 3rd (index 2).
    const doingItem = page.locator('li', { hasText: 'Doing' }).first();
    await clickListItemButton(doingItem, 2); // Edit button
    await page.waitForTimeout(300);

    // Change the name in the innermost dialog
    const dialog = getInnermostDialog();
    await expect(dialog.locator('text=Edit State')).toBeVisible({ timeout: 5000 });
    const nameInput = dialog.locator('input[type="text"]').first();
    await nameInput.clear();
    await nameInput.fill('In Progress');

    // Save
    await dialog.locator('button', { hasText: 'Save' }).click();
    await page.waitForTimeout(1000);

    // The renamed state should appear immediately
    await expect(page.locator('text=In Progress').first()).toBeVisible({ timeout: 5000 });
  });

  test('reordering states updates the list immediately', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'State Reorder Test', 'STRO');

    await openProjectsTab();
    await openProjectSettings('State Reorder Test');

    // Wait for states to load
    await expect(page.locator('text=To Do').first()).toBeVisible({ timeout: 5000 });

    // Get all state list items that have the move up/down buttons
    // The states section has a <ul> containing <li> items with icon buttons
    const addStateBtn = page.locator('button', { hasText: 'Add State' });
    await expect(addStateBtn).toBeVisible({ timeout: 5000 });

    // Find the <ul> that precedes the "Add State" button (states list)
    // Each li has buttons: up, down, edit, delete. Down is index 1.
    const firstItem = page.locator('li', { hasText: 'To Do' }).first();
    const firstStateBefore = await firstItem.textContent();
    expect(firstStateBefore).toContain('To Do');

    // Click the down button (index 1) on "To Do" to move it down
    await clickListItemButton(firstItem, 1); // Move down button
    await page.waitForTimeout(1000);

    // After reorder, verify by checking via API that order changed
    const projectId = await page.evaluate(async () => {
      const api = window as unknown as {
        electronAPI: {
          project: { list: (includeDeleted: boolean) => Promise<Array<{ id: string }>> };
        };
      };
      const projects = await api.electronAPI.project.list(false);
      return projects[0]?.id;
    });

    const states = await page.evaluate(async (pid: string) => {
      const api = window as unknown as {
        electronAPI: {
          project: {
            getStates: (id: string) => Promise<Array<{ name: string; order: number }>>;
          };
        };
      };
      return api.electronAPI.project.getStates(pid);
    }, projectId);

    const sorted = [...states].sort((a, b) => a.order - b.order);
    // After moving "To Do" down, "Doing" should be first
    expect(sorted[0]?.name).toBe('Doing');
    expect(sorted[1]?.name).toBe('To Do');
  });

  test('deleting a state removes it from the list immediately', async () => {
    const sdId = await getSdId();
    const projectId = await createProject(sdId, 'State Delete Test', 'STDL');

    // Add a fourth state so we can delete one
    await page.evaluate(
      async ({ projectId }) => {
        const api = window as unknown as {
          electronAPI: {
            project: {
              addState: (
                projectId: string,
                state: { id: string; name: string; color: string; isTerminal: boolean }
              ) => Promise<void>;
            };
          };
        };
        await api.electronAPI.project.addState(projectId, {
          id: 'extra-state',
          name: 'Extra State',
          color: '#EC4899',
          isTerminal: false,
        });
      },
      { projectId }
    );

    await openProjectsTab();
    await openProjectSettings('State Delete Test');

    // Wait for the extra state to appear
    await expect(page.locator('text=Extra State').first()).toBeVisible({ timeout: 5000 });

    // Find Extra State's delete button (index 3)
    const extraItem = page.locator('li', { hasText: 'Extra State' }).first();
    await clickListItemButton(extraItem, 3); // Delete button
    await page.waitForTimeout(300);

    // Confirm deletion in the innermost dialog
    const confirmDialog = getInnermostDialog();
    await expect(confirmDialog.locator('text=Delete State?')).toBeVisible({ timeout: 5000 });
    await confirmDialog.locator('button', { hasText: 'Delete' }).click();
    await page.waitForTimeout(1000);

    // Extra State should be gone
    await expect(page.locator('text=Extra State')).not.toBeVisible({ timeout: 5000 });
  });
});

// ============================================================================
// Type Configuration Tests
// ============================================================================

test.describe('Type Configuration', () => {
  test('adding a type shows it in the list immediately', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Type Add Test', 'TYAD');

    await openProjectsTab();
    await openProjectSettings('Type Add Test');

    // Click "Add Type" button
    const addButton = page.locator('button', { hasText: 'Add Type' });
    await expect(addButton).toBeVisible({ timeout: 5000 });
    await addButton.click();
    await page.waitForTimeout(300);

    // Fill in the type name in the innermost dialog
    const dialog = getInnermostDialog();
    await expect(dialog.locator('text=Add Type')).toBeVisible({ timeout: 5000 });

    const nameInput = dialog.locator('input[type="text"]').first();
    await nameInput.fill('Enhancement');

    // Save
    await dialog.locator('button', { hasText: 'Save' }).click();
    await page.waitForTimeout(1000);

    // The new type should appear in the list immediately
    await expect(page.locator('text=Enhancement').first()).toBeVisible({ timeout: 5000 });
  });

  test('editing a type name shows the change immediately', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Type Edit Test', 'TYED');

    await openProjectsTab();
    await openProjectSettings('Type Edit Test');

    // Wait for Bug type to load
    const addTypeBtn = page.locator('button', { hasText: 'Add Type' });
    await expect(addTypeBtn).toBeVisible({ timeout: 5000 });

    const bugItem = page.locator('li', { hasText: 'Bug' }).first();
    await expect(bugItem).toBeVisible({ timeout: 5000 });

    // Click Edit button (index 2: up, down, edit, delete)
    await clickListItemButton(bugItem, 2);
    await page.waitForTimeout(300);

    // Change the name in the innermost dialog
    const dialog = getInnermostDialog();
    await expect(dialog.locator('text=Edit Type')).toBeVisible({ timeout: 5000 });
    const nameInput = dialog.locator('input[type="text"]').first();
    await nameInput.clear();
    await nameInput.fill('Defect');

    // Save
    await dialog.locator('button', { hasText: 'Save' }).click();
    await page.waitForTimeout(1000);

    // The renamed type should appear immediately
    await expect(page.locator('text=Defect').first()).toBeVisible({ timeout: 5000 });
  });

  test('deleting a type removes it from the list immediately', async () => {
    const sdId = await getSdId();
    const projectId = await createProject(sdId, 'Type Delete Test', 'TYDL');

    // Add an extra type so we can delete one
    await page.evaluate(
      async ({ projectId }) => {
        const api = window as unknown as {
          electronAPI: {
            project: {
              addType: (
                projectId: string,
                type: { id: string; name: string; icon: string }
              ) => Promise<void>;
            };
          };
        };
        await api.electronAPI.project.addType(projectId, {
          id: 'extra-type',
          name: 'Temporary',
          icon: 'config',
        });
      },
      { projectId }
    );

    await openProjectsTab();
    await openProjectSettings('Type Delete Test');

    // Wait for the extra type to appear
    await expect(page.locator('text=Temporary').first()).toBeVisible({ timeout: 5000 });

    // Find Temporary type's delete button (index 3)
    const extraItem = page.locator('li', { hasText: 'Temporary' }).first();
    await clickListItemButton(extraItem, 3);
    await page.waitForTimeout(300);

    // Confirm deletion in the innermost dialog
    const confirmDialog = getInnermostDialog();
    await expect(confirmDialog.locator('text=Delete Type?')).toBeVisible({ timeout: 5000 });
    await confirmDialog.locator('button', { hasText: 'Delete' }).click();
    await page.waitForTimeout(1000);

    // Temporary type should be gone
    await expect(page.locator('text=Temporary')).not.toBeVisible({ timeout: 5000 });
  });
});

// ============================================================================
// Project Description Test
// ============================================================================

test.describe('Project Description', () => {
  test('editing project description persists the change', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Desc Test', 'DESC');

    await openProjectsTab();
    await openProjectSettings('Desc Test');

    // Find description field (multiline text field)
    const descField = page.locator('textarea').first();
    await expect(descField).toBeVisible({ timeout: 5000 });

    // Type a description
    await descField.fill('This is my test project description');

    // Click Save Changes button
    const saveButton = page.locator('button', { hasText: 'Save Changes' });
    await saveButton.click();
    await page.waitForTimeout(500);

    // Navigate away and back to verify persistence
    const backButton = page.locator('button', { hasText: /back/i }).first();
    if (await backButton.isVisible()) {
      await backButton.click();
      await page.waitForTimeout(500);

      // Re-open the project settings
      await openProjectSettings('Desc Test');

      // Description should still be there
      const descFieldAgain = page.locator('textarea').first();
      await expect(descFieldAgain).toHaveValue('This is my test project description');
    }
  });
});
