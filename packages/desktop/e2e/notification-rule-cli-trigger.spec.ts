/**
 * E2E test verifying the full notification-rule pipeline (gh#124): a rule configured
 * through the Notification Rule IPC API fires a real OS notification when a matching
 * task-state transition arrives via the CLI server (origin 'cli'), and does NOT fire
 * when the same transition is made through the in-app UI/IPC path (origin 'ui') —
 * per ADR intent, notifications exist to surface changes the user didn't just make
 * themselves in the app.
 *
 * The actual Electron `Notification` class is spied on in the main process (via
 * `electronApp.evaluate`) rather than asserted indirectly through the Recent
 * Notifications buffer, so this test exercises the real delivery path
 * (NotificationDeliveryService.deliver -> `new Notification(...).show()`), not just
 * rule evaluation and matching.
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { cliRequest, getTestSocketPath, updateTaskState } from './cross-machine-sync-helpers';

test.describe.serial('Notification rule CLI trigger', () => {
  test.setTimeout(120000);

  test('fires an OS notification for a CLI-originated matching transition, not for a UI one', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const instanceName = `notif-rule-cli-${testId}`;
    const socketPath = getTestSocketPath(instanceName);

    const inst = await launchInstance({
      name: instanceName,
      timeout: 60000,
    });

    await waitForEditorReady(inst.window, { timeout: 30000 });
    await expect(inst.window.locator('.ProseMirror[contenteditable="true"]')).toBeVisible({
      timeout: 10000,
    });

    // Spy on the real Electron Notification class in the main process. Patching the
    // prototype (rather than reassigning the export) works regardless of whether a
    // caller does `new Notification(...)` via a top-level import or a lazy
    // `require('electron')` (NotificationDeliveryService does the latter — see its
    // module comment on why).
    await inst.app.evaluate(({ Notification }) => {
      (
        globalThis as unknown as { __notecoveNotificationCalls: { title: string }[] }
      ).__notecoveNotificationCalls = [];
      Notification.isSupported = () => true;
      const originalShow = Notification.prototype.show;
      Notification.prototype.show = function (this: Electron.Notification, ...args: []) {
        (
          globalThis as unknown as { __notecoveNotificationCalls: { title: string }[] }
        ).__notecoveNotificationCalls.push({ title: this.title });
        return originalShow.apply(this, args);
      };
    });

    const getNotificationCallCount = (): Promise<number> =>
      inst.app.evaluate(
        () =>
          (globalThis as unknown as { __notecoveNotificationCalls?: { title: string }[] })
            .__notecoveNotificationCalls?.length ?? 0
      );

    const sdId = await inst.window.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds[0]!.id;
    });

    const folders = await inst.window.evaluate(async (sdId) => {
      return window.electronAPI.folder.list(sdId);
    }, sdId);
    const workFolder = folders.find((f) => f.name === 'Work');

    const project = await inst.window.evaluate(
      async ({ sdId, name, slugPrefix, defaultFolderId }) => {
        return window.electronAPI.project.create({ name, slugPrefix, sdId, defaultFolderId });
      },
      {
        sdId,
        name: 'Notif Rule CLI Trigger Test',
        slugPrefix: 'nrct',
        defaultFolderId: workFolder?.id,
      }
    );

    const states = await inst.window.evaluate(
      async (projectId) => window.electronAPI.project.getStates(projectId),
      project.id
    );
    if (states.length < 2) {
      throw new Error(`Expected at least 2 project states, got ${states.length}`);
    }

    const task = await inst.window.evaluate(
      async ({ projectId }) =>
        window.electronAPI.task.create({ projectId, title: 'Notif Trigger Task' }),
      { projectId: project.id }
    );
    const initialStateId = task.stateId;
    const targetState = states.find((s) => s.id !== initialStateId);
    if (!targetState) {
      throw new Error('No available target state different from task initial state');
    }

    // Rule: fire whenever a task transitions into targetState, regardless of its prior state.
    await inst.window.evaluate(
      async ({ projectId, toStateId }) => {
        return window.electronAPI.notificationRule.create({
          projectId,
          name: 'E2E Done Alert',
          fromFilterJson: null,
          toFilterJson: JSON.stringify({ stateIds: [toStateId] }),
          notifyOnCatchup: false,
          enabled: true,
        });
      },
      { projectId: project.id, toStateId: targetState.id }
    );

    expect(await getNotificationCallCount()).toBe(0);

    // CLI-originated transition into targetState — should fire a real OS notification
    // once MatchCoalescingBuffer's coalescing window flushes (DEFAULT_WINDOW_MS = 5000ms
    // in notification-pipeline.ts).
    const patchResult = await cliRequest(socketPath, 'PATCH', `/cli/tasks/${task.id}`, {
      stateId: targetState.id,
    });
    expect(patchResult.statusCode).toBe(200);

    await expect.poll(getNotificationCallCount, { timeout: 20000 }).toBe(1);
    const calls = await inst.app.evaluate(
      () =>
        (globalThis as unknown as { __notecoveNotificationCalls: { title: string }[] })
          .__notecoveNotificationCalls
    );
    expect(calls[0]?.title).toBe('E2E Done Alert');

    // Revert via CLI (does not match the rule's "to" filter, so no second notification).
    const revertResult = await cliRequest(socketPath, 'PATCH', `/cli/tasks/${task.id}`, {
      stateId: initialStateId,
    });
    expect(revertResult.statusCode).toBe(200);

    // Same transition, but made through the UI/IPC path — the CLI-only notification
    // pipeline must never be invoked for it (task-handlers.ts's IPC handler never calls
    // dispatchTaskNotifications at all; this proves that holds end-to-end).
    await updateTaskState(inst.window, task.id, targetState.id);

    // No observable UI condition marks "a notification did not fire" — wait past the
    // coalescing window with margin, then assert the call count is still unchanged.
    await inst.window.waitForTimeout(7000);
    expect(await getNotificationCallCount()).toBe(1);
  });
});
