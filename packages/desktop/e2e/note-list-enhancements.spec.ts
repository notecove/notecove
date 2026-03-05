/**
 * E2E Tests for Note List Enhancements
 *
 * Tests:
 * 1. Folder rename → chip update (in regular and smart folder views)
 * 2. Intermixed notes and tasks in folder lists
 * 3. Smart folder controls (All/Notes/Tasks, sort, date filter, search, Cmd+Shift+F)
 */

import { test, expect } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';

// ── Helpers ──────────────────────────────────────────────────────────

/** Create a folder via IPC and return its ID */
async function createFolder(
  page: import('@playwright/test').Page,
  sdId: string,
  name: string,
  parentId: string | null = null
): Promise<string> {
  return page.evaluate(
    async ({ sdId, name, parentId }) => {
      return window.electronAPI.folder.create(sdId, parentId, name);
    },
    { sdId, name, parentId }
  );
}

/** Create a note via IPC in a specific folder, return its ID */
async function createNote(
  page: import('@playwright/test').Page,
  sdId: string,
  folderId: string | null,
  title: string
): Promise<string> {
  const noteId = await page.evaluate(
    async ({ sdId, folderId }) => {
      return window.electronAPI.note.create(sdId, folderId as string, '');
    },
    { sdId, folderId }
  );
  // Set the title
  await page.evaluate(
    async ({ noteId, title }) => {
      await window.electronAPI.note.updateTitle(noteId, title, title);
    },
    { noteId, title }
  );
  return noteId;
}

/** Create a project via IPC */
async function createProject(
  page: import('@playwright/test').Page,
  sdId: string,
  name: string,
  slugPrefix: string
): Promise<{ id: string; slugPrefix: string }> {
  return page.evaluate(
    async ({ sdId, name, slugPrefix }) => {
      return window.electronAPI.project.create({ sdId, name, slugPrefix });
    },
    { sdId, name, slugPrefix }
  );
}

/** Create a task via IPC in a specific project */
async function createTask(
  page: import('@playwright/test').Page,
  projectId: string,
  title: string
): Promise<{ id: string; title: string }> {
  return page.evaluate(
    async ({ projectId, title }) => {
      return window.electronAPI.task.create({ projectId, title });
    },
    { projectId, title }
  );
}

/** Rename a folder via IPC */
async function renameFolder(
  page: import('@playwright/test').Page,
  sdId: string,
  folderId: string,
  newName: string
): Promise<void> {
  await page.evaluate(
    async ({ sdId, folderId, newName }) => {
      await window.electronAPI.folder.rename(sdId, folderId, newName);
    },
    { sdId, folderId, newName }
  );
}

/** Create a smart folder via IPC and return its ID */
async function createSmartFolder(
  page: import('@playwright/test').Page,
  sdId: string,
  name: string,
  options?: {
    filter?: Record<string, unknown>;
    sort?: Record<string, unknown>;
  }
): Promise<string> {
  const filter = options?.filter ?? {
    version: 1,
    itemTypes: ['note', 'task'],
    folderIds: null,
    includeSubfolders: true,
    tagFilter: null,
    textSearch: null,
    createdAfter: null,
    createdBefore: null,
    modifiedAfter: null,
    modifiedBefore: null,
    combineMode: 'and',
  };
  const sort = options?.sort ?? { field: 'modified', direction: 'desc' };

  const sfId = await page.evaluate(
    async ({ sdId, name, filter, sort }) => {
      const sf = await window.electronAPI.smartFolder.create(
        sdId,
        name,
        'filter',
        filter as Parameters<typeof window.electronAPI.smartFolder.create>[3],
        sort as Parameters<typeof window.electronAPI.smartFolder.create>[4]
      );
      return sf.id;
    },
    { sdId, name, filter, sort }
  );
  return sfId;
}

/** Click on a folder in the sidebar to navigate to it */
async function navigateToFolder(
  page: import('@playwright/test').Page,
  folderName: string
): Promise<void> {
  // Use the folder tree node testid prefix to target sidebar folders specifically
  const folderButton = page
    .locator('[data-testid^="folder-tree-node-"]', {
      hasText: folderName,
    })
    .first();
  await folderButton.click();
  await page.waitForTimeout(500);
}

