/**
 * Notification Rule Multi-Instance E2E Tests (gh#124 Phase 7)
 *
 * Notification rules are stored per-instance in local SQLite (NotificationRuleRepository),
 * not synced via CRDT, so each instance that should notify needs its own copy of a matching
 * rule. These tests verify the two halves of the ADR's multi-instance intent that unit tests
 * alone can't cover:
 *
 * 1. A task-state transition made via the UI on one instance, once it propagates via CRDT/
 *    activity-log sync to a second instance sharing the same Storage Directory, fires a
 *    notification on the *receiving* instance (origin 'sync') but never on the instance that
 *    made the edit itself (origin 'ui' is always skipped by NotificationEvaluator).
 * 2. When a receiving instance is offline for a transition and only learns about it via the
 *    bulk catch-up replay on its next cold start (origin 'catchup'), a rule with
 *    notifyOnCatchup=false must skip it while an otherwise-identical rule with
 *    notifyOnCatchup=true must still fire — exercising the isInitialSync -> origin plumbing
 *    fix in sd-watcher-callbacks.ts end-to-end, not just at the unit level.
 */

import { test, expect } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  getProject,
  createProject,
  listTasks,
  getProjectStates,
  updateTaskState,
} from './cross-machine-sync-helpers';
import { restartApp } from './utils/multi-instance-helpers';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';
import type { ElectronApplication, Page } from './fixtures';

interface NotificationCall {
  title: string;
}

async function installNotificationSpy(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ Notification }) => {
    (
      globalThis as unknown as { __notecoveNotificationCalls: NotificationCall[] }
    ).__notecoveNotificationCalls = [];
    Notification.isSupported = () => true;
    const originalShow = Notification.prototype.show;
    Notification.prototype.show = function (this: Electron.Notification, ...args: []) {
      (
        globalThis as unknown as { __notecoveNotificationCalls: NotificationCall[] }
      ).__notecoveNotificationCalls.push({ title: this.title });
      return originalShow.apply(this, args);
    };
  });
}

function getNotificationCallCount(app: ElectronApplication): Promise<number> {
  return app.evaluate(
    () =>
      (globalThis as unknown as { __notecoveNotificationCalls?: NotificationCall[] })
        .__notecoveNotificationCalls?.length ?? 0
  );
}

function getNotificationCalls(app: ElectronApplication): Promise<NotificationCall[]> {
  return app.evaluate(
    () =>
      (globalThis as unknown as { __notecoveNotificationCalls: NotificationCall[] })
        .__notecoveNotificationCalls
  );
}

async function createTaskWithState(
  window: Page,
  projectId: string,
  title: string
): Promise<{ id: string; title: string; stateId: string }> {
  return window.evaluate(
    async ({ projectId, title }) =>
      window.electronAPI.task.create({ projectId, title }) as Promise<{
        id: string;
        title: string;
        stateId: string;
      }>,
    { projectId, title }
  );
}

async function createRule(
  window: Page,
  projectId: string,
  name: string,
  toStateId: string,
  notifyOnCatchup: boolean
): Promise<void> {
  await window.evaluate(
    async ({ projectId, name, toStateId, notifyOnCatchup }) => {
      await window.electronAPI.notificationRule.create({
        projectId,
        name,
        fromFilterJson: null,
        toFilterJson: JSON.stringify({ stateIds: [toStateId] }),
        notifyOnCatchup,
        enabled: true,
      });
    },
    { projectId, name, toStateId, notifyOnCatchup }
  );
}

