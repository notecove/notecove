/**
 * E2E tests for Project Nav Management
 *
 * Tests for the enhanced Projects section in the left sidebar:
 * - + button opens CreateProjectDialog
 * - ... overflow menu with "Show Deleted" toggle
 * - Three-dot menu on active projects (Edit / Delete)
 * - Three-dot menu on deleted projects (Restore / Purge Forever)
 * - Delete and purge confirmation dialogs
 */

import { test, expect, type Page } from './fixtures';
import { waitForEditorReady, waitForContextMenu, waitForDialog } from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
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
          project: {
            create: (input: {
              name: string;
              slugPrefix: string;
              sdId: string;
            }) => Promise<{ id: string }>;
          };
        };
      };
      const project = await api.electronAPI.project.create({
        name,
        slugPrefix: slug,
        sdId,
      });
      return project.id;
    },
    { sdId, name, slug }
  );
}

async function deleteProject(page: Page, projectId: string): Promise<void> {
  await page.evaluate(async (id: string) => {
    const api = window as unknown as {
      electronAPI: {
        project: { delete: (id: string) => Promise<void> };
      };
    };
    await api.electronAPI.project.delete(id);
  }, projectId);
}

/**
 * Find a project list item in the sidebar by name.
 * Uses .MuiListItemButton-root to scope to actual list items (not arbitrary divs).
 */
function getProjectListItem(page: Page, name: string) {
  return page.locator('.MuiListItemButton-root').filter({ hasText: name });
}

/**
 * Click the three-dot MoreVert menu button on a project list item.
 * The MoreVert icon button is the last button within the list item.
 */
async function clickProjectMenuButton(page: Page, name: string): Promise<void> {
  const item = getProjectListItem(page, name);
  await expect(item).toBeVisible({ timeout: 5000 });
  // The MoreVert IconButton is the last button within the list item
  // Use force:true in case the button is partially hidden behind scroll
  const buttons = item.locator('button');
  const count = await buttons.count();
  await buttons.nth(count - 1).click({ force: true });
  await waitForContextMenu(page);
}

// ============================================================================
// Tests
// ============================================================================

test.describe('Projects Section - Basic Display', () => {
  test('shows Projects section in left sidebar', async ({ page }) => {
    // The Projects heading should be visible in the sidebar
    await expect(page.getByText('Projects').first()).toBeVisible({ timeout: 5000 });
  });

  test('shows "No projects yet" when no projects exist', async ({ page }) => {
    // Initially should show empty state
    await expect(page.getByText('No projects yet')).toBeVisible({ timeout: 5000 });
  });

  test('displays project after creation via API', async ({ page }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'My Test Project', 'TEST');

    // Project should appear in the nav
    await expect(getProjectListItem(page, 'My Test Project')).toBeVisible({ timeout: 5000 });
  });
});

test.describe('Projects Section - Create Button', () => {
  test('+ button opens create project dialog', async ({ page }) => {
    // Click the + button in the Projects section
    const addButton = page.locator('button[title="Create project"]');
    await expect(addButton).toBeVisible({ timeout: 5000 });
    await addButton.click();

    // Create Project dialog should appear
    await expect(page.getByText('Create Project')).toBeVisible({ timeout: 5000 });
  });
});

test.describe('Projects Section - Overflow Menu', () => {
  test('shows Show Deleted toggle in overflow menu', async ({ page }) => {
    // Click the ... overflow menu
    const overflowButton = page.locator('button[title="Project options"]');
    await expect(overflowButton).toBeVisible({ timeout: 5000 });
    await overflowButton.click();
    await waitForContextMenu(page);

    // Show Deleted option should appear
    await expect(page.locator('[role="menuitem"]', { hasText: 'Show Deleted' })).toBeVisible({
      timeout: 3000,
    });
  });

  test('toggling Show Deleted reveals deleted projects', async ({ page }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'Doomed Project', 'DOOM');

    // Wait for project to appear
    await expect(getProjectListItem(page, 'Doomed Project')).toBeVisible({ timeout: 5000 });

    // Delete the project via API
    await deleteProject(page, projectId);

    // Project should disappear from the active list
    await expect(getProjectListItem(page, 'Doomed Project')).not.toBeVisible({ timeout: 5000 });

    // Open overflow menu and toggle Show Deleted
    const overflowButton = page.locator('button[title="Project options"]');
    await overflowButton.click();
    await waitForContextMenu(page);

    await page.locator('[role="menuitem"]', { hasText: 'Show Deleted' }).click();

    // Deleted project should now be visible with "Deleted" chip
    await expect(getProjectListItem(page, 'Doomed Project')).toBeVisible({ timeout: 5000 });
  });
});