/** Click on a smart folder in the sidebar */
async function navigateToSmartFolder(
  page: import('@playwright/test').Page,
  smartFolderName: string
): Promise<void> {
  const sfButton = page.getByRole('button', { name: new RegExp(smartFolderName) });
  await sfButton.click();
  await page.waitForTimeout(500);
}

// ── Phase 1: Folder Rename → Chip Update ─────────────────────────────

test.describe('Folder rename updates chips', () => {
  test('renaming a folder updates folder path chips in regular folder view', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    // Create a folder and wait for it to appear in the tree
    const folderId = await createFolder(page, sdId, 'Original Folder Name');
    await expect(page.getByText('Original Folder Name')).toBeVisible({ timeout: 5000 });

    // Create a note in the folder
    await createNote(page, sdId, folderId, 'Test Note in Folder');

    // Create a project and task, move task to the folder
    const project = await createProject(page, sdId, 'Test Project', 'TST');
    const task = await createTask(page, project.id, 'Test Task in Folder');
    await page.evaluate(
      async ({ taskId, folderId }) => {
        await window.electronAPI.task.move(taskId, folderId);
      },
      { taskId: task.id, folderId }
    );

    // Navigate to "All Notes/Tasks" to see folder path chips
    await page.locator('text=All Notes/Tasks').first().click();
    await page.waitForTimeout(1500);

    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // Verify we can see the original folder name in chips
    await expect(notesList.getByText('Original Folder Name').first()).toBeVisible({
      timeout: 10000,
    });

    // Rename the folder via IPC
    await renameFolder(page, sdId, folderId, 'Renamed Folder Name');
    await page.waitForTimeout(2000); // Wait for event propagation

    // Verify the chips now show the new folder name
    await expect(notesList.getByText('Renamed Folder Name').first()).toBeVisible({
      timeout: 10000,
    });
    // Old name should no longer appear in the notes list
    await expect(notesList.getByText('Original Folder Name')).not.toBeVisible();
  });
});

// ── Phase 2: Intermixed Notes and Tasks ──────────────────────────────

test.describe('Intermixed notes and tasks', () => {
  test('notes and tasks appear intermixed by modified date in a folder', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    // Create a folder
    const folderId = await createFolder(page, sdId, 'Mixed Items Folder');

    // Create a project for tasks
    const project = await createProject(page, sdId, 'Mix Project', 'MIX');

    // Create items with distinct names so we can check order
    // We'll create them in a specific order and check that they intermix by modified date
    await createNote(page, sdId, folderId, 'Note Alpha');
    await page.waitForTimeout(100); // Ensure different timestamps

    // Create a task and move it to the folder
    const task1 = await createTask(page, project.id, 'Task Beta');
    await page.evaluate(
      async ({ taskId, folderId }) => {
        await window.electronAPI.task.move(taskId, folderId);
      },
      { taskId: task1.id, folderId }
    );
    await page.waitForTimeout(100);

    await createNote(page, sdId, folderId, 'Note Gamma');
    await page.waitForTimeout(100);

    const task2 = await createTask(page, project.id, 'Task Delta');
    await page.evaluate(
      async ({ taskId, folderId }) => {
        await window.electronAPI.task.move(taskId, folderId);
      },
      { taskId: task2.id, folderId }
    );

    // Navigate to the folder
    await navigateToFolder(page, 'Mixed Items Folder');
    await page.waitForTimeout(1000);

    // Get the notes list
    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // Verify all items are present
    await expect(notesList.getByText('Note Alpha')).toBeVisible({ timeout: 5000 });
    await expect(notesList.getByText('Task Beta')).toBeVisible({ timeout: 5000 });
    await expect(notesList.getByText('Note Gamma')).toBeVisible({ timeout: 5000 });
    await expect(notesList.getByText('Task Delta')).toBeVisible({ timeout: 5000 });

    // Verify the order is by modified date (newest first), and items are intermixed
    // (not notes-first-then-tasks). Since we created them in order:
    // Note Alpha, Task Beta, Note Gamma, Task Delta
    // With "modified desc" sort, it should be: Task Delta, Note Gamma, Task Beta, Note Alpha
    const allText = await notesList.textContent();
    const deltaIdx = allText?.indexOf('Task Delta') ?? -1;
    const gammaIdx = allText?.indexOf('Note Gamma') ?? -1;
    const betaIdx = allText?.indexOf('Task Beta') ?? -1;
    const alphaIdx = allText?.indexOf('Note Alpha') ?? -1;

    // All should be found
    expect(deltaIdx).toBeGreaterThan(-1);
    expect(gammaIdx).toBeGreaterThan(-1);
    expect(betaIdx).toBeGreaterThan(-1);
    expect(alphaIdx).toBeGreaterThan(-1);

    // Most recently modified should come first, intermixed
    expect(deltaIdx).toBeLessThan(gammaIdx);
    expect(gammaIdx).toBeLessThan(betaIdx);
    expect(betaIdx).toBeLessThan(alphaIdx);
  });
});

