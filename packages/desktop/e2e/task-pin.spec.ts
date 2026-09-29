/**
 * E2E tests for Pin/Unpin functionality (Step 6)
 *
 * Tests pin/unpin for tasks (context menu, detail panel) and notes (editor breadcrumb).
 */

import { test, expect, type Page } from './fixtures';
import { DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

// Run tests serially to avoid Electron process conflicts
test.describe.configure({ mode: 'serial' });

// ============================================================================
// Helpers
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
  page: Page,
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

async function createNote(page: Page, sdId: string, title: string): Promise<string> {
  return page.evaluate(
    async ({ sdId, title }) => {
      const api = window as unknown as {
        electronAPI: {
          note: {
            create: (sdId: string, folderId: string, title: string) => Promise<string>;
            updateTitle: (noteId: string, title: string, contentText?: string) => Promise<void>;
          };
        };
      };
      const noteId = await api.electronAPI.note.create(sdId, '', title);
      await api.electronAPI.note.updateTitle(noteId, title, title);
      return noteId;
    },
    { sdId, title }
  );
}

// ============================================================================
// Task Pin via Context Menu
// ============================================================================

test.describe('Task Pin - Context Menu', () => {
  test('should show "Pin" option in task context menu and pin icon after pinning', async ({
    page,
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Pin Context Menu Project', 'pcm');
    const task = await createTask(page, project.id, 'Task To Pin');
    await page.waitForTimeout(300);

    // Show all items (notes + tasks)
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    // Find the task card
    const taskCard = page.locator(`[data-testid="task-card-${task.id}"]`);
    await expect(taskCard).toBeVisible({ timeout: 15000 });

    // Pin icon should NOT be visible before pinning
    const pinIcon = taskCard.locator('[data-testid="PushPinIcon"]');
    await expect(pinIcon).not.toBeVisible();

    // Right-click the task card
    await taskCard.click({ button: 'right' });

    // Context menu should appear with "Pin" option
    const contextMenu = page.locator('[role="menu"]');
    await expect(contextMenu).toBeVisible();
    const pinOption = page.locator('[role="menuitem"]:has-text("Pin")');
    await expect(pinOption).toBeVisible();

    // Click "Pin"
    await pinOption.click();

    // Pin icon should now be visible on the task card
    await expect(taskCard.locator('[data-testid="PushPinIcon"]')).toBeVisible({ timeout: 15000 });
  });

  test('should show "Unpin" option after task is pinned', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Unpin Context Menu Project', 'ucm');
    const task = await createTask(page, project.id, 'Task To Unpin');
    await page.waitForTimeout(300);

    // Show all items
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    // Pin the task via electronAPI
    await page.evaluate(async (taskId) => {
      return (
        window as unknown as {
          electronAPI: { task: { togglePin: (id: string) => Promise<void> } };
        }
      ).electronAPI.task.togglePin(taskId);
    }, task.id);

    // Find the task card
    const taskCard = page.locator(`[data-testid="task-card-${task.id}"]`);
    await expect(taskCard).toBeVisible({ timeout: 15000 });

    // Pin icon should be visible
    await expect(taskCard.locator('[data-testid="PushPinIcon"]')).toBeVisible({ timeout: 15000 });

    // Right-click the task card
    await taskCard.click({ button: 'right' });

    // Context menu should show "Unpin"
    const unpinOption = page.locator('[role="menuitem"]:has-text("Unpin")');
    await expect(unpinOption).toBeVisible();

    // Click "Unpin"
    await unpinOption.click();

    // Pin icon should no longer be visible
    await expect(taskCard.locator('[data-testid="PushPinIcon"]')).not.toBeVisible({
      timeout: 15000,
    });
  });

  test('pinned task moves to top of list', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Pin Order Project', 'pord');

    // Create two tasks
    const task1 = await createTask(page, project.id, 'First Task');
    const task2 = await createTask(page, project.id, 'Second Task');
    await page.waitForTimeout(300);

    // Filter to tasks only to avoid welcome note interference
    const tasksButton = page.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
      // Wait for the filter to take effect before interacting with the list
      await expect(tasksButton).toHaveAttribute('aria-pressed', 'true', { timeout: 3000 });
    }

    // Wait for both task cards to be visible
    const middlePanel = page.locator('#middle-panel [data-testid="notes-list"]');
    const task1Card = middlePanel.locator(`[data-testid="task-card-${task1.id}"]`);
    const task2Card = middlePanel.locator(`[data-testid="task-card-${task2.id}"]`);
    await expect(task1Card).toBeVisible({ timeout: 15000 });
    await expect(task2Card).toBeVisible({ timeout: 15000 });

    // Record the initial order
    const allCards = middlePanel.locator('[data-testid^="task-card-"]');
    const initialFirstId = await allCards.first().getAttribute('data-testid');

    // Determine which task is NOT first — we'll pin that one to force a reorder
    const taskToPinId = initialFirstId === `task-card-${task1.id}` ? task2.id : task1.id;

    // Pin the task that is NOT first
    await page.evaluate(async (taskId) => {
      return (
        window as unknown as {
          electronAPI: { task: { togglePin: (id: string) => Promise<void> } };
        }
      ).electronAPI.task.togglePin(taskId);
    }, taskToPinId);

    // After pinning: the pinned task should now be first (wait for list to re-sort)
    await expect(allCards.first()).toHaveAttribute('data-testid', `task-card-${taskToPinId}`, {
      timeout: 15000,
    });

    // Pin icon should be visible on pinned task
    const pinnedCard = middlePanel.locator(`[data-testid="task-card-${taskToPinId}"]`);
    await expect(pinnedCard.locator('[data-testid="PushPinIcon"]')).toBeVisible({ timeout: 15000 });
  });
});

