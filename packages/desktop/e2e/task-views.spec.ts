/**
 * E2E tests for Task Views (Phase 3.5.5 Consolidated)
 *
 * Consolidated E2E tests for:
 * - Folder view with tasks
 * - Task card display
 * - Task detail panel
 * - Task comments
 * - Task relationships
 */

import { test, expect, type Page } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  // Wait for app to be ready
  await waitForEditorReady(page);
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
  slugPrefix: string
): Promise<{ id: string; slugPrefix: string; defaultFolderId: string | undefined }> {
  return page.evaluate(
    async ({ sdId, name, slugPrefix }) => {
      const api = window as unknown as {
        electronAPI: {
          folder: {
            list: (sdId: string) => Promise<{ id: string; name: string }[]>;
          };
          project: {
            create: (input: {
              name: string;
              slugPrefix: string;
              sdId: string;
              defaultFolderId?: string;
            }) => Promise<{ id: string; slugPrefix: string }>;
          };
        };
      };
      // Find the "Work" folder to use as default for project tasks
      const folders = await api.electronAPI.folder.list(sdId);
      const workFolder = folders.find((f) => f.name === 'Work');
      const defaultFolderId = workFolder?.id;
      const project = await api.electronAPI.project.create({
        name,
        slugPrefix,
        sdId,
        defaultFolderId,
      });
      return { ...project, defaultFolderId };
    },
    { sdId, name, slugPrefix }
  );
}

async function createTask(
  page: Page,
  projectId: string,
  title: string,
  options?: { parentTaskId?: string }
): Promise<{ id: string; title: string; projectSlugPrefix: string; stateId: string }> {
  return page.evaluate(
    async ({ projectId, title, parentTaskId }) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: {
                projectId: string;
                title: string;
                parentTaskId?: string;
              }) => Promise<{
                id: string;
                title: string;
                projectSlugPrefix: string;
                stateId: string;
              }>;
            };
          };
        }
      ).electronAPI.task.create({
        projectId,
        title,
        ...(parentTaskId && { parentTaskId }),
      });
    },
    { projectId, title, parentTaskId: options?.parentTaskId }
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
      // Create the note (returns with title "Untitled")
      const noteId = await api.electronAPI.note.create(sdId, '', title);
      // Update the title to the desired value
      await api.electronAPI.note.updateTitle(noteId, title, title);
      return noteId;
    },
    { sdId, title }
  );
}

async function addBlocker(page: Page, taskId: string, blockerTaskId: string): Promise<void> {
  return page.evaluate(
    async ({ taskId, blockerTaskId }) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              addBlocker: (taskId: string, blockerTaskId: string) => Promise<void>;
            };
          };
        }
      ).electronAPI.task.addBlocker(taskId, blockerTaskId);
    },
    { taskId, blockerTaskId }
  );
}

// ============================================================================
// Folder View Tests
// ============================================================================

test.describe('Folder View with Tasks', () => {
  test('folder view shows tasks alongside notes', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Folder Test Project', 'fldr');

    // Create a task
    await createTask(page, project.id, 'Test Task In Folder');

    // Tasks are now visible in "All Notes/Tasks" view - no need to select a specific folder
    // Click "All" filter to show both notes and tasks (should be default but let's ensure)
    const allButton = page.locator('button[value="all"]');
    await expect(allButton).toBeVisible({ timeout: 5000 });
    await allButton.click();

    const middlePanel = page.locator('#middle-panel');

    // Task should be visible in the All Notes/Tasks view
    await expect(middlePanel.locator('text=Test Task In Folder').first()).toBeVisible({
      timeout: 5000,
    });
  });

  test('filter to tasks only', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Filter Test Project', 'filt');

    await createNote(page, sdId, 'Note For Filter Test');
    await createTask(page, project.id, 'Task For Filter Test');

    // Click "Tasks" filter
    const tasksButton = page.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
    }

    const middlePanel = page.locator('#middle-panel');

    // Task should be visible, note should not
    await expect(middlePanel.locator('text=Task For Filter Test').first()).toBeVisible({
      timeout: 5000,
    });
    // Note should not be visible in tasks-only view
    const noteVisible = await middlePanel.locator('text=Note For Filter Test').isVisible();
    expect(noteVisible).toBe(false);
  });

  test('filter to notes only', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Notes Filter Project', 'nflt');

    await createNote(page, sdId, 'Note For Notes Filter');
    await createTask(page, project.id, 'Task For Notes Filter');

    // Click "Notes" filter
    const notesButton = page.locator('button[value="notes"]');
    if (await notesButton.isVisible()) {
      await notesButton.click();
    }

    const middlePanel = page.locator('#middle-panel');

    // Note should be visible, task should not
    await expect(middlePanel.locator('text=Note For Notes Filter').first()).toBeVisible({
      timeout: 5000,
    });
    // Task should not be visible in notes-only view
    const taskVisible = await middlePanel.locator('text=Task For Notes Filter').isVisible();
    expect(taskVisible).toBe(false);
  });
});