// ── Phase 4: Smart Folder Folder Path Chips ──────────────────────────

test.describe('Smart folder rendering', () => {
  test('smart folder items show folder path chips', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    // Create a folder
    const folderId = await createFolder(page, sdId, 'Chip Test Folder');

    // Create items in the folder
    await createNote(page, sdId, folderId, 'Note in Chip Folder');
    const project = await createProject(page, sdId, 'Chip Project', 'CHP');
    const task = await createTask(page, project.id, 'Task in Chip Folder');
    await page.evaluate(
      async ({ taskId, folderId }) => {
        await window.electronAPI.task.move(taskId, folderId);
      },
      { taskId: task.id, folderId }
    );

    await page.waitForTimeout(500);

    // Create a smart folder that matches everything
    await createSmartFolder(page, sdId, 'All Items SF');

    // Navigate to the smart folder
    await navigateToSmartFolder(page, 'All Items SF');
    await page.waitForTimeout(1000);

    // Verify folder path chips are shown
    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });

    // Items from "Chip Test Folder" should show that folder name as a chip
    await expect(notesList.getByText('Chip Test Folder').first()).toBeVisible({ timeout: 5000 });
  });

  test('renaming a folder updates chips in smart folder view', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    // Create a folder with a note
    const folderId = await createFolder(page, sdId, 'SF Original Name');
    await createNote(page, sdId, folderId, 'Note in SF Folder');
    await page.waitForTimeout(500);

    // Create smart folder
    await createSmartFolder(page, sdId, 'Rename Test SF');

    // Navigate to the smart folder
    await navigateToSmartFolder(page, 'Rename Test SF');
    await page.waitForTimeout(1000);

    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible({ timeout: 5000 });
    await expect(notesList.getByText('SF Original Name')).toBeVisible({ timeout: 5000 });

    // Rename the folder
    await renameFolder(page, sdId, folderId, 'SF Renamed Name');
    await page.waitForTimeout(2000);

    // Verify the chip updates
    await expect(notesList.getByText('SF Renamed Name')).toBeVisible({ timeout: 10000 });
    await expect(notesList.getByText('SF Original Name')).not.toBeVisible();
  });
});

// ── Phase 5: Smart Folder Controls ───────────────────────────────────

