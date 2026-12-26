/**
 * Cross-Machine Sloppy Sync E2E Test - Chat Channels (gh#131 Phase 5,
 * task gekgrrzbe4ap0tknznsvv7zgdv).
 *
 * Creates a channel on one simulated device, posts a message linking a task,
 * and syncs two instances across separate storage dirs via FileSyncSimulator
 * (randomized delay + partial-write sloppiness). Proves the "catching up" ->
 * delivered transition works correctly when the underlying sync is file-level
 * (FileSyncSimulator), not just a plain shared-directory copy.
 *
 * Delivery status is gated purely on a cached per-item vector clock in SQL
 * (resolveMessageDeliveryStatus / TaskSyncStateRepository) - never a live
 * CRDT doc load - and that cache gets populated the moment ActivitySync's
 * per-item poll loop (startSyncChain/pollAndReload) finds the item's own CRDT
 * log file on disk and reloads it. That loop runs identically for notes and
 * tasks, so a *timing* race between the message's sync and the linked task's
 * sync is inherently unreliable (measured at ~9% hit rate). Instead, this
 * test uses FileSyncSimulator's excludePredicate to deterministically
 * withhold the task's (and its project's) own files from ever reaching the
 * receiver's disk while the message itself is allowed to sync normally:
 * pollAndReload's file-existence check then genuinely fails and its backoff
 * gives up after ~60s, so "catching up" holds no matter how long the test
 * waits - not because of favorable timing, but because the referenced item's
 * data was never allowed to arrive. Lifting the exclusion afterward lets the
 * task's files land and the explicit refresh action (which does a live
 * reload, not a cache read) transitions the message to delivered.
 */

import { test, expect, electron } from './fixtures';
import type { ElectronApplication, Page } from './fixtures';
import { resolve } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { FileSyncSimulator, SimulatorLogger } from './utils/sync-simulator';
import {
  getFirstWindow,
  waitForFileSyncBarrier,
  getFirstSdId,
  cliRequest,
  getTestSocketPath,
  createProject,
  createTask,
} from './cross-machine-sync-helpers';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';

const SHARED_SD_ID = 'test-sd-sloppychat-shared';