// ============================================================================
// Task Pin via Detail Panel
// ============================================================================

test.describe('Task Pin - Detail Panel', () => {
  test('should toggle pin from task detail panel header', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Pin Detail Project', 'pdet');
    const task = await createTask(page, project.id, 'Task Detail Pin');
    await page.waitForTimeout(300);

    // Show all items and click on task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    const taskElement = page.locator('text=Task Detail Pin').first();
    await expect(taskElement).toBeVisible({ timeout: 15000 });
    await taskElement.click();

    const rightPanel = page.locator('#right-panel');

    // Find the pin button (should show "Pin task" tooltip)
    const pinButton = rightPanel.locator('[aria-label="Pin task"]');
    await expect(pinButton).toBeVisible({ timeout: 15000 });

    // Click to pin
    await pinButton.click();

    // Button should now show "Unpin task"
    const unpinButton = rightPanel.locator('[aria-label="Unpin task"]');
    await expect(unpinButton).toBeVisible({ timeout: 15000 });

    // Task card in list should show pin icon
    const taskCard = page.locator(`[data-testid="task-card-${task.id}"]`);
    await expect(taskCard.locator('[data-testid="PushPinIcon"]')).toBeVisible({ timeout: 15000 });

    // Click to unpin
    await unpinButton.click();

    // Button should now show "Pin task" again
    await expect(rightPanel.locator('[aria-label="Pin task"]')).toBeVisible({ timeout: 15000 });

    // Pin icon should disappear from card
    await expect(taskCard.locator('[data-testid="PushPinIcon"]')).not.toBeVisible({
      timeout: 15000,
    });
  });
});

// ============================================================================
// Note Pin via Editor Breadcrumb
// ============================================================================

test.describe('Note Pin - Editor Breadcrumb', () => {
  test('should toggle pin from note editor breadcrumb', async ({ page }) => {
    const sdId = await getSdId(page);
    await createNote(page, sdId, 'Note To Pin In Editor');
    await page.waitForTimeout(300);

    // Click on the note in the list
    const noteElement = page.locator('text=Note To Pin In Editor').first();
    await expect(noteElement).toBeVisible({ timeout: 15000 });
    await noteElement.click();

    // Find the pin button in the breadcrumb area (above the editor)
    const pinButton = page.locator('[aria-label="Pin note"]');
    await expect(pinButton).toBeVisible({ timeout: 15000 });

    // Click to pin
    await pinButton.click();

    // Button should now show "Unpin note"
    const unpinButton = page.locator('[aria-label="Unpin note"]');
    await expect(unpinButton).toBeVisible({ timeout: 15000 });

    // Click to unpin
    await unpinButton.click();

    // Button should be back to "Pin note"
    await expect(page.locator('[aria-label="Pin note"]')).toBeVisible({ timeout: 15000 });
  });

  test('pinned note moves to top of list', async ({ page }) => {
    // Use UI to create notes so titles are properly set in list
    // Create first note via UI
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    const editor = page.locator('.tiptap.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 15000 });
    await editor.click();
    await editor.type('First Note Content');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for auto-save debounce

    // Create second note via UI
    await createButton.click();
    await expect(editor).toBeVisible({ timeout: 15000 });
    await editor.click();
    await editor.type('Second Note Content');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for auto-save debounce

    // Filter to notes only
    const notesButton = page.locator('button[value="notes"]');
    if (await notesButton.isVisible()) {
      await notesButton.click();
    }

    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const allNoteItems = notesList.locator('li');

    // Wait for notes list to have at least 2 items
    await expect(allNoteItems.first()).toBeVisible({ timeout: 15000 });
    const noteCount = await allNoteItems.count();
    expect(noteCount).toBeGreaterThanOrEqual(2);

    // Get the text of the last note in the list
    const lastNoteItem = allNoteItems.nth(noteCount - 1);
    const lastNoteText = await lastNoteItem.innerText();

    // Click the last note to open it in editor
    await lastNoteItem.click();

    // Pin from breadcrumb
    const pinButton = page.locator('[aria-label="Pin note"]');
    await expect(pinButton).toBeVisible({ timeout: 15000 });
    await pinButton.click();

    // After pinning: the pinned note should move to first position
    const firstNoteText = await allNoteItems.first().innerText();
    expect(firstNoteText).toContain(lastNoteText.split('\n')[0]); // Compare title portion
  });
});
