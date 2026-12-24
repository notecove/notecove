/**
 * E2E tests: warn before changing a task's state with an unsaved comment draft (GH #79)
 *
 * Typing a draft comment, reply, or comment edit and then changing the task's
 * state via the State dropdown must not silently proceed -- the user should
 * be warned, with the option to cancel or go ahead anyway. The warning can be
 * turned off via a preference (default on).
 */

import type { Locator } from '@playwright/test';
import { test, expect, type Page } from './fixtures';
import { waitForEditorReady, waitForDialog, waitForDialogClosed } from './utils/e2e-wait-helpers';

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page);
});

interface TaskApi {
  electronAPI: {
    sd: { list: () => Promise<{ id: string }[]> };
    project: {
      create: (input: {
        name: string;
        slugPrefix: string;
        sdId: string;
      }) => Promise<{ id: string }>;
    };
    task: {
      create: (input: { projectId: string; title: string }) => Promise<{ id: string }>;
      get: (taskId: string) => Promise<{ stateId: string } | null>;
    };
    appState: {
      set: (key: string, value: string) => Promise<void>;
    };
  };
}

async function createTask(page: Page, title: string, slugPrefix: string): Promise<string> {
  return page.evaluate(
    async ({ title, slugPrefix }) => {
      const api = (window as unknown as TaskApi).electronAPI;
      const sdId = (await api.sd.list())[0]?.id ?? '';
      const project = await api.project.create({ name: `${title} project`, slugPrefix, sdId });
      const task = await api.task.create({ projectId: project.id, title });
      return task.id;
    },
    { title, slugPrefix }
  );
}

async function getTaskStateId(page: Page, taskId: string): Promise<string | undefined> {
  return page.evaluate(async (id) => {
    const task = await (window as unknown as TaskApi).electronAPI.task.get(id);
    return task?.stateId;
  }, taskId);
}

async function setWarnPreference(page: Page, enabled: boolean): Promise<void> {
  await page.evaluate(
    async (value) => {
      await (window as unknown as TaskApi).electronAPI.appState.set(
        'warnOnTaskStateChangeWithUnsavedComment',
        value
      );
    },
    enabled ? 'true' : 'false'
  );
}

async function openTask(page: Page, taskId: string): Promise<void> {
  const card = page.locator(`[data-testid="task-card-${taskId}"]`);
  await card.waitFor({ state: 'visible', timeout: 15000 });
  await card.click();
  await expect(page.locator('[data-testid="task-detail-panel"]')).toBeVisible({ timeout: 10000 });
}

/** Opens the State dropdown and picks the option by visible name (e.g. "Doing"). */
async function selectState(page: Page, detail: Locator, stateName: string): Promise<void> {
  await detail.locator('#task-state').click();
  await page.locator(`[role="option"]:has-text("${stateName}")`).click();
}

test.describe('Unsaved comment warning on task state change', () => {
  test('shows the warning dialog; Cancel leaves the state unchanged', async ({ page }) => {
    const taskId = await createTask(page, 'Cancel State Change Task', 'csc');
    await openTask(page, taskId);

    const detail = page.locator('[data-testid="task-detail-panel"]');
    const commentBox = detail.getByRole('textbox', { name: 'Add a comment' });
    await commentBox.fill('An unsaved draft comment');

    await selectState(page, detail, 'Doing');

    await waitForDialog(page);
    const dialog = page.getByRole('dialog', { name: 'Unsaved Comment' });
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await waitForDialogClosed(page);

    expect(await getTaskStateId(page, taskId)).toBe('todo');
    await expect(commentBox).toHaveText('An unsaved draft comment');
  });

  test('Change State Anyway applies the state change and keeps the draft text', async ({
    page,
  }) => {
    const taskId = await createTask(page, 'Change Anyway State Task', 'cas');
    await openTask(page, taskId);

    const detail = page.locator('[data-testid="task-detail-panel"]');
    const commentBox = detail.getByRole('textbox', { name: 'Add a comment' });
    await commentBox.fill('Keep this draft');

    await selectState(page, detail, 'Doing');

    await waitForDialog(page);
    const dialog = page.getByRole('dialog', { name: 'Unsaved Comment' });
    await dialog.getByRole('button', { name: 'Change State Anyway' }).click();
    await waitForDialogClosed(page);

    await expect(async () => {
      expect(await getTaskStateId(page, taskId)).toBe('doing');
    }).toPass({ timeout: 10000 });
    await expect(commentBox).toHaveText('Keep this draft');
  });

  test('applies the state change immediately with no dialog when there is no unsaved draft', async ({
    page,
  }) => {
    const taskId = await createTask(page, 'No Draft State Task', 'nds');
    await openTask(page, taskId);

    const detail = page.locator('[data-testid="task-detail-panel"]');
    await selectState(page, detail, 'Doing');

    await expect(async () => {
      expect(await getTaskStateId(page, taskId)).toBe('doing');
    }).toPass({ timeout: 10000 });
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
  });

  test('applies the state change immediately with no dialog when the preference is off', async ({
    page,
  }) => {
    await setWarnPreference(page, false);
    const taskId = await createTask(page, 'Preference Off State Task', 'pof');
    await openTask(page, taskId);

    const detail = page.locator('[data-testid="task-detail-panel"]');
    const commentBox = detail.getByRole('textbox', { name: 'Add a comment' });
    await commentBox.fill('Draft that will be bypassed');

    await selectState(page, detail, 'Doing');

    await expect(async () => {
      expect(await getTaskStateId(page, taskId)).toBe('doing');
    }).toPass({ timeout: 10000 });
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
  });
});
