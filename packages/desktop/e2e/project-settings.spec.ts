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

import { test, expect, type Page } from './fixtures';
import { waitForEditorReady, waitForDialog } from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  // Wait for app to be ready
  await waitForEditorReady(page, { timeout: 15000 });
});

// ============================================================================
// Helper Functions
// ============================================================================

async function getSdId(page: Page): Promise<string> {
  return page.evaluate(() => {
    return (
      window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
    ).electronAPI.sd
      .list()
      .then((sds: { id: string }[]) => sds[0]?.id);
  });
}

async function createProject(
  page: Page,
  sdId: string,
  name: string,
  slug: string
): Promise<string> {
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

/** No-op: Projects are now in the sidebar nav, not in a Settings dialog tab. */
async function openProjectsTab(_page: Page): Promise<void> {
  // Projects tab was removed from Settings dialog; projects are in the sidebar.
  // Nothing to do here — the sidebar Projects section is expanded by default.
}

/** Open project settings via the sidebar Projects section three-dot menu. */
async function openProjectSettings(page: Page, projectName: string): Promise<void> {
  const projectsSection = page.locator('[data-testid="projects-section"]');
  await expect(projectsSection).toBeVisible({ timeout: 5000 });
  const optionsButton = projectsSection.locator(`[aria-label="Options for ${projectName}"]`);
  await expect(optionsButton).toBeVisible({ timeout: 5000 });
  await optionsButton.click();
  await expect(page.locator('[role="menu"]')).toBeVisible({ timeout: 5000 });
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page.locator('[role="dialog"]')).toBeVisible({ timeout: 5000 });
}

/**
 * Get the innermost dialog (the one most recently opened).
 * MUI nests dialogs, so when Add State dialog opens on top of Settings dialog,
 * we want the last one in the DOM.
 */
function getInnermostDialog(page: Page): ReturnType<Page['locator']> {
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
  test('adding a state shows it in the list immediately', async ({ page }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'State Add Test', 'STAD');

    await openProjectsTab(page);
    await openProjectSettings(page, 'State Add Test');

    // Should see the default states
    await expect(page.locator('text=To Do').first()).toBeVisible({ timeout: 5000 });

    // Click "Add State" button
    const addButton = page.locator('button', { hasText: 'Add State' });
    await addButton.click();

    // Fill in the state name in the innermost dialog
    const dialog = getInnermostDialog(page);
    await expect(dialog.locator('text=Add State')).toBeVisible({ timeout: 5000 });

    const nameInput = dialog.locator('input[type="text"]').first();
    await nameInput.fill('In Review');

    // Save
    await dialog.locator('button', { hasText: 'Save' }).click();

    // The new state should appear in the list immediately
    await expect(page.locator('text=In Review').first()).toBeVisible({ timeout: 5000 });
  });

  test('editing a state name shows the change immediately', async ({ page }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'State Edit Test', 'STED');

    await openProjectsTab(page);
    await openProjectSettings(page, 'State Edit Test');

    // Wait for states to load
    await expect(page.locator('text=Doing').first()).toBeVisible({ timeout: 5000 });

    // Find the "Doing" list item. States are in a <ul> with <li> items.
    // Each li has 4 buttons: up, down, edit, delete. Edit is the 3rd (index 2).
    const doingItem = page.locator('li', { hasText: 'Doing' }).first();
    await clickListItemButton(doingItem, 2); // Edit button

    // Change the name in the innermost dialog
    const dialog = getInnermostDialog(page);
    await expect(dialog.locator('text=Edit State')).toBeVisible({ timeout: 5000 });
    const nameInput = dialog.locator('input[type="text"]').first();
    await nameInput.clear();
    await nameInput.fill('In Progress');

    // Save
    await dialog.locator('button', { hasText: 'Save' }).click();

    // The renamed state should appear immediately
    await expect(page.locator('text=In Progress').first()).toBeVisible({ timeout: 5000 });
  });

  test('reordering states updates the list immediately', async ({ page }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'State Reorder Test', 'STRO');

    await openProjectsTab(page);
    await openProjectSettings(page, 'State Reorder Test');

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

    // The reorder IPC call isn't awaited by this click, and the cache sync it
    // triggers now waits for the CRDT write to actually land on disk, so poll
    // instead of reading the backend state exactly once.
    await expect
      .poll(
        async () => {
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
          return [...states]
            .sort((a, b) => a.order - b.order)
            .slice(0, 2)
            .map((s) => s.name);
        },
        { timeout: 5000 }
      )
      .toEqual(['Doing', 'To Do']);
  });

  test('deleting a state removes it from the list immediately', async ({ page }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'State Delete Test', 'STDL');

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

    await openProjectsTab(page);
    await openProjectSettings(page, 'State Delete Test');

    // Wait for the extra state to appear
    await expect(page.locator('text=Extra State').first()).toBeVisible({ timeout: 5000 });

    // Find Extra State's delete button (index 3)
    const extraItem = page.locator('li', { hasText: 'Extra State' }).first();
    await clickListItemButton(extraItem, 3); // Delete button

    // Confirm deletion in the innermost dialog
    const confirmDialog = getInnermostDialog(page);
    await expect(confirmDialog.locator('text=Delete State?')).toBeVisible({ timeout: 5000 });
    await confirmDialog.locator('button', { hasText: 'Delete' }).click();

    // Wait for the confirm dialog to close first, identifying it by its own
    // title text rather than by DOM position: `confirmDialog` is
    // `[role="dialog"].last()`, which re-resolves on every retry, so once the
    // small confirm dialog actually closes, `.last()` just matches the
    // still-open Settings dialog underneath and would never report "not
    // visible". Its own text ("Are you sure you want to delete "Extra
    // State"?") also matches a plain text=Extra State locator, so checking
    // the list before the dialog closes is ambiguous too.
    const deleteStateDialog = page.locator('[role="dialog"]', { hasText: 'Delete State?' });
    await expect(deleteStateDialog).not.toBeVisible({ timeout: 5000 });

    // Extra State should be gone from the list
    await expect(page.locator('li', { hasText: 'Extra State' })).not.toBeVisible({
      timeout: 5000,
    });
  });
});

