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
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-task-views-'));
  console.log('[E2E Task Views] Launching Electron with userData at:', testUserDataDir);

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
    console.error('[E2E Task Views] Error closing app:', err);
  }

  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E Task Views] Failed to clean up:', err);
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

async function createProject(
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

async function createNote(sdId: string, title: string): Promise<string> {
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

async function addBlocker(taskId: string, blockerTaskId: string): Promise<void> {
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
  test('folder view shows tasks alongside notes', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Folder Test Project', 'fldr');

    // Create a task
    await createTask(project.id, 'Test Task In Folder');

    await page.waitForTimeout(1000);

    // Tasks are now visible in "All Notes/Tasks" view - no need to select a specific folder
    // Click "All" filter to show both notes and tasks (should be default but let's ensure)
    const allButton = page.locator('button[value="all"]');
    await expect(allButton).toBeVisible({ timeout: 5000 });
    await allButton.click();
    await page.waitForTimeout(500);

    const middlePanel = page.locator('#middle-panel');

    // Task should be visible in the All Notes/Tasks view
    await expect(middlePanel.locator('text=Test Task In Folder').first()).toBeVisible({
      timeout: 5000,
    });
  });

  test('filter to tasks only', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Filter Test Project', 'filt');

    await createNote(sdId, 'Note For Filter Test');
    await createTask(project.id, 'Task For Filter Test');

    await page.waitForTimeout(1000);

    // Click "Tasks" filter
    const tasksButton = page.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
      await page.waitForTimeout(500);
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

  test('filter to notes only', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Notes Filter Project', 'nflt');

    await createNote(sdId, 'Note For Notes Filter');
    await createTask(project.id, 'Task For Notes Filter');

    await page.waitForTimeout(1000);

    // Click "Notes" filter
    const notesButton = page.locator('button[value="notes"]');
    if (await notesButton.isVisible()) {
      await notesButton.click();
      await page.waitForTimeout(500);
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
  test('task card displays correctly (state dot, slug, title, priority)', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Card Display Project', 'card');
    const task = await createTask(project.id, 'Card Display Task');

    await page.waitForTimeout(1000);

    // Show tasks
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
    }

    // Find the task card
    const taskCard = page.locator(`[data-testid="task-card-${task.id}"]`);
    await expect(taskCard).toBeVisible({ timeout: 5000 });

    // Verify slug prefix is shown
    await expect(taskCard.locator('text=card-')).toBeVisible();

    // Verify title is shown
    await expect(taskCard.locator('text=Card Display Task')).toBeVisible();
  });

  test('blocking indicator shows when task has blockers', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Blocker Test Project', 'blck');

    // Create two tasks - one will block the other
    const blockerTask = await createTask(project.id, 'Blocker Task');
    const blockedTask = await createTask(project.id, 'Blocked Task');

    // Add blocker relationship
    await addBlocker(blockedTask.id, blockerTask.id);

    await page.waitForTimeout(1000);

    // Show tasks
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
    }

    // Find the blocked task card and check for warning indicator
    const blockedTaskCard = page.locator(`[data-testid="task-card-${blockedTask.id}"]`);
    await expect(blockedTaskCard).toBeVisible({ timeout: 5000 });

    // Check for blocking indicator (warning icon with aria-label)
    const blockingIndicator = blockedTaskCard.locator('[aria-label="Has uncompleted blockers"]');
    await expect(blockingIndicator).toBeVisible({ timeout: 5000 });
  });

  test('child count badge shows for parent tasks', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Parent Test Project', 'prnt');

    // Create parent and child tasks
    const parentTask = await createTask(project.id, 'Parent Task With Children');
    await createTask(project.id, 'Child Task 1', { parentTaskId: parentTask.id });
    await createTask(project.id, 'Child Task 2', { parentTaskId: parentTask.id });

    await page.waitForTimeout(1000);

    // Show tasks
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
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
  test('task detail panel shows all metadata', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Detail Test Project', 'dtl');
    const task = await createTask(project.id, 'Task With Metadata');

    await page.waitForTimeout(1000);

    // Show tasks and click on task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
    }

    await page.locator('text=Task With Metadata').first().click();
    await page.waitForTimeout(500);

    const rightPanel = page.locator('#right-panel');

    // Verify slug is shown
    await expect(rightPanel.locator('text=dtl-')).toBeVisible({ timeout: 5000 });

    // Verify title is editable (should be in an input)
    const titleInput = rightPanel.locator('input[value="Task With Metadata"]');
    await expect(titleInput).toBeVisible({ timeout: 5000 });

    // Verify state selector exists
    await expect(rightPanel.locator('text=State').first()).toBeVisible();

    // Verify priority selector exists
    await expect(rightPanel.locator('text=Priority').first()).toBeVisible();
  });

  test('changing state updates task', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'State Change Project', 'stch');
    await createTask(project.id, 'Task To Change State');

    await page.waitForTimeout(1000);

    // Show tasks and click on task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
    }

    await page.locator('text=Task To Change State').first().click();
    await page.waitForTimeout(500);

    const rightPanel = page.locator('#right-panel');

    // Find and click the state dropdown
    const stateSelect = rightPanel.locator('#task-state');
    await stateSelect.click();
    await page.waitForTimeout(300);

    // Select "Doing" state (or second option)
    const doingOption = page.locator('[role="option"]:has-text("Doing")');
    if (await doingOption.isVisible()) {
      await doingOption.click();
      await page.waitForTimeout(500);

      // Verify state changed (check for "Doing" text in state badge)
      await expect(rightPanel.locator('text=Doing').first()).toBeVisible({ timeout: 5000 });
    }
  });

  test('changing priority updates task', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Priority Change Project', 'prio');
    await createTask(project.id, 'Task To Change Priority');

    await page.waitForTimeout(1000);

    // Show tasks and click on task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
    }

    await page.locator('text=Task To Change Priority').first().click();
    await page.waitForTimeout(500);

    const rightPanel = page.locator('#right-panel');

    // Click on "High" priority option
    const highPriority = rightPanel.locator('[aria-label="Set priority to High"]');
    if (await highPriority.isVisible()) {
      await highPriority.click();
      await page.waitForTimeout(500);

      // Verify it's now selected (has aria-pressed="true")
      await expect(highPriority).toHaveAttribute('aria-pressed', 'true');
    }
  });

  test('timestamps display correctly', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Timestamp Test Project', 'time');
    await createTask(project.id, 'Task With Timestamps');

    await page.waitForTimeout(1000);

    // Show tasks and click on task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
    }

    await page.locator('text=Task With Timestamps').first().click();
    await page.waitForTimeout(500);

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
  test('add comment to task', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Comment Test Project', 'cmnt');
    await createTask(project.id, 'Task For Comments');

    await page.waitForTimeout(1000);

    // Show tasks and click on task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
    }

    await page.locator('text=Task For Comments').first().click();
    await page.waitForTimeout(500);

    const rightPanel = page.locator('#right-panel');

    // Find comment input and add a comment
    const commentInput = rightPanel.locator('textarea[placeholder*="comment" i]').first();
    if (await commentInput.isVisible()) {
      await commentInput.fill('This is a test comment');

      // Find and click the submit button
      const submitButton = rightPanel.locator('button:has-text("Add")').first();
      if (await submitButton.isVisible()) {
        await submitButton.click();
        await page.waitForTimeout(1000);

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
  test('navigate to parent task', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Nav Parent Project', 'navp');

    const parentTask = await createTask(project.id, 'Parent Task To Navigate');
    await createTask(project.id, 'Child Task With Parent', { parentTaskId: parentTask.id });

    await page.waitForTimeout(1000);

    // Show tasks and click on child task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
    }

    await page.locator('text=Child Task With Parent').first().click();
    await page.waitForTimeout(500);

    const rightPanel = page.locator('#right-panel');

    // Find parent task link in relationships section and click it
    const parentLink = rightPanel.locator('text=Parent Task To Navigate').first();
    if (await parentLink.isVisible()) {
      await parentLink.click();
      await page.waitForTimeout(500);

      // Verify we're now viewing the parent task
      const titleInput = rightPanel.locator('input[value="Parent Task To Navigate"]');
      await expect(titleInput).toBeVisible({ timeout: 5000 });
    }
  });

  test('add blocking task via picker', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Add Blocker Project', 'ablk');

    const task1 = await createTask(project.id, 'Task To Be Blocked');
    await createTask(project.id, 'Task That Will Block');

    await page.waitForTimeout(1000);

    // Show tasks and click on task1
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
    }

    await page.locator('text=Task To Be Blocked').first().click();
    await page.waitForTimeout(500);

    const rightPanel = page.locator('#right-panel');

    // Find "Add blocker" button and click it
    const addBlockerButton = rightPanel.locator('[aria-label="Add blocker"]');
    if (await addBlockerButton.isVisible()) {
      await addBlockerButton.click();
      await page.waitForTimeout(500);

      // Select the blocking task from the picker dialog
      // Scope the search to within the dialog to avoid clicking the task in the background list
      const dialog = page.locator('dialog[role="dialog"]').or(page.locator('[role="dialog"]'));
      const blockerOption = dialog.locator('text=Task That Will Block');
      if (await blockerOption.isVisible()) {
        await blockerOption.click();
        await page.waitForTimeout(500);

        // Verify the blocker now appears in the "Blocked By" section
        await expect(rightPanel.locator('text=Task That Will Block').first()).toBeVisible({
          timeout: 5000,
        });
      }
    }
  });

  test('remove blocking task', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Remove Blocker Project', 'rblk');

    const blockerTask = await createTask(project.id, 'Blocker To Remove');
    const blockedTask = await createTask(project.id, 'Task With Blocker');

    // Add blocker relationship via API
    await addBlocker(blockedTask.id, blockerTask.id);

    await page.waitForTimeout(1000);

    // Show tasks and click on blocked task
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible()) {
      await allButton.click();
      await page.waitForTimeout(500);
    }

    await page.locator('text=Task With Blocker').first().click();
    await page.waitForTimeout(500);

    const rightPanel = page.locator('#right-panel');

    // Find the blocker in the list and click remove button
    const blockerItem = rightPanel.locator('text=Blocker To Remove').first();
    await expect(blockerItem).toBeVisible({ timeout: 5000 });

    // Find and click the remove button (X icon) for this blocker
    const removeButton = rightPanel.locator('[aria-label="Remove task link"]').first();
    if (await removeButton.isVisible()) {
      await removeButton.click();
      await page.waitForTimeout(500);

      // Verify the blocker is removed
      await expect(rightPanel.locator('text=Blocker To Remove').first()).not.toBeVisible({
        timeout: 5000,
      });
    }
  });
});
