/**
 * E2E test for the chat message "catching up" indicator (gh#131 Phase 4,
 * [[T:f2zzs3e8k4wtykt51hd1zph9fa]]): RED for the paired implementation task
 * [[T:ac24qcezqmgkr77w97e95v8whk|Build "catching up" indicator component]].
 *
 * Background (full research trail in Plan note p901hjwbhcgcz0kb4c8c5qw1s5's
 * "Phase 4 Outcomes & Deviations" section and Explore note
 * nyp3m0h52jja96d95kahc5dwjb): a chat message whose embedded link (e.g.
 * `[[noteId|title]]`) references an item the receiving instance's cached
 * vector clock is behind on is served with `delivered: false`. That cache is
 * a periodic/cold-load snapshot, not a live watermark, and the chat delivery
 * gating path deliberately never does a live doc load to re-check it -
 * confirmed empirically that it does NOT self-heal within any practical
 * window on its own. So the UI's "catching up" affordance must both (a)
 * show the state and reveal what it's waiting on, and (b) offer an explicit
 * refresh action that forces the backend to re-check (and, since the
 * underlying content is in fact already fully available on disk once
 * sync has happened, actually flips to delivered once clicked).
 *
 * Multi-instance repro for a stable, non-flaky "catching up" state: two
 * instances share a storage dir; the receiver is closed *before* it has
 * ever loaded the linked note (so no cache row exists for it yet); the
 * sender then edits the note and posts a message linking it while the
 * receiver is offline; the receiver is restarted. `delivered` stays false
 * indefinitely until explicitly refreshed.
 */

import { test, expect } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  cliRequest,
  getTestSocketPath,
  createNote,
} from './cross-machine-sync-helpers';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';
import { restartApp } from './utils/multi-instance-helpers';
import type { Page } from './fixtures';

async function disableTipDialog(window: Page): Promise<void> {
  await window.evaluate(async () => {
    await window.electronAPI.appState.set('didjaKnow:disabled', 'true');
  });
  const tipDialog = window.locator('[aria-label="Did you know?"]');
  if (await tipDialog.isVisible({ timeout: 500 }).catch(() => false)) {
    await window.keyboard.press('Escape');
    await tipDialog.waitFor({ state: 'hidden', timeout: 3000 });
  }
}

test.describe('Chat message "catching up" indicator', () => {
  test.setTimeout(180000);

  test('shows catching-up state, reveals what it is waiting on, and transitions to delivered on refresh', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-chat-catchup-'));
    try {
      const senderName = `chat-catchup-sender-${Date.now()}`;
      const receiverName = `chat-catchup-receiver-${Date.now()}`;
      const sender = await launchInstance({
        name: senderName,
        storageDir: sharedStorageDir,
        timeout: 120000,
      });
      const receiver = await launchInstance({
        name: receiverName,
        storageDir: sharedStorageDir,
        timeout: 120000,
      });
      await waitForEditorReady(sender.window, { timeout: 30000 });
      await waitForEditorReady(receiver.window, { timeout: 30000 });
      await disableTipDialog(sender.window);
      await disableTipDialog(receiver.window);

      const senderSocket = getTestSocketPath(senderName);
      const receiverSocket = getTestSocketPath(receiverName);
      const sdId = await getFirstSdId(sender.window);
      await expect(async () => {
        expect(await getFirstSdId(receiver.window)).toBe(sdId);
      }).toPass({ timeout: 30000 });

      // Create the note the message will link to, but deliberately never let the
      // receiver load/open it - doing so would bootstrap its sync-state cache
      // before it goes offline and prevent the "catching up" state entirely.
      const note = await createNote(sender.window, sdId, null, 'Original note content');
      await sender.window.waitForTimeout(1000);

      const createChannelResult = await cliRequest(senderSocket, 'POST', '/cli/channels', {
        sdId,
        name: 'catchup-test',
        participants: ['alice'],
      });
      expect(createChannelResult.statusCode).toBe(200);
      const channelId = (createChannelResult.body as { channelId: string }).channelId;

      // Wait for the receiver to see the channel (but not the note) before taking it offline.
      await expect(async () => {
        const r = await cliRequest(receiverSocket, 'GET', `/cli/channels/${channelId}/messages`);
        expect(r.statusCode).toBe(200);
      }).toPass({ timeout: 30000 });

      await receiver.app.close();

      // While the receiver is offline: edit the note, then post a message linking it.
      await cliRequest(senderSocket, 'PATCH', `/cli/notes/${note.id}`, {
        content: 'Edited while the receiver was offline',
        contentFormat: 'markdown',
        replace: true,
      });
      await sender.window.waitForTimeout(CRDT_SYNC_BARRIER);

      const messageContent = `Check this out: [[${note.id}|Original note content]]`;
      const postResult = await cliRequest(
        senderSocket,
        'POST',
        `/cli/channels/${channelId}/messages`,
        {
          content: messageContent,
        }
      );
      expect(postResult.statusCode).toBe(200);
      await sender.window.waitForTimeout(CRDT_SYNC_BARRIER);

      const restartedReceiver = await restartApp(receiver.app, receiver.userDataDir, {
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: receiverName,
      });
      await waitForEditorReady(restartedReceiver.window, { timeout: 30000 });
      await disableTipDialog(restartedReceiver.window);

      const window = restartedReceiver.window;
      // The channel browser lives in the middle pane, behind the folder tree's
      // "Channels" nav row (gh#131 Phase 4 UI rework) — not always visible. The
      // desktop renderer always runs FolderTree in multi-SD mode (no sdId prop
      // passed down from FolderPanel), so the nav row's node id/testid is
      // "channels:<sdId>", not the single-SD "channels".
      await window.locator(`[data-testid="folder-tree-node-channels:${sdId}"]`).click();
      await window.locator(`[data-testid="chat-channel-item-${channelId}"]`).click();

      const messageList = window.locator('[data-testid="chat-message-list"]');
      await expect(messageList).toBeVisible({ timeout: 15000 });

      const messageItem = messageList.locator('[data-testid="chat-message-item"]', {
        hasText: 'Check this out',
      });
      await expect(messageItem).toBeVisible({ timeout: 15000 });

      // The message is shown, but marked as catching up rather than fully delivered.
      const catchingUpIndicator = messageItem.locator('[data-testid="chat-message-catching-up"]');
      await expect(catchingUpIndicator).toBeVisible();

      // Clicking it reveals what it's waiting on.
      await catchingUpIndicator.click();
      const details = window.locator('[data-testid="chat-message-catching-up-details"]');
      await expect(details).toBeVisible();
      await expect(details).toContainText('Original note content');

      // Triggering the refresh action forces the backend to re-check the now-available
      // content and transitions the message to the normal delivered state.
      const refreshButton = window.locator('[data-testid="chat-message-catching-up-refresh"]');
      await expect(refreshButton).toBeVisible();
      await refreshButton.click();

      await expect(catchingUpIndicator).not.toBeVisible({ timeout: 15000 });
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