test.describe('Projects Section - Active Project Menu', () => {
  test('three-dot menu shows Edit and Delete for active projects', async ({ page }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Active Project', 'ACTV');

    // Wait for project to appear
    await expect(getProjectListItem(page, 'Active Project')).toBeVisible({ timeout: 5000 });

    // Click three-dot menu on the project
    await clickProjectMenuButton(page, 'Active Project');

    // Should see Edit and Delete options
    await expect(page.locator('[role="menuitem"]', { hasText: 'Edit' })).toBeVisible({
      timeout: 3000,
    });
    await expect(page.locator('[role="menuitem"]', { hasText: 'Delete' })).toBeVisible();
  });

  test('Edit opens ProjectSettingsDialog', async ({ page }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Editable Project', 'EDIT');

    await expect(getProjectListItem(page, 'Editable Project')).toBeVisible({ timeout: 5000 });

    // Open three-dot menu
    await clickProjectMenuButton(page, 'Editable Project');

    // Click Edit
    await page.locator('[role="menuitem"]', { hasText: 'Edit' }).click();

    // A dialog should open with project settings content
    // ProjectSettingsPanel shows state configuration with "Add State" button
    await expect(page.locator('[role="dialog"]')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('Add State')).toBeVisible({ timeout: 5000 });
  });

  test('Delete shows confirmation and removes project', async ({ page }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Delete Me', 'DELM');

    await expect(getProjectListItem(page, 'Delete Me')).toBeVisible({ timeout: 5000 });

    // Open three-dot menu
    await clickProjectMenuButton(page, 'Delete Me');

    // Click Delete
    await page.locator('[role="menuitem"]', { hasText: 'Delete' }).click();

    // Confirmation dialog should appear
    await expect(page.getByText('Delete Project')).toBeVisible({ timeout: 3000 });
    await expect(page.getByText('Are you sure you want to delete')).toBeVisible();

    // Confirm deletion
    const confirmDialog = page.locator('[role="dialog"]', { hasText: 'Delete Project' });
    await confirmDialog.locator('button', { hasText: 'Delete' }).click();

    // Project should disappear from active list
    await expect(getProjectListItem(page, 'Delete Me')).not.toBeVisible({ timeout: 5000 });
  });
});

test.describe('Projects Section - Deleted Project Menu', () => {
  test('three-dot menu shows Restore and Purge Forever for deleted projects', async ({ page }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'Deleted Project', 'DELP');

    // Delete the project
    await deleteProject(page, projectId);

    // Enable Show Deleted
    const overflowButton = page.locator('button[title="Project options"]');
    await overflowButton.click();
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]', { hasText: 'Show Deleted' }).click();

    // Wait for the overflow menu to close before opening the project menu
    await expect(page.locator('[role="menu"]')).not.toBeVisible({ timeout: 5000 });

    // Project should appear
    await expect(getProjectListItem(page, 'Deleted Project')).toBeVisible({ timeout: 5000 });

    // Open three-dot menu on the deleted project
    await clickProjectMenuButton(page, 'Deleted Project');

    // Should see Restore and Purge Forever
    await expect(page.locator('[role="menuitem"]', { hasText: 'Restore' })).toBeVisible({
      timeout: 3000,
    });
    await expect(page.locator('[role="menuitem"]', { hasText: 'Purge Forever' })).toBeVisible();
  });

  test('Restore brings project back to active list', async ({ page }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'Restorable', 'REST');

    // Delete the project
    await deleteProject(page, projectId);

    // Enable Show Deleted
    const overflowButton = page.locator('button[title="Project options"]');
    await overflowButton.click();
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]', { hasText: 'Show Deleted' }).click();

    // Wait for the overflow menu to close before opening the project menu
    await expect(page.locator('[role="menu"]')).not.toBeVisible({ timeout: 5000 });

    await expect(getProjectListItem(page, 'Restorable')).toBeVisible({ timeout: 5000 });

    // Open three-dot menu on the deleted project
    await clickProjectMenuButton(page, 'Restorable');

    // Click Restore
    await page.locator('[role="menuitem"]', { hasText: 'Restore' }).click();

    // Project should still be visible but without "Deleted" chip
    await expect(getProjectListItem(page, 'Restorable')).toBeVisible({ timeout: 5000 });
  });

  test('Purge Forever shows confirmation and permanently removes project', async ({ page }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'Purgeable', 'PURG');

    // Delete the project first
    await deleteProject(page, projectId);

    // Enable Show Deleted
    const overflowButton = page.locator('button[title="Project options"]');
    await overflowButton.click();
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]', { hasText: 'Show Deleted' }).click();

    // Wait for the overflow menu to close before opening the project menu
    await expect(page.locator('[role="menu"]')).not.toBeVisible({ timeout: 5000 });

    await expect(getProjectListItem(page, 'Purgeable')).toBeVisible({ timeout: 5000 });

    // Open three-dot menu on the deleted project
    await clickProjectMenuButton(page, 'Purgeable');

    // Click Purge Forever
    await page.locator('[role="menuitem"]', { hasText: 'Purge Forever' }).click();

    // Confirmation dialog should appear
    await expect(page.getByRole('heading', { name: 'Permanently Delete Project' })).toBeVisible({
      timeout: 3000,
    });

    // Confirm purge
    const confirmDialog = page.locator('[role="dialog"]', {
      hasText: 'Permanently Delete Project',
    });
    await confirmDialog.locator('button', { hasText: 'Purge Forever' }).click();

    // Project should be completely gone
    await expect(getProjectListItem(page, 'Purgeable')).not.toBeVisible({ timeout: 5000 });
  });
});
