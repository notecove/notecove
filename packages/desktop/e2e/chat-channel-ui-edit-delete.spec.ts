/**
 * E2E tests for the chat message edited-marker and edit/delete UI.
 *
 * RED test for gh#131 Phase 4 ([[T:162365m3hqwjapn3pg59pz1p98]]): no edit or
 * delete affordance exists on chat messages yet (only the base channel
 * list/message view/composer from chat-channel-ui.spec.ts). This spec
 * defines the additional UI contract the combined implementation task
 * ([[T:f2g6v1z1zxpfhnrj9txv9g1wch]]) must satisfy:
 *
 * - An edit affordance that reuses the composer in-place and, once saved,
 *   shows an "(edited)" marker next to the message
 * - A delete affordance that asks for confirmation before soft-deleting,
 *   and renders a "message deleted" tombstone placeholder afterward
 *
 * There is no `chatChannel:editMessage`/`chatChannel:deleteMessage` IPC yet
 * either (only `postMessage`/`addReply`/`addReaction` exist) — the paired
 * GREEN task must add whatever IPC plumbing the UI needs; this spec only
 * exercises the user-facing flow, not a specific IPC shape.
 *
 * Channel/seed-message creation is seeded over the CLI Unix socket, mirroring
 * chat-channel-ui.spec.ts, since there is no renderer-reachable "create
 * channel" IPC yet.
 */

import { test, expect, type Page } from './fixtures';
import { getFirstSdId, cliRequest, getTestSocketPath } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

async function seedChannelWithMessage(
  window: Page,
  socketPath: string,
  channelName: string,
  messageContent: string
): Promise<{ sdId: string; channelId: string; messageId: string }> {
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
  const messageId = (messageResult.body as { messageId: string }).messageId;
  expect(messageId).toBeTruthy();

  return { sdId, channelId, messageId };
}

test.describe('Chat Channel UI - edited marker and edit/delete', () => {
  test.setTimeout(120000);

  test('editing a message in-place updates its content and shows an "(edited)" marker', async ({
    launchInstance,
  }) => {
    const instanceId = `chat-ui-edit-${Date.now()}`;
    const { window } = await launchInstance({ name: instanceId, timeout: 120000 });
    const socketPath = getTestSocketPath(instanceId);

    await waitForEditorReady(window, { timeout: 30000 });

    // The channel browser lives in the middle pane, behind the folder tree's
    // "Channels" nav row (gh#131 Phase 4 UI rework) — not always visible. The
    // desktop renderer always runs FolderTree in multi-SD mode (no sdId prop
    // passed down from FolderPanel), so the nav row's node id/testid is
    // "channels:<sdId>", not the single-SD "channels".
    const sdId = await getFirstSdId(window);
    await window.locator(`[data-testid="folder-tree-node-channels:${sdId}"]`).click();

    const { channelId } = await seedChannelWithMessage(
      window,
      socketPath,
      'general',
      'Original message content'
    );

    await window.locator(`[data-testid="chat-channel-item-${channelId}"]`).click();

    const messageList = window.locator('[data-testid="chat-message-list"]');
    // Locate by position, not by content text: the message's text changes during
    // this test (edited in place), so a hasText filter on the original content
    // would stop matching once the text changes and every subsequent locator
    // chain off it would resolve to zero elements.
    const messageItem = messageList.locator('[data-testid="chat-message-item"]').first();
    await expect(messageItem).toBeVisible({ timeout: 15000 });
    await expect(messageItem).toContainText('Original message content');

    await expect(
      messageItem.locator('[data-testid="chat-message-edited-marker"]')
    ).not.toBeVisible();

    await messageItem.locator('[data-testid="chat-message-edit-button"]').click();

    const editComposer = messageItem.locator('[data-testid="chat-message-edit-composer"]');
    await expect(editComposer).toBeVisible({ timeout: 15000 });

    const editor = editComposer.locator('.ProseMirror');
    await editor.click();
    await window.keyboard.press('ControlOrMeta+A');
    await window.keyboard.type('Edited message content');

    await editComposer.locator('[data-testid="chat-message-edit-submit"]').click();

    await expect(messageItem).toContainText('Edited message content');
    await expect(messageItem.locator('[data-testid="chat-message-edited-marker"]')).toBeVisible({
      timeout: 15000,
    });
  });

  test('deleting a message asks for confirmation and renders a tombstone placeholder', async ({
    launchInstance,
  }) => {
    const instanceId = `chat-ui-delete-${Date.now()}`;
    const { window } = await launchInstance({ name: instanceId, timeout: 120000 });
    const socketPath = getTestSocketPath(instanceId);

    await waitForEditorReady(window, { timeout: 30000 });

    // The channel browser lives in the middle pane, behind the folder tree's
    // "Channels" nav row (gh#131 Phase 4 UI rework) — not always visible. The
    // desktop renderer always runs FolderTree in multi-SD mode (no sdId prop
    // passed down from FolderPanel), so the nav row's node id/testid is
    // "channels:<sdId>", not the single-SD "channels".
    const sdId = await getFirstSdId(window);
    await window.locator(`[data-testid="folder-tree-node-channels:${sdId}"]`).click();

    const { channelId } = await seedChannelWithMessage(
      window,
      socketPath,
      'general',
      'Message to delete'
    );

    await window.locator(`[data-testid="chat-channel-item-${channelId}"]`).click();

    const messageList = window.locator('[data-testid="chat-message-list"]');
    // Locate by position, not by content text: the message is soft-deleted (its
    // text becomes a tombstone placeholder) during this test, so a hasText filter
    // on the original content would stop matching once the text changes.
    const messageItem = messageList.locator('[data-testid="chat-message-item"]').first();
    await expect(messageItem).toBeVisible({ timeout: 15000 });
    await expect(messageItem).toContainText('Message to delete');

    await messageItem.locator('[data-testid="chat-message-delete-button"]').click();

    const cancelButton = window.locator('[data-testid="chat-message-delete-cancel-button"]');
    await expect(cancelButton).toBeVisible({ timeout: 15000 });
    await cancelButton.click();

    await expect(messageItem).toContainText('Message to delete');
    await expect(
      messageItem.locator('[data-testid="chat-message-deleted-placeholder"]')
    ).not.toBeVisible();

    await messageItem.locator('[data-testid="chat-message-delete-button"]').click();
    await window.locator('[data-testid="chat-message-delete-confirm-button"]').click();

    await expect(
      messageItem.locator('[data-testid="chat-message-deleted-placeholder"]')
    ).toBeVisible({ timeout: 15000 });
    await expect(messageItem).not.toContainText('Message to delete');
  });
});
