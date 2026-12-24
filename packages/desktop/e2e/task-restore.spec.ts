/**
 * E2E test: Task selection should be restored after app restart.
 *
 * When the user selects a task and quits, the task should reappear in the
 * TaskDetailPanel (not the note editor) on next launch.
 */

import { test, expect, electron, MAIN_PATH, clearMacOSSavedState } from './fixtures';
import { SD_INIT_SETTLE } from './utils/e2e-wait-helpers';

test.describe('Task Restore on Restart', () => {
  test.setTimeout(120000);

  test('task selected before quit is restored in TaskDetailPanel on relaunch', async ({
    testUserDataDir,
  }) => {
    clearMacOSSavedState();

    // ── Launch 1: create project + task, select the task, quit ──
    let electronApp = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`],
      env: { ...process.env, NODE_ENV: 'test', E2E_HEADLESS: '1' },
      timeout: 60000,
    });
    let page = await electronApp.firstWindow();
    await page.waitForSelector('body', { timeout: 10000 });

    // Wait for SD to initialise
    await page.waitForTimeout(SD_INIT_SETTLE);

    // Disable the "Did you know?" tip dialog so it can't block UI interactions
    await page.evaluate(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (window as any).electronAPI.appState.set('didjaKnow:disabled', 'true');
    });
    const tipDialog = page.locator('[aria-label="Did you know?"]');
    if (await tipDialog.isVisible({ timeout: 500 }).catch(() => false)) {
      await page.keyboard.press('Escape');
      await tipDialog.waitFor({ state: 'hidden', timeout: 3000 });
    }

    // Create a project via IPC
    const sdId: string = await page.evaluate(() =>
      (
        window as unknown as {
          electronAPI: { sd: { list: () => Promise<{ id: string }[]> } };
        }
      ).electronAPI.sd
        .list()
        .then((sds: { id: string }[]) => sds[0]?.id ?? '')
    );
    expect(sdId).toBeTruthy();

    const projectId: string = await page.evaluate(
      async ({ sdId }) => {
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
          name: 'Restore Test Project',
          slugPrefix: 'rtp',
          sdId,
        });
        return project.id;
      },
      { sdId }
    );

    // Create a task
    const taskTitle = 'Task That Should Restore';
    await page.evaluate(
      async ({ projectId, title }) => {
        await (
          window as unknown as {
            electronAPI: {
              task: {
                create: (input: { projectId: string; title: string }) => Promise<unknown>;
              };
            };
          }
        ).electronAPI.task.create({ projectId, title });
      },
      { projectId, title: taskTitle }
    );

    // Navigate to All view and click the task to select it
    const allButton = page.locator('button[value="all"]');
    if (await allButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await allButton.click();
    }

    const taskElement = page.locator(`text=${taskTitle}`).first();
    await expect(taskElement).toBeVisible({ timeout: 5000 });
    await taskElement.click();

    // Verify the TaskDetailPanel is showing
    const rightPanel = page.locator('#right-panel');
    await expect(rightPanel.locator(`text=${taskTitle}`)).toBeVisible({ timeout: 5000 });

    // Wait for task selection report and state save to propagate
    await page.waitForTimeout(3000 + SD_INIT_SETTLE);

    // Quit the app (triggers will-quit → saves window state)
    await electronApp.evaluate(async ({ app }) => {
      app.quit();
    });
    await Promise.race([
      electronApp.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 10000)),
    ]).catch(() => {
      /* ignore close race */
    });

    // ── Launch 2: verify the task is restored in TaskDetailPanel ──
    electronApp = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`],
      env: { ...process.env, NODE_ENV: 'test', E2E_HEADLESS: '1' },
      timeout: 60000,
    });
    page = await electronApp.firstWindow();
    await page.waitForSelector('body', { timeout: 10000 });

    // The task should be visible in the TaskDetailPanel (right panel),
    // NOT in the note editor.
    const restoredRightPanel = page.locator('#right-panel');
    await expect(restoredRightPanel.locator(`text=${taskTitle}`)).toBeVisible({ timeout: 15000 });

    // Verify it's the task detail panel (not note editor) by checking for
    // the delete task button which only exists in TaskDetailPanel
    await expect(page.locator('[aria-label="Delete task"]')).toBeVisible({ timeout: 5000 });

    // Clean up
    await electronApp.evaluate(async ({ app }) => {
      app.quit();
    });
    await electronApp.close().catch(() => {});
    clearMacOSSavedState();
  });
});