test.describe('Smart folder controls', () => {
  test('smart folder shows All/Notes/Tasks toggle buttons', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    // Create items
    const folderId = await createFolder(page, sdId, 'Controls Test Folder');
    await createNote(page, sdId, folderId, 'Controls Note');
    const project = await createProject(page, sdId, 'Controls Project', 'CTL');
    const task = await createTask(page, project.id, 'Controls Task');
    await page.evaluate(
      async ({ taskId, folderId }) => {
        await window.electronAPI.task.move(taskId, folderId);
      },
      { taskId: task.id, folderId }
    );
    await page.waitForTimeout(500);

    // Create and navigate to smart folder
    await createSmartFolder(page, sdId, 'Controls SF');
    await navigateToSmartFolder(page, 'Controls SF');
    await page.waitForTimeout(1000);

    // Verify toggle buttons exist
    const allButton = page.locator('button', { hasText: 'All' });
    const notesButton = page.locator('button', { hasText: /^Notes/ });
    const tasksButton = page.locator('button', { hasText: /^Tasks/ });

    await expect(allButton).toBeVisible({ timeout: 5000 });
    await expect(notesButton).toBeVisible({ timeout: 5000 });
    await expect(tasksButton).toBeVisible({ timeout: 5000 });
  });

  test('smart folder Notes/Tasks filter buttons work', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    // Create items
    const folderId = await createFolder(page, sdId, 'Filter Test Folder');
    await createNote(page, sdId, folderId, 'Filter Test Note');
    const project = await createProject(page, sdId, 'Filter Project', 'FLT');
    const task = await createTask(page, project.id, 'Filter Test Task');
    await page.evaluate(
      async ({ taskId, folderId }) => {
        await window.electronAPI.task.move(taskId, folderId);
      },
      { taskId: task.id, folderId }
    );
    await page.waitForTimeout(500);

    // Create and navigate to smart folder
    await createSmartFolder(page, sdId, 'Filter SF');
    await navigateToSmartFolder(page, 'Filter SF');
    await page.waitForTimeout(1000);

    const notesList = page.locator('[data-testid="notes-list"]');

    // Click "Notes" button — should show only notes
    await page.locator('button', { hasText: /^Notes/ }).click();
    await page.waitForTimeout(500);
    await expect(notesList.getByText('Filter Test Note')).toBeVisible({ timeout: 5000 });
    await expect(notesList.getByText('Filter Test Task')).not.toBeVisible();

    // Click "Tasks" button — should show only tasks
    await page.locator('button', { hasText: /^Tasks/ }).click();
    await page.waitForTimeout(500);
    await expect(notesList.getByText('Filter Test Task')).toBeVisible({ timeout: 5000 });
    await expect(notesList.getByText('Filter Test Note')).not.toBeVisible();

    // Click "All" button — should show both
    await page.locator('button', { hasText: 'All' }).click();
    await page.waitForTimeout(500);
    await expect(notesList.getByText('Filter Test Note')).toBeVisible({ timeout: 5000 });
    await expect(notesList.getByText('Filter Test Task')).toBeVisible({ timeout: 5000 });
  });

  test('smart folder has sort dropdown', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    await createSmartFolder(page, sdId, 'Sort SF');
    await navigateToSmartFolder(page, 'Sort SF');
    await page.waitForTimeout(1000);

    // Verify sort dropdown is present
    const sortSelect = page.locator('[data-testid="sort-select"]');
    await expect(sortSelect).toBeVisible({ timeout: 5000 });
  });

  test('smart folder has search box', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    await createSmartFolder(page, sdId, 'Search SF');
    await navigateToSmartFolder(page, 'Search SF');
    await page.waitForTimeout(1000);

    // Verify search box is present
    const searchInput = page.locator('input[placeholder*="Search"]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
  });

  test('Cmd+Shift+F activates search in smart folder view', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    await createSmartFolder(page, sdId, 'Shortcut SF');
    await navigateToSmartFolder(page, 'Shortcut SF');
    await page.waitForTimeout(1000);

    // Press Cmd+Shift+F
    await page.keyboard.press('Meta+Shift+f');
    await page.waitForTimeout(500);

    // Verify search input is focused
    const searchInput = page.locator('input[placeholder*="Search"]');
    await expect(searchInput).toBeFocused({ timeout: 5000 });
  });

  test('smart folder has date filter', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    await createSmartFolder(page, sdId, 'Date SF');
    await navigateToSmartFolder(page, 'Date SF');
    await page.waitForTimeout(1000);

    // Verify date filter is present
    const dateFilter = page.locator('[data-testid="date-filter-select"]');
    await expect(dateFilter).toBeVisible({ timeout: 5000 });
  });
});