test.describe('cross-machine sloppy sync - chat channels', () => {
  test.setTimeout(360000);

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sd1: string;
  let sd2: string;
  let userDataDir1: string;
  let userDataDir2: string;
  let simulator: FileSyncSimulator;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sd1 = await mkdtemp(join(tmpdir(), `notecove-sloppychat-sd1-${testId}-`));
    sd2 = await mkdtemp(join(tmpdir(), `notecove-sloppychat-sd2-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-sloppychat-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-sloppychat-u2-${testId}-`));

    console.log('[SloppyChat] Test ID:', testId);
  }, 120000);

  test.afterEach(async () => {
    console.log('[SloppyChat] Cleaning up...');

    if (simulator) {
      await simulator.stop();
    }

    const closeWithTimeout = async (
      instance: ElectronApplication | undefined,
      name: string
    ): Promise<void> => {
      if (!instance) return;
      try {
        await Promise.race([
          instance.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
        ]);
      } catch (err) {
        console.error(`[SloppyChat] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sd1, { recursive: true, force: true });
      await rm(sd2, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
      console.log('[SloppyChat] Cleanup complete');
    } catch (error) {
      console.error('[SloppyChat] Cleanup failed:', error);
    }
  });

  async function setupSloppyInstances(): Promise<void> {
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    const logger = new SimulatorLogger({ prefix: '[SloppyChat]' });
    simulator = new FileSyncSimulator(sd1, sd2, {
      syncDelayRange: [1500, 3000],
      partialSyncProbability: 0.4,
      partialSyncRatio: [0.3, 0.7],
      logger,
    });
    await simulator.start();

    // Both instances are pinned to the same sdId via TEST_SD_ID (matching the
    // cross-machine-sync-creation.spec.ts precedent) so window2 recognizes the
    // synced data as belonging to an SD it already knows about, instead of
    // each instance auto-creating its own distinct default SD that the other
    // would never register as a new storage dir.
    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
        TEST_STORAGE_DIR: sd1,
        TEST_SD_ID: SHARED_SD_ID,
        INSTANCE_ID: 'sloppychat-01',
      },
      timeout: 60000,
    });
    instance1.on('console', (msg) => console.log('[I1]:', msg.text()));

    window1 = await getFirstWindow(instance1);
    await waitForEditorReady(window1, { timeout: 20000 });

    await waitForFileSyncBarrier(simulator);

    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
        TEST_STORAGE_DIR: sd2,
        TEST_SD_ID: SHARED_SD_ID,
        INSTANCE_ID: 'sloppychat-02',
      },
      timeout: 60000,
    });
    instance2.on('console', (msg) => console.log('[I2]:', msg.text()));

    window2 = await getFirstWindow(instance2);
    await waitForEditorReady(window2, { timeout: 20000 });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- cross-instance file watcher poll; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    // eslint-disable-next-line playwright/no-wait-for-timeout -- cross-instance file watcher poll; no observable signal
    await window2.waitForTimeout(CRDT_SYNC_BARRIER);
  }

  test('shows catching-up for a message linking a task, then delivers once the lagging device catches up', async () => {
    await setupSloppyInstances();

    // Both instances share SHARED_SD_ID (via TEST_SD_ID), so window2 already
    // recognizes it as a known SD even before any files have synced over.
    const sdId = await getFirstSdId(window1);

    const senderSocket = getTestSocketPath('sloppychat-01');

    const createChannelResult = await cliRequest(senderSocket, 'POST', '/cli/channels', {
      sdId,
      name: 'sloppy-chat-test',
      participants: ['alice'],
    });
    expect(createChannelResult.statusCode).toBe(200);
    const channelId = (createChannelResult.body as { channelId: string }).channelId;

    // Fully settle the channel's own sync *before* starting the timed race
    // below: the channel's first-contact sync (its own CRDT log, activity
    // entries, SD-level channel index) is subject to the same long-tail
    // backoff/partial-sync variance we want to race the task against, so if
    // it's still in flight when we start timing, it adds noise to (and can
    // dominate) the race instead of the task-vs-message comparison we
    // actually care about.
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // The channel browser lives in the middle pane, behind the folder tree's
    // "Channels" nav row (gh#131 Phase 4 UI rework). The desktop renderer
    // always runs FolderTree in multi-SD mode, so the nav row's testid is
    // "channels:<sdId>", not the single-SD "channels".
    //
    // The simulator's barrier() above guarantees the channel's files are
    // already on disk, but that's a *file-level* guarantee only - the
    // receiver's own ActivitySync reload chain (triggered off its real fs
    // watcher on the activity log, with its own backoff schedule up to
    // DEFAULT_FAST_PATH_MAX_DELAY_MS=60s) is a separate, independently-timed
    // step that still has to notice and process it. With nothing else
    // syncing concurrently to give it extra retry chances, that chain can
    // legitimately take close to its full backoff window even though the
    // bytes are already there - hence the generous timeout here. This is a
    // one-time pre-race settle step, so its speed doesn't matter, only that
    // it eventually succeeds.
    const channelsNavNode = window2.locator(`[data-testid="folder-tree-node-channels:${sdId}"]`);
    await expect(channelsNavNode).toBeVisible({ timeout: 120000 });
    await channelsNavNode.click();
    await expect(window2.locator(`[data-testid="chat-channel-item-${channelId}"]`)).toBeVisible({
      timeout: 120000,
    });
    await window2.locator(`[data-testid="chat-channel-item-${channelId}"]`).click();

    const messageList = window2.locator('[data-testid="chat-message-list"]');
    await expect(messageList).toBeVisible({ timeout: 15000 });

    // Deliberately withhold the task's (and its project's) own files from
    // ever reaching SD2's disk, rather than racing their sync delay against
    // the message's. Timing-based races between independently-delayed files
    // are inherently probabilistic - measured at ~9% hit rate in practice,
    // since both the message and the task sync via the exact same
    // ActivitySync poll/backoff chain and the "task takes more files" delay
    // differential is too small and noisy to reliably land inside. Excluding
    // tasks/ and projects/ outright makes the receiver's per-item vector
    // clock cache for the task provably never get populated: ActivitySync's
    // pollAndReload backoff verifies the item's own CRDT log file exists on
    // disk before reloading, retries for ~60s, then gives up - so with the
    // file genuinely never arriving, "catching up" is a deterministic
    // outcome, not a race to win. The channel/message's own files (under
    // channels/) and the shared activity log (under activity/, which also
    // carries the task/project's creation entries - those just fail their
    // file-existence check) are left syncing normally.
    simulator.setExcludePredicate(
      (filePath) => filePath.includes('/tasks/') || filePath.includes('/projects/')
    );

    const project = await createProject(window1, sdId, 'Sloppy Chat Project', 'SCP');
    const task = await createTask(window1, project.id, 'Linked Task');

    const messageContent = `Check this out: [[T:${task.id}|${task.title}]]`;
    const postResult = await cliRequest(
      senderSocket,
      'POST',
      `/cli/channels/${channelId}/messages`,
      { content: messageContent }
    );
    expect(postResult.statusCode).toBe(200);

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);

    // With the task/project files excluded, nothing competes with the
    // message's own sync for simulator attention, so it can be flushed to
    // completion promptly instead of waiting out a race window.
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    const messageItem = messageList.locator('[data-testid="chat-message-item"]', {
      hasText: 'Check this out',
    });
    await expect(messageItem).toBeVisible({ timeout: 30000 });

    // The message has arrived, but the task's own files were never allowed
    // to sync, so the receiver's link resolution is stuck on a stale cached
    // vector clock - it is shown as catching up, not fully delivered. This
    // now holds no matter how long we wait, since the exclusion - not timing
    // - is what's gating it.
    const catchingUpIndicator = messageItem.locator('[data-testid="chat-message-catching-up"]');
    await expect(catchingUpIndicator).toBeVisible();

    await catchingUpIndicator.click();
    const details = window2.locator('[data-testid="chat-message-catching-up-details"]');
    await expect(details).toBeVisible();
    await expect(details).toContainText('Linked Task');

    // Now let the lagging device catch up: lift the exclusion and
    // force-flush every still-pending (including partial) sync so the
    // task's own CRDT log finally lands.
    simulator.setExcludePredicate(undefined);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Triggering the refresh action forces the backend to re-check the now
    // (sloppily) fully-synced task and transitions the message to delivered.
    const refreshButton = window2.locator('[data-testid="chat-message-catching-up-refresh"]');
    await expect(refreshButton).toBeVisible();
    await refreshButton.click();

    await expect(catchingUpIndicator).not.toBeVisible({ timeout: 15000 });

    console.log('[SloppyChat] ✅ Chat message linking a task delivered under sloppy sync');
  });
});
