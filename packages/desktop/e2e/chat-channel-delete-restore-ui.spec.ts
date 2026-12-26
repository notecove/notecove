/**
 * E2E tests for the chat channel delete/restore/purge UI (gh#131 Phase 4,
 * [[T:wptnzqv8wtf23p94q2858nd4k9]]).
 *
 * RED test: no delete/restore/purge affordances exist in the renderer yet
 * (only the backend repository + CLI REST routes support soft-delete,
 * restore and permanent purge of a chat channel). This spec defines the UI
 * contract the paired implementation task ("Build channel delete/restore/
 * purge UI") must satisfy:
 *
 * - A delete action on an active channel, soft-deleting it (removes it from
 *   the active channel list)
 * - A "Recently Deleted" channels view listing soft-deleted channels
 * - A restore action per deleted channel, moving it back to the active list
 * - A permanent-delete ("purge") action per deleted channel, removing it
 *   from the deleted list for good
 *
 * Channels are seeded/soft-deleted over the CLI Unix socket
 * (`POST /cli/channels`, `DELETE /cli/channels/:id`), mirroring
 * chat-channel-ui.spec.ts, since there is no renderer-reachable "create
 * channel" IPC yet.
 */

import { test, expect, type Page } from './fixtures';
import { getFirstSdId, cliRequest, getTestSocketPath } from './cross-machine-sync-helpers';
import { waitForEditorReady, waitForDialog, waitForDialogClosed } from './utils/e2e-wait-helpers';

async function seedChannel(
  window: Page,
  socketPath: string,
  channelName: string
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

  return { sdId, channelId };
}

async function softDeleteChannelViaCli(socketPath: string, channelId: string): Promise<void> {
  const result = await cliRequest(socketPath, 'DELETE', `/cli/channels/${channelId}`);
  expect(result.statusCode).toBe(200);
}

test.describe('Chat Channel Delete/Restore/Purge UI', () => {
  test.setTimeout(120000);

  test('deleting an active channel removes it from the active channel list', async ({
    launchInstance,
  }) => {
    const instanceId = `chat-delete-${Date.now()}`;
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

    const { channelId } = await seedChannel(window, socketPath, 'to-delete');

    const channelItem = window.locator(`[data-testid="chat-channel-item-${channelId}"]`);
    await expect(channelItem).toBeVisible({ timeout: 15000 });

    await window.locator(`[data-testid="chat-channel-delete-button-${channelId}"]`).click();
    await waitForDialog(window);
    const deleteDialog = window.locator('[role="dialog"]').last();
    await deleteDialog.locator('button:has-text("Delete")').click();
    await waitForDialogClosed(window);

    await expect(channelItem).toHaveCount(0, { timeout: 15000 });
  });

  test('Recently Deleted view lists a soft-deleted channel', async ({ launchInstance }) => {
    const instanceId = `chat-recently-deleted-list-${Date.now()}`;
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

    const { channelId } = await seedChannel(window, socketPath, 'recently-deleted-target');
    await expect(window.locator(`[data-testid="chat-channel-item-${channelId}"]`)).toBeVisible({
      timeout: 15000,
    });

    await softDeleteChannelViaCli(socketPath, channelId);
    await expect(window.locator(`[data-testid="chat-channel-item-${channelId}"]`)).toHaveCount(0, {
      timeout: 15000,
    });

    await window.locator('[data-testid="chat-channel-recently-deleted-toggle"]').click();

    const deletedList = window.locator('[data-testid="chat-channel-recently-deleted-list"]');
    await expect(deletedList).toBeVisible({ timeout: 15000 });

    const deletedItem = window.locator(`[data-testid="chat-channel-deleted-item-${channelId}"]`);
    await expect(deletedItem).toBeVisible();
    await expect(deletedItem).toContainText('recently-deleted-target');
  });

  test('restoring a channel moves it back to the active channel list', async ({
    launchInstance,
  }) => {
    const instanceId = `chat-restore-${Date.now()}`;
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

    const { channelId } = await seedChannel(window, socketPath, 'restore-me');
    await softDeleteChannelViaCli(socketPath, channelId);
    await expect(window.locator(`[data-testid="chat-channel-item-${channelId}"]`)).toHaveCount(0, {
      timeout: 15000,
    });

    await window.locator('[data-testid="chat-channel-recently-deleted-toggle"]').click();
    const deletedItem = window.locator(`[data-testid="chat-channel-deleted-item-${channelId}"]`);
    await expect(deletedItem).toBeVisible({ timeout: 15000 });

    await window.locator(`[data-testid="chat-channel-restore-button-${channelId}"]`).click();

    await expect(deletedItem).toHaveCount(0, { timeout: 15000 });

    await window.locator('[data-testid="chat-channel-recently-deleted-back-button"]').click();

    const channelItem = window.locator(`[data-testid="chat-channel-item-${channelId}"]`);
    await expect(channelItem).toBeVisible({ timeout: 15000 });
    await expect(channelItem).toContainText('restore-me');
  });

  test('permanently deleting (purging) a channel removes it from Recently Deleted for good', async ({
    launchInstance,
  }) => {
    const instanceId = `chat-purge-${Date.now()}`;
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

    const { channelId } = await seedChannel(window, socketPath, 'purge-me');
    await softDeleteChannelViaCli(socketPath, channelId);
    await expect(window.locator(`[data-testid="chat-channel-item-${channelId}"]`)).toHaveCount(0, {
      timeout: 15000,
    });

    await window.locator('[data-testid="chat-channel-recently-deleted-toggle"]').click();
    const deletedItem = window.locator(`[data-testid="chat-channel-deleted-item-${channelId}"]`);
    await expect(deletedItem).toBeVisible({ timeout: 15000 });

    await window.locator(`[data-testid="chat-channel-purge-button-${channelId}"]`).click();
    await waitForDialog(window);
    const purgeDialog = window.locator('[role="dialog"]').last();
    await purgeDialog.locator('button:has-text("Delete Permanently")').click();
    await waitForDialogClosed(window);

    await expect(deletedItem).toHaveCount(0, { timeout: 15000 });

    await window.locator('[data-testid="chat-channel-recently-deleted-back-button"]').click();
    await expect(window.locator(`[data-testid="chat-channel-item-${channelId}"]`)).toHaveCount(0, {
      timeout: 15000,
    });
  });
});
