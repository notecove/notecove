/**
 * E2E tests for the Chat Channel UI (channel list, message view, composer).
 *
 * RED test for gh#131 Phase 4 ([[T:t6gvsxzgmrcsj1afhdqsr5mmv7]]): no chat
 * channel UI exists in the renderer yet (only backend/IPC/preload plumbing).
 * This spec defines the UI contract the paired implementation task
 * ("Build channel list + message view/composer UI") must satisfy:
 *
 * - A channel list exposing the channels that exist for the active SD
 * - A Slack-like message view rendering existing message history
 * - A composer that posts a new message and appends it to the view
 *
 * Channels/messages are seeded over the CLI Unix socket (`POST /cli/channels`,
 * `POST /cli/channels/:id/messages`), mirroring cli-chat-channel-sync.spec.ts,
 * since there is no renderer-reachable "create channel" IPC yet.
 *
 * Edited-marker/edit/delete, the history viewer, and channel
 * delete/restore/purge UI are each covered by their own separate spec, not
 * this one: see [[T:162365m3hqwjapn3pg59pz1p98]], [[T:n97vhr1x29jyfz665g0y9yfwy4]],
 * [[T:wptnzqv8wtf23p94q2858nd4k9]].
 */

import { test, expect, type Page } from './fixtures';
import { getFirstSdId, cliRequest, getTestSocketPath } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

async function seedChannelWithMessage(
  window: Page,
  socketPath: string,
  channelName: string,
  messageContent: string
): Promise<{ sdId: string; channelId: string }> {
  const sdId = await getFirstSdId(window);

  const createResult = await cliRequest(socketPath, 'POST', '/cli/channels', {
    sdId,
    name: channelName,
    participants: ['alice'],
  });
  expect(createResult.statusCode).toBe(200);
  const channelId = (createResult.body as { channelId: string }).channelId;
  expect(channelId).toBeTruthy();

  const messageResult = await cliRequest(
    socketPath,
    'POST',
    `/cli/channels/${channelId}/messages`,
    { content: messageContent }
  );
  expect(messageResult.statusCode).toBe(200);

  return { sdId, channelId };
}

test.describe('Chat Channel UI', () => {
  test.setTimeout(120000);

  test('channel list shows a seeded channel, and selecting it renders its message history', async ({
    launchInstance,
  }) => {
    const instanceId = `chat-ui-list-${Date.now()}`;
    const { window } = await launchInstance({ name: instanceId, timeout: 120000 });
    const socketPath = getTestSocketPath(instanceId);

    await waitForEditorReady(window, { timeout: 30000 });

    const { sdId, channelId } = await seedChannelWithMessage(
      window,
      socketPath,
      'general',
      'Hello from the channel'
    );

    // The channel browser lives in the middle pane, behind the folder tree's
    // "Channels" nav row (gh#131 Phase 4 UI rework) — not always visible. The
    // desktop renderer always runs FolderTree in multi-SD mode (no sdId prop
    // passed down from FolderPanel), so the nav row's node id/testid is
    // "channels:<sdId>", not the single-SD "channels".
    await window.locator(`[data-testid="folder-tree-node-channels:${sdId}"]`).click();

    const channelList = window.locator('[data-testid="chat-channel-list"]');
    await expect(channelList).toBeVisible({ timeout: 15000 });

    const channelItem = window.locator(`[data-testid="chat-channel-item-${channelId}"]`);
    await expect(channelItem).toBeVisible();
    await expect(channelItem).toContainText('general');

    await channelItem.click();

    const messageList = window.locator('[data-testid="chat-message-list"]');
    await expect(messageList).toBeVisible();

    const messageItem = messageList.locator('[data-testid="chat-message-item"]', {
      hasText: 'Hello from the channel',
    });
    await expect(messageItem).toBeVisible({ timeout: 15000 });
  });

  test('composer sends a new message that appears in the message view', async ({
    launchInstance,
  }) => {
    const instanceId = `chat-ui-compose-${Date.now()}`;
    const { window } = await launchInstance({ name: instanceId, timeout: 120000 });
    const socketPath = getTestSocketPath(instanceId);

    await waitForEditorReady(window, { timeout: 30000 });

    const { sdId, channelId } = await seedChannelWithMessage(
      window,
      socketPath,
      'general',
      'Seed message'
    );

    await window.locator(`[data-testid="folder-tree-node-channels:${sdId}"]`).click();
    await window.locator(`[data-testid="chat-channel-item-${channelId}"]`).click();

    const composer = window.locator('[data-testid="chat-message-composer"]');
    await expect(composer).toBeVisible({ timeout: 15000 });

    const editor = composer.locator('.ProseMirror');
    await editor.click();
    await window.keyboard.type('New message from the composer');

    await composer.locator('[data-testid="chat-message-composer-submit"]').click();

    const messageList = window.locator('[data-testid="chat-message-list"]');
    const newMessage = messageList.locator('[data-testid="chat-message-item"]', {
      hasText: 'New message from the composer',
    });
    await expect(newMessage).toBeVisible({ timeout: 15000 });
  });
});