// ============================================================================
// Type Configuration Tests
// ============================================================================

test.describe('Type Configuration', () => {
  test('adding a type shows it in the list immediately', async ({ page }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Type Add Test', 'TYAD');

    await openProjectsTab(page);
    await openProjectSettings(page, 'Type Add Test');

    // Click "Add Type" button
    const addButton = page.locator('button', { hasText: 'Add Type' });
    await expect(addButton).toBeVisible({ timeout: 5000 });
    await addButton.click();

    // Fill in the type name in the innermost dialog
    const dialog = getInnermostDialog(page);
    await expect(dialog.locator('text=Add Type')).toBeVisible({ timeout: 5000 });

    const nameInput = dialog.locator('input[type="text"]').first();
    await nameInput.fill('Enhancement');

    // Save
    await dialog.locator('button', { hasText: 'Save' }).click();

    // The new type should appear in the list immediately
    await expect(page.locator('text=Enhancement').first()).toBeVisible({ timeout: 5000 });
  });

  test('editing a type name shows the change immediately', async ({ page }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Type Edit Test', 'TYED');

    await openProjectsTab(page);
    await openProjectSettings(page, 'Type Edit Test');

    // Wait for Bug type to load
    const addTypeBtn = page.locator('button', { hasText: 'Add Type' });
    await expect(addTypeBtn).toBeVisible({ timeout: 5000 });

    const bugItem = page.locator('li', { hasText: 'Bug' }).first();
    await expect(bugItem).toBeVisible({ timeout: 5000 });

    // Click Edit button (index 2: up, down, edit, delete)
    await clickListItemButton(bugItem, 2);

    // Change the name in the innermost dialog
    const dialog = getInnermostDialog(page);
    await expect(dialog.locator('text=Edit Type')).toBeVisible({ timeout: 5000 });
    const nameInput = dialog.locator('input[type="text"]').first();
    await nameInput.clear();
    await nameInput.fill('Defect');

    // Save
    await dialog.locator('button', { hasText: 'Save' }).click();

    // The renamed type should appear immediately
    await expect(page.locator('text=Defect').first()).toBeVisible({ timeout: 5000 });
  });

  test('deleting a type removes it from the list immediately', async ({ page }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'Type Delete Test', 'TYDL');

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

    await openProjectsTab(page);
    await openProjectSettings(page, 'Type Delete Test');

    // Wait for the extra type to appear
    await expect(page.locator('text=Temporary').first()).toBeVisible({ timeout: 5000 });

    // Find Temporary type's delete button (index 3)
    const extraItem = page.locator('li', { hasText: 'Temporary' }).first();
    await clickListItemButton(extraItem, 3);

    // Confirm deletion in the innermost dialog
    const confirmDialog = getInnermostDialog(page);
    await expect(confirmDialog.locator('text=Delete Type?')).toBeVisible({ timeout: 5000 });
    await confirmDialog.locator('button', { hasText: 'Delete' }).click();

    // Wait for the confirm dialog to close first, identifying it by its own
    // title text rather than by DOM position: `confirmDialog` is
    // `[role="dialog"].last()`, which re-resolves on every retry, so once the
    // small confirm dialog actually closes, `.last()` just matches the
    // still-open Settings dialog underneath and would never report "not
    // visible". Its own text ("Are you sure you want to delete "Temporary"?")
    // also matches a plain text=Temporary locator, so checking the list
    // before the dialog closes is ambiguous too.
    const deleteTypeDialog = page.locator('[role="dialog"]', { hasText: 'Delete Type?' });
    await expect(deleteTypeDialog).not.toBeVisible({ timeout: 5000 });

    // Temporary type should be gone from the list
    await expect(page.locator('li', { hasText: 'Temporary' })).not.toBeVisible({ timeout: 5000 });
  });
});

