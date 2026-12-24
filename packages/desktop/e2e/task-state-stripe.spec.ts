/**
 * E2E: the task pane header shows a left stripe in the task's state colour and
 * it updates live when the state changes from outside the pane (CLI / agent) (GH #52).
 */

import { test, expect } from './fixtures';
import { waitForAppReady } from './utils/e2e-wait-helpers';
import {
  getFirstSdId,
  createProject,
  createTask,
  cliRequest,
  getTestSocketPath,
} from './cross-machine-sync-helpers';
import { scanPage, formatViolations } from './utils/axe-scan';

/** Convert '#rrggbb' to the 'rgb(r, g, b)' form used by computed styles. */
function hexToRgb(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

test.describe('task pane state stripe', () => {
  test.setTimeout(120000);

  test('header stripe follows the task state colour live', async ({ launchInstance }) => {
    const name = `task-stripe-${Date.now()}`;
    const { app, window: main } = await launchInstance({ name, timeout: 60000 });
    await waitForAppReady(main);
    // Double-click opens a tab by default on macOS; force the minimal-window path.
    await main.evaluate(async () => {
      await window.electronAPI.appState.set('openIn', 'window');
    });

    const sdId = await getFirstSdId(main);
    const project = await createProject(main, sdId, 'Stripe Project', 'STR');
    const task = await createTask(main, project.id, 'Stripe Task');

    const states = await main.evaluate(
      (projectId) => window.electronAPI.project.getStates(projectId),
      project.id
    );
    const initial = states.find((s) => s.id === task.stateId);
    const target = states.find((s) => s.color !== initial?.color);
    if (!initial || !target) {
      throw new Error('Need two project states with different colours');
    }

    const tasksButton = main.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
    }
    const card = main.locator(`[data-testid="task-card-${task.id}"]`);
    await expect(card).toBeVisible({ timeout: 10000 });

    const windowPromise = app.waitForEvent('window', { timeout: 10000 });
    await card.dblclick();
    const taskWindow = await windowPromise;

    const header = taskWindow.getByTestId('task-detail-header');
    await expect(header).toBeVisible({ timeout: 10000 });
    await expect(header).toHaveCSS('border-left-width', '4px');
    await expect(header).toHaveCSS('border-left-color', hexToRgb(initial.color));

    // State changes from outside the pane (what an agent / the CLI does)
    const res = await cliRequest(getTestSocketPath(name), 'PATCH', `/cli/tasks/${task.id}`, {
      stateId: target.id,
    });
    expect(res.statusCode).toBe(200);

    await expect(header).toHaveCSS('border-left-color', hexToRgb(target.color), {
      timeout: 20000,
    });

    const violations = await scanPage(taskWindow);
    expect(violations, formatViolations(violations)).toEqual([]);
  });
});
