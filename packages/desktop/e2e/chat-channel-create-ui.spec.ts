/**
 * E2E test for creating a chat channel from the desktop UI (gh#131 follow-up).
 *
 * Channel creation previously existed only via the CLI-server REST route
 * (`POST /cli/channels`); there was no renderer-reachable way to create a
 * channel, so every other chat-channel e2e spec seeds channels over the CLI
 * Unix socket instead of using the app's own UI. This spec covers the new
 * "Create channel" button + dialog in ChatChannelList, wired through the new
 * `chatChannel:create` IPC handler.
 */

import { test, expect } from './fixtures';
import { getFirstSdId } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe('Chat Channel Create UI', () => {
  test.setTimeout(120000);

  test('creating a channel via the UI adds it to the list and selects it', async ({
    launchInstance,
  }) => {
    const instanceId = `chat-ui-create-${Date.now()}`;
    const { window } = await launchInstance({ name: instanceId, timeout: 120000 });

    await waitForEditorReady(window, { timeout: 30000 });

    const sdId = await getFirstSdId(window);

    await window.locator(`[data-testid="folder-tree-node-channels:${sdId}"]`).click();

    const createButton = window.locator('[data-testid="chat-channel-create-button"]');
    await expect(createButton).toBeVisible({ timeout: 15000 });
    await createButton.click();

    const dialog = window.locator('[data-testid="chat-channel-create-dialog"]');
    await expect(dialog).toBeVisible();

    await dialog.locator('[data-testid="chat-channel-create-name-input"] input').fill('roadmap');
    await dialog.locator('[data-testid="chat-channel-create-submit"]').click();

    await expect(dialog).not.toBeVisible();

    const channelList = window.locator('[data-testid="chat-channel-list"]');
    const channelItem = channelList.locator('[data-testid^="chat-channel-item-"]', {
      hasText: 'roadmap',
    });
    await expect(channelItem).toBeVisible({ timeout: 15000 });

    const messageList = window.locator('[data-testid="chat-message-list"]');
    await expect(messageList).toBeVisible({ timeout: 15000 });
  });
});