test.describe.serial('Notification rule multi-instance', () => {
  test.setTimeout(300000);

  test('fires on the receiving instance for a sync-originated transition, never on the instance that made the UI edit', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-notif-multi-'));
    try {
      const inst1 = await launchInstance({ name: 'notif-multi-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'notif-multi-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      await installNotificationSpy(inst1.app);
      await installNotificationSpy(inst2.app);

      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Notif Multi Live Test', 'nmlt');

      await expect(async () => {
        expect(await getProject(inst2.window, project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      const states = await getProjectStates(inst1.window, project.id);
      if (states.length < 2) {
        throw new Error(`Expected at least 2 project states, got ${states.length}`);
      }

      const task = await createTaskWithState(inst1.window, project.id, 'Live Sync Notif Task');
      const initialStateId = task.stateId;
      const targetState = states.find((s) => s.id !== initialStateId);
      if (!targetState) {
        throw new Error('No available target state different from task initial state');
      }

      await expect(async () => {
        const tasks2 = await listTasks(inst2.window, project.id);
        expect(tasks2.find((t) => t.id === task.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      // Rule only needs to exist on the receiving instance (inst2) — rules are local-only,
      // not CRDT-synced, so inst1 never evaluates one for its own UI edit regardless.
      await createRule(inst2.window, project.id, 'Live Sync Alert', targetState.id, false);

      expect(await getNotificationCallCount(inst1.app)).toBe(0);
      expect(await getNotificationCallCount(inst2.app)).toBe(0);

      // UI-originated transition on instance 1.
      await updateTaskState(inst1.window, task.id, targetState.id);

      // Receiving instance (sync origin) should fire once the coalescing window flushes.
      await expect.poll(() => getNotificationCallCount(inst2.app), { timeout: 20000 }).toBe(1);
      const calls = await getNotificationCalls(inst2.app);
      expect(calls[0]?.title).toBe('Live Sync Alert');

      // The instance that made the edit itself must never fire (origin 'ui' is always skipped).
      expect(await getNotificationCallCount(inst1.app)).toBe(0);
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('notifyOnCatchup=false skips, and notifyOnCatchup=true fires for, a transition missed while offline', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-notif-catchup-'));
    try {
      const inst1 = await launchInstance({
        name: 'notif-catchup-01',
        storageDir: sharedStorageDir,
      });
      const inst2Name = 'notif-catchup-02';
      const inst2 = await launchInstance({ name: inst2Name, storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const sdId = await getFirstSdId(inst1.window);
      const project = await createProject(inst1.window, sdId, 'Notif Catchup Test', 'ncat');

      await expect(async () => {
        expect(await getProject(inst2.window, project.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      const states = await getProjectStates(inst1.window, project.id);
      if (states.length < 2) {
        throw new Error(`Expected at least 2 project states, got ${states.length}`);
      }

      const task = await createTaskWithState(inst1.window, project.id, 'Catchup Notif Task');
      const initialStateId = task.stateId;
      const targetState = states.find((s) => s.id !== initialStateId);
      if (!targetState) {
        throw new Error('No available target state different from task initial state');
      }

      await expect(async () => {
        const tasks2 = await listTasks(inst2.window, project.id);
        expect(tasks2.find((t) => t.id === task.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      // Both rules live on instance 2 (the one that will go offline then catch up).
      await createRule(inst2.window, project.id, 'Catchup Off Alert', targetState.id, false);
      await createRule(inst2.window, project.id, 'Catchup On Alert', targetState.id, true);

      // Take instance 2 offline, then make the transition on instance 1 while it's down.
      await inst2.app.close();

      await updateTaskState(inst1.window, task.id, targetState.id);
      // Let the activity-log entry and CRDT update settle on disk before instance 2 comes
      // back and performs its startup catch-up read.
      await inst1.window.waitForTimeout(CRDT_SYNC_BARRIER);

      // Reconnect: warm-restart instance 2 again, reusing its userDataDir (and therefore its
      // local SQLite — notification_rules table and vector clocks intact). Startup runs
      // syncFromOtherInstances(true), i.e. a bulk catch-up replay -> origin 'catchup' for the
      // missed transition. The notification spy must be installed via `onLaunched`, right after
      // the new process starts and before any window exists — background catch-up sync begins
      // immediately on launch, racing ahead of getFirstWindow/waitForEditorReady, so installing
      // the spy afterward (as a separate step) could miss a notification that already fired.
      const restarted2 = await restartApp(
        inst2.app,
        inst2.userDataDir,
        {
          NODE_ENV: 'test',
          TEST_STORAGE_DIR: sharedStorageDir,
          INSTANCE_ID: inst2Name,
        },
        installNotificationSpy
      );

      await expect.poll(() => getNotificationCallCount(restarted2.app), { timeout: 30000 }).toBe(1);
      const calls = await getNotificationCalls(restarted2.app);
      expect(calls[0]?.title).toBe('Catchup On Alert');

      // Confirm catch-up sync has actually drained (no active syncs left for the SD) before
      // asserting the notifyOnCatchup=false rule never fired, instead of a fixed sleep that
      // has no principled relationship to how long catch-up processing can take.
      await expect
        .poll(() => restarted2.window.evaluate(() => window.electronAPI.sync.getActiveSyncs()), {
          timeout: 30000,
        })
        .toEqual([]);
      expect(await getNotificationCallCount(restarted2.app)).toBe(1);
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