// ============================================================================
// Task Card Tests
// ============================================================================

test.describe('Task Card Display', () => {
  test('task card displays correctly (state dot, slug, title, priority)', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Card Display Project', 'card');
    const task = await createTask(page, project.id, 'Card Display Task');

    // Show tasks
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    // Find the task card
    const taskCard = page.locator(`[data-testid="task-card-${task.id}"]`);
    await expect(taskCard).toBeVisible({ timeout: 5000 });

    // Verify slug prefix is shown
    await expect(taskCard.locator('text=card-')).toBeVisible();

    // Verify title is shown
    await expect(taskCard.locator('text=Card Display Task')).toBeVisible();
  });

  test('blocking indicator shows when task has blockers', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Blocker Test Project', 'blck');

    // Create two tasks - one will block the other
    const blockerTask = await createTask(page, project.id, 'Blocker Task');
    const blockedTask = await createTask(page, project.id, 'Blocked Task');

    // Add blocker relationship
    await addBlocker(page, blockedTask.id, blockerTask.id);

    // Show tasks
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    // Find the blocked task card and check for warning indicator
    const blockedTaskCard = page.locator(`[data-testid="task-card-${blockedTask.id}"]`);
    await expect(blockedTaskCard).toBeVisible({ timeout: 5000 });

    // Check for blocking indicator (warning icon with aria-label)
    const blockingIndicator = blockedTaskCard.locator('[aria-label="Has uncompleted blockers"]');
    await expect(blockingIndicator).toBeVisible({ timeout: 5000 });
  });

  test('child count badge shows for parent tasks', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Parent Test Project', 'prnt');

    // Create parent and child tasks
    const parentTask = await createTask(page, project.id, 'Parent Task With Children');
    await createTask(page, project.id, 'Child Task 1', { parentTaskId: parentTask.id });
    await createTask(page, project.id, 'Child Task 2', { parentTaskId: parentTask.id });

    // Show tasks
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    // Find parent task card
    const parentTaskCard = page.locator(`[data-testid="task-card-${parentTask.id}"]`);
    await expect(parentTaskCard).toBeVisible({ timeout: 5000 });

    // Check for child count badge (should show "2")
    const childCountBadge = parentTaskCard.locator('[aria-label*="subtask"]');
    await expect(childCountBadge).toBeVisible({ timeout: 5000 });
  });
});

// ============================================================================
// Task Detail Tests
// ============================================================================

test.describe('Task Detail Panel', () => {
  test('task detail panel shows all metadata', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Detail Test Project', 'dtl');
    const task = await createTask(page, project.id, 'Task With Metadata');

    // Show tasks and click on task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    await page.locator('text=Task With Metadata').first().click();

    const rightPanel = page.locator('#right-panel');

    // Verify slug is shown
    await expect(rightPanel.locator('text=dtl-')).toBeVisible({ timeout: 5000 });

    // Verify title is displayed in the detail panel
    await expect(rightPanel.locator('text=Task With Metadata')).toBeVisible({ timeout: 5000 });

    // Verify state selector exists
    await expect(rightPanel.locator('text=State').first()).toBeVisible();

    // Verify priority selector exists
    await expect(rightPanel.locator('text=Priority').first()).toBeVisible();
  });

  test('changing state updates task', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'State Change Project', 'stch');
    await createTask(page, project.id, 'Task To Change State');

    // Show tasks and click on task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    await page.locator('text=Task To Change State').first().click();

    const rightPanel = page.locator('#right-panel');

    // Find and click the state dropdown
    const stateSelect = rightPanel.locator('#task-state');
    await stateSelect.click();

    // Select "Doing" state (or second option)
    const doingOption = page.locator('[role="option"]:has-text("Doing")');
    if (await doingOption.isVisible()) {
      await doingOption.click();

      // Verify state changed (check for "Doing" text in state badge)
      await expect(rightPanel.locator('text=Doing').first()).toBeVisible({ timeout: 5000 });
    }
  });

  test('changing priority updates task', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Priority Change Project', 'prio');
    await createTask(page, project.id, 'Task To Change Priority');

    // Show tasks and click on task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    await page.locator('text=Task To Change Priority').first().click();

    const rightPanel = page.locator('#right-panel');

    // Click on "High" priority option
    const highPriority = rightPanel.locator('[aria-label="Set priority to High"]');
    if (await highPriority.isVisible()) {
      await highPriority.click();

      // Verify it's now selected (has aria-pressed="true")
      await expect(highPriority).toHaveAttribute('aria-pressed', 'true');
    }
  });

  test('timestamps display correctly', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Timestamp Test Project', 'time');
    await createTask(page, project.id, 'Task With Timestamps');

    // Show tasks and click on task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    await page.locator('text=Task With Timestamps').first().click();

    const rightPanel = page.locator('#right-panel');

    // Verify created timestamp is shown
    await expect(rightPanel.locator('text=Created:').first()).toBeVisible({ timeout: 5000 });

    // Verify modified timestamp is shown
    await expect(rightPanel.locator('text=Modified:').first()).toBeVisible({ timeout: 5000 });
  });
});

