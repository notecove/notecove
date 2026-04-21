/**
 * E2E tests for project list ordering persistence across app restarts.
 *
 * Regression test for the bug where project ordering set via drag-and-drop
 * was lost after restarting the app.
 *
 * Root cause: the CRDT disk write in handleReorderProjects was fire-and-forget;
 * if the app closed before it completed, the next launch loaded the old CRDT
 * state from disk and overwrote the SQLite sort_order values.
 *
 * Fix: handleReorderProjects now explicitly awaits persistProjectsToDisk()
 * before returning, guaranteeing the disk state is updated.
 */

import { test, expect } from './fixtures';
import { mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { getFirstSdId, createProject, listProjects } from './cross-machine-sync-helpers';
import { restartApp } from './utils/multi-instance-helpers';
import { waitForAppReady } from './utils/e2e-wait-helpers';

/**
 * Reorder projects via the IPC API (mirrors what the drag-and-drop UI does)
 */
async function reorderProjects(
  window: import('./fixtures').Page,
  sdId: string,
  projectIds: string[]
): Promise<void> {
  return window.evaluate(
    async ({ sdId, projectIds }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = window as any;
      return api.electronAPI.project.reorder(sdId, projectIds);
    },
    { sdId, projectIds }
  );
}

test.describe.serial('project ordering persistence across restarts', () => {
  test.setTimeout(120000);

  test('project order set via reorder IPC persists after app restart', async ({
    launchInstance,
  }) => {
    const sharedUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-proj-reorder-'));

    // ── First launch: create projects and reorder ─────────────────────────
    const inst1 = await launchInstance({
      userDataDir: sharedUserDataDir,
      name: 'proj-reorder-01',
      timeout: 60000,
    });
    await waitForAppReady(inst1.window);

    const sdId = await getFirstSdId(inst1.window);

    // Create 3 projects
    const projA = await createProject(inst1.window, sdId, 'Alpha Project', 'ALP');
    const projB = await createProject(inst1.window, sdId, 'Beta Project', 'BET');
    const projC = await createProject(inst1.window, sdId, 'Gamma Project', 'GAM');

    // Initial order by creation: A, B, C
    const initial = await listProjects(inst1.window, sdId);
    const initialIds = initial
      .filter((p) => [projA.id, projB.id, projC.id].includes(p.id))
      .map((p) => p.id);
    expect(initialIds).toHaveLength(3);

    // Reorder to: C, A, B
    const newOrder = [projC.id, projA.id, projB.id];
    await reorderProjects(inst1.window, sdId, newOrder);

    // Verify the order in the current session
    const afterReorder = await listProjects(inst1.window, sdId);
    const afterIds = afterReorder
      .filter((p) => [projA.id, projB.id, projC.id].includes(p.id))
      .map((p) => p.id);
    expect(afterIds).toEqual(newOrder);

    // ── Restart the app ───────────────────────────────────────────────────
    const restarted = await restartApp(inst1.app, sharedUserDataDir, {
      NODE_ENV: 'test',
      E2E_HEADLESS: '1',
      INSTANCE_ID: 'proj-reorder-restart',
      E2E_SUPPRESS_STARTUP_TIPS: '1',
    });

    await waitForAppReady(restarted.window);

    // ── Verify order survived the restart ────────────────────────────────
    const afterRestart = await listProjects(restarted.window, sdId);
    const restartIds = afterRestart
      .filter((p) => [projA.id, projB.id, projC.id].includes(p.id))
      .map((p) => p.id);

    expect(restartIds).toEqual(newOrder);

    await restarted.app.close();
  });
});
