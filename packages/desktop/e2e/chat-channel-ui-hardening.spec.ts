/**
 * E2E hardening tests for the Chat Channel UI (gh#131 Phase 5,
 * [[T:3vbtcgkz6rwcfc78c59yjdpdbt|Desktop e2e-playwright test for chat UI]]).
 *
 * Per that task's own content, the base RED/GREEN coverage for channel list,
 * message view/composer, edited-marker/edit/delete, the history viewer,
 * channel delete/restore/purge, and the catching-up indicator (including its
 * full offline-reconnect transition) was already authored in Phase 4
 * (chat-channel-ui.spec.ts, chat-channel-ui-edit-delete.spec.ts,
 * chat-channel-history-ui.spec.ts, chat-channel-delete-restore-ui.spec.ts,
 * chat-channel-ui-catching-up.spec.ts). This file covers the two gaps that
 * task calls out as still needing coverage:
 *
 * - A message containing a task link renders a clickable link chip (not just
 *   plain text) - the UI reuses RichCommentContent/parseCommentContent's
 *   `[[T:id|title]]` chip syntax for chat message content, same as comments.
 * - Concurrent senders: two instances posting to the same channel at roughly
 *   the same time both converge to see both messages (end-to-end through the
 *   real UI, complementing the lower-level CRDT convergence property test
 *   in [[T:9x2aw2fh8x0dvwea1qnyga0st2]]).
 *
 * This is hardening existing, already-implemented behavior, not new feature
 * work - these tests are expected to pass against the current app, not a RED
 * spec for unbuilt UI.
 */

import { test, expect } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  cliRequest,
  getTestSocketPath,
  createProject,
  createTask,
  createChatChannel,
  postChatMessage,
} from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe('Chat Channel UI hardening', () => {
  test.setTimeout(120000);

  test('message with a task link renders a clickable link chip', async ({ launchInstance }) => {
    const instanceId = `chat-ui-link-${Date.now()}`;
    const { window } = await launchInstance({ name: instanceId, timeout: 120000 });
    const socketPath = getTestSocketPath(instanceId);

    await waitForEditorReady(window, { timeout: 30000 });

    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Link Chip Project', 'LNK');
    const task = await createTask(window, project.id, 'Fix the thing');

    const createResult = await cliRequest(socketPath, 'POST', '/cli/channels', {
      sdId,
      name: 'link-chip-test',
      participants: ['alice'],
    });
    expect(createResult.statusCode).toBe(200);
    const channelId = (createResult.body as { channelId: string }).channelId;

    const messageResult = await cliRequest(
      socketPath,
      'POST',
      `/cli/channels/${channelId}/messages`,
      {
        content: `Please check [[T:${task.id}|${task.title}]] today`,
      }
    );
    expect(messageResult.statusCode).toBe(200);

    await window.locator(`[data-testid="folder-tree-node-channels:${sdId}"]`).click();
    await window.locator(`[data-testid="chat-channel-item-${channelId}"]`).click();

    const messageList = window.locator('[data-testid="chat-message-list"]');
    const messageItem = messageList.locator('[data-testid="chat-message-item"]', {
      hasText: 'Please check',
    });
    await expect(messageItem).toBeVisible({ timeout: 15000 });

    const linkChip = messageItem.locator(`[aria-label="Task link: ${task.title}"]`);
    await expect(linkChip).toBeVisible();
    await expect(linkChip).toHaveAttribute('role', 'button');
  });

  test('concurrent senders: messages posted on A and B at the same time both converge on both instances', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-chat-concurrent-'));
    try {
      const instA = await launchInstance({
        name: 'chat-concurrent-a',
        storageDir: sharedStorageDir,
      });
      const instB = await launchInstance({
        name: 'chat-concurrent-b',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(instA.window, { timeout: 30000 });
      await waitForEditorReady(instB.window, { timeout: 30000 });

      const sdId = await getFirstSdId(instA.window);
      const senderSocket = getTestSocketPath('chat-concurrent-a');

      const { channelId } = await createChatChannel(senderSocket, sdId, 'concurrent-test');

      // Make sure B knows about the channel before both sides post concurrently.
      await expect(async () => {
        const r = await cliRequest(
          getTestSocketPath('chat-concurrent-b'),
          'GET',
          `/cli/channels/${channelId}/messages`
        );
        expect(r.statusCode).toBe(200);
      }).toPass({ timeout: 30000 });

      // Post from both instances at roughly the same time via IPC (same path a
      // real renderer uses), rather than sequentially.
      await Promise.all([
        postChatMessage(instA.window, channelId, 'Message from A', 'Alice'),
        postChatMessage(instB.window, channelId, 'Message from B', 'Bob'),
      ]);

      await instA.window.locator(`[data-testid="folder-tree-node-channels:${sdId}"]`).click();
      await instA.window.locator(`[data-testid="chat-channel-item-${channelId}"]`).click();
      await instB.window.locator(`[data-testid="folder-tree-node-channels:${sdId}"]`).click();
      await instB.window.locator(`[data-testid="chat-channel-item-${channelId}"]`).click();

      for (const inst of [instA, instB]) {
        const messageList = inst.window.locator('[data-testid="chat-message-list"]');
        await expect(
          messageList.locator('[data-testid="chat-message-item"]', { hasText: 'Message from A' })
        ).toBeVisible({ timeout: 30000 });
        await expect(
          messageList.locator('[data-testid="chat-message-item"]', { hasText: 'Message from B' })
        ).toBeVisible({ timeout: 30000 });
      }
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