// ============================================================================
// Default Folder Selection Test
// ============================================================================

test.describe('Default Folder Selection', () => {
  test('folder picker is a tree selector, not a flat dropdown', async ({ page }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Folder Picker Test', 'FLDR');

    // Create a folder to select
    await page.evaluate(
      async ({ sdId }) => {
        const api = window as unknown as {
          electronAPI: {
            folder: {
              create: (sdId: string, parentId: string | null, name: string) => Promise<string>;
            };
          };
        };
        await api.electronAPI.folder.create(sdId, null, 'MyTestFolder');
      },
      { sdId }
    );

    await openProjectsTab(page);
    await openProjectSettings(page, 'Folder Picker Test');

    // Tree should not be visible before clicking the folder button
    await expect(page.getByRole('tree')).not.toBeVisible();
    await expect(page.getByRole('combobox')).not.toBeVisible();

    // Click the Default Folder button to open the picker
    const folderButton = page.getByRole('button', { name: /default folder/i });
    await expect(folderButton).toBeVisible({ timeout: 5000 });
    await folderButton.click();

    // Now the tree should be visible with our folder
    await expect(page.getByRole('tree')).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('treeitem', { name: 'MyTestFolder' })).toBeVisible({
      timeout: 5000,
    });

    // Select the folder by clicking it
    await page.getByRole('treeitem', { name: 'MyTestFolder' }).click();

    // Save
    const saveButton = page.locator('button', { hasText: 'Save Changes' });
    await expect(saveButton).toBeVisible({ timeout: 3000 });
    await saveButton.click();

    // Navigate away and back — verify defaultFolderId persisted
    const backButton = page.locator('button[aria-label="Back"]');
    await backButton.click();
    await openProjectSettings(page, 'Folder Picker Test');

    // The Default Folder button should display the saved folder name
    await expect(page.getByRole('button', { name: /default folder/i })).toContainText(
      'MyTestFolder',
      { timeout: 5000 }
    );
  });
});

// ============================================================================
// Project Description Test
// ============================================================================

test.describe('Project Description', () => {
  test('editing project description persists the change', async ({ page }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Desc Test', 'DESC');

    await openProjectsTab(page);
    await openProjectSettings(page, 'Desc Test');

    // Find description field (multiline text field)
    const descField = page.locator('textarea').first();
    await expect(descField).toBeVisible({ timeout: 5000 });

    // Type a description
    await descField.fill('This is my test project description');

    // Click Save Changes button
    const saveButton = page.locator('button', { hasText: 'Save Changes' });
    await saveButton.click();

    // Navigate away and back to verify persistence
    const backButton = page.locator('button', { hasText: /back/i }).first();
    if (await backButton.isVisible()) {
      await backButton.click();

      // Re-open the project settings
      await openProjectSettings(page, 'Desc Test');

      // Description should still be there
      const descFieldAgain = page.locator('textarea').first();
      await expect(descFieldAgain).toHaveValue('This is my test project description');
    }
  });
});