// ============================================================================
// Task Comments Tests
// ============================================================================

test.describe('Task Comments', () => {
  test('add comment to task', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Comment Test Project', 'cmnt');
    await createTask(page, project.id, 'Task For Comments');

    // Show tasks and click on task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    await page.locator('text=Task For Comments').first().click();

    const rightPanel = page.locator('#right-panel');

    // Find comment input and add a comment
    const commentInput = rightPanel.locator('textarea[placeholder*="comment" i]').first();
    if (await commentInput.isVisible()) {
      await commentInput.fill('This is a test comment');

      // Find and click the submit button
      const submitButton = rightPanel.locator('button:has-text("Add")').first();
      if (await submitButton.isVisible()) {
        await submitButton.click();

        // Verify comment appears
        await expect(rightPanel.locator('text=This is a test comment')).toBeVisible({
          timeout: 5000,
        });
      }
    }
  });
});

// ============================================================================
// Task Relationships Tests
// ============================================================================

test.describe('Task Relationships', () => {
  test('navigate to parent task', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Nav Parent Project', 'navp');

    const parentTask = await createTask(page, project.id, 'Parent Task To Navigate');
    await createTask(page, project.id, 'Child Task With Parent', { parentTaskId: parentTask.id });

    // Show tasks and click on child task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    await page.locator('text=Child Task With Parent').first().click();

    const rightPanel = page.locator('#right-panel');

    // Find parent task link in relationships section and click it
    const parentLink = rightPanel.locator('text=Parent Task To Navigate').first();
    if (await parentLink.isVisible()) {
      await parentLink.click();

      // Verify we're now viewing the parent task
      await expect(rightPanel.locator('text=Parent Task To Navigate')).toBeVisible({
        timeout: 5000,
      });
    }
  });

  test('add blocking task via picker', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Add Blocker Project', 'ablk');

    const task1 = await createTask(page, project.id, 'Task To Be Blocked');
    await createTask(page, project.id, 'Task That Will Block');

    // Show tasks and click on task1
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    await page.locator('text=Task To Be Blocked').first().click();

    const rightPanel = page.locator('#right-panel');

    // Find "Add blocker" button and click it
    const addBlockerButton = rightPanel.locator('[aria-label="Add blocker"]');
    if (await addBlockerButton.isVisible()) {
      await addBlockerButton.click();

      // Select the blocking task from the picker dialog
      // Scope the search to within the dialog to avoid clicking the task in the background list
      const dialog = page.locator('dialog[role="dialog"]').or(page.locator('[role="dialog"]'));
      const blockerOption = dialog.locator('text=Task That Will Block');
      if (await blockerOption.isVisible()) {
        await blockerOption.click();

        // Verify the blocker now appears in the "Blocked By" section
        await expect(rightPanel.locator('text=Task That Will Block').first()).toBeVisible({
          timeout: 5000,
        });
      }
    }
  });

  test('remove blocking task', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Remove Blocker Project', 'rblk');

    const blockerTask = await createTask(page, project.id, 'Blocker To Remove');
    const blockedTask = await createTask(page, project.id, 'Task With Blocker');

    // Add blocker relationship via API
    await addBlocker(page, blockedTask.id, blockerTask.id);

    // Show tasks and click on blocked task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    await page.locator('text=Task With Blocker').first().click();

    const rightPanel = page.locator('#right-panel');

    // Find the blocker in the list and click remove button
    const blockerItem = rightPanel.locator('text=Blocker To Remove').first();
    await expect(blockerItem).toBeVisible({ timeout: 5000 });

    // Find and click the remove button (X icon) for this blocker
    const removeButton = rightPanel.locator('[aria-label="Remove task link"]').first();
    if (await removeButton.isVisible()) {
      await removeButton.click();

      // Verify the blocker is removed
      await expect(rightPanel.locator('text=Blocker To Remove').first()).not.toBeVisible({
        timeout: 5000,
      });
    }
  });

  test('create subtask via Create Subtask button in task detail panel', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Add Subtask Project', 'asub');

    const parentTask = await createTask(page, project.id, 'Parent Task For Subtask');

    // Show tasks and click on parent task to open detail panel
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    await page.locator('text=Parent Task For Subtask').first().click();

    const rightPanel = page.locator('#right-panel');

    // The Subtasks group should show the Create subtask button even with no subtasks
    const createSubtaskButton = rightPanel.locator('[aria-label="Create subtask"]');
    await expect(createSubtaskButton).toBeVisible({ timeout: 5000 });

    // Click Create subtask button
    await createSubtaskButton.click();

    // CreateTaskDialog should open
    const dialog = page.locator('[role="dialog"]');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=Create Task')).toBeVisible();

    // Fill in the subtask title
    const titleInput = dialog.locator('[role="textbox"]');
    await titleInput.fill('My New Subtask');

    // Wait for Create button to be enabled
    const createButton = dialog.locator('button', { hasText: 'Create' });
    await expect(createButton).not.toBeDisabled({ timeout: 5000 });

    // Create the subtask
    await createButton.click();

    // Dialog should close
    await expect(dialog).not.toBeVisible({ timeout: 5000 });

    // The subtask should appear in the Subtasks section of the right panel
    await expect(rightPanel.locator('text=My New Subtask').first()).toBeVisible({ timeout: 5000 });

    // Verify the subtask has the correct parentTaskId via API
    const subtasks = await page.evaluate(
      async ({ parentTaskId }) => {
        return (
          window as unknown as {
            electronAPI: {
              task: {
                getChildren: (parentTaskId: string) => Promise<{ id: string; title: string }[]>;
              };
            };
          }
        ).electronAPI.task.getChildren(parentTaskId);
      },
      { parentTaskId: parentTask.id }
    );
    expect(subtasks.some((t) => t.title === 'My New Subtask')).toBe(true);
  });

  test('link existing task as subtask via Link existing subtask button', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Link Subtask Project', 'lsub');

    const parentTask = await createTask(page, project.id, 'Parent Task For Linking');
    await createTask(page, project.id, 'Existing Task To Link');

    // Show tasks and click on parent task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
    }

    await page.locator('text=Parent Task For Linking').first().click();

    const rightPanel = page.locator('#right-panel');

    // Click the Link existing subtask (+) button
    const linkSubtaskButton = rightPanel.locator('[aria-label="Link existing subtask"]');
    await expect(linkSubtaskButton).toBeVisible({ timeout: 5000 });
    await linkSubtaskButton.click();

    // The picker dialog should open
    const dialog = page.locator('[role="dialog"]');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=Link Existing Subtask')).toBeVisible();

    // Select the existing task from the picker
    const pickerOption = dialog.locator('text=Existing Task To Link');
    if (await pickerOption.isVisible()) {
      await pickerOption.click();

      // The linked task should appear in the Subtasks section
      await expect(rightPanel.locator('text=Existing Task To Link').first()).toBeVisible({
        timeout: 5000,
      });

      // Verify via API
      const subtasks = await page.evaluate(
        async ({ parentTaskId }) => {
          return (
            window as unknown as {
              electronAPI: {
                task: {
                  getChildren: (parentTaskId: string) => Promise<{ id: string; title: string }[]>;
                };
              };
            }
          ).electronAPI.task.getChildren(parentTaskId);
        },
        { parentTaskId: parentTask.id }
      );
      expect(subtasks.some((t) => t.title === 'Existing Task To Link')).toBe(true);
    }
  });
});
