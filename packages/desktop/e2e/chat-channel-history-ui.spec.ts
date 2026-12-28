/**
 * E2E tests for the Chat Channel History Viewer UI (gh#131 Phase 4,
 * [[T:n97vhr1x29jyfz665g0y9yfwy4]] / [[T:hc3h1fjfekw7xtsg5x30ys3ean]]).
 *
 * Modeled on history-fullwindow.spec.ts's note/task history overlay but
 * scoped to channels:
 *
 * - Tools > View History (Cmd+Opt+H) opens the history overlay for the
 *   selected channel — there is no per-channel history button in the
 *   channel view itself (gh#131 bug fix: the button was removed in favor
 *   of the same Tools > View History entry point notes/tasks use)
 * - A session list + detail pane showing a transcript preview
 * - A diff view comparing two points within the channel's history
 * - Revision tag create
 * - No restore/duplicate affordances (channels deliberately don't support
 *   CRDT-level rollback/cloning — see packages/cli/src/commands/channel/history.ts)
 *
 * Uses the `channel-history-*` testid prefix (distinct from the existing
 * `history-*` prefix used by the note/task history overlay) to avoid
 * collision between the two UIs.
 *
 * Channels/messages are seeded over the CLI Unix socket
 * (`POST /cli/channels`, `POST /cli/channels/:id/messages`), mirroring
 * chat-channel-ui.spec.ts, since there is no renderer-reachable
 * "create channel" IPC yet.
 */

import { test, expect, type Page } from './fixtures';
import { getFirstSdId, cliRequest, getTestSocketPath } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

async function seedChannelWithTwoMessages(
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

  const firstMessage = await cliRequest(socketPath, 'POST', `/cli/channels/${channelId}/messages`, {
    content: 'First history point',
  });
  expect(firstMessage.statusCode).toBe(200);

  // Give the first message's CRDT update a distinct timestamp from the second.
  await window.waitForTimeout(1500);

  const secondMessage = await cliRequest(
    socketPath,
    'POST',
    `/cli/channels/${channelId}/messages`,
    {
      content: 'Second history point',
    }
  );
  expect(secondMessage.statusCode).toBe(200);

  return { sdId, channelId };
}

async function openChannelHistory(window: Page, channelId: string): Promise<void> {
  await window.locator(`[data-testid="chat-channel-item-${channelId}"]`).click();

  // Channel history is opened via Tools > View History (Cmd+Opt+H), the
  // same entry point used for notes/tasks — there is no per-channel history
  // button in the channel view (gh#131 bug fix).
  await window.locator('[data-testid="chat-message-composer"]').waitFor({ timeout: 15000 });
  await window.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+h' : 'Control+Alt+h');

  await expect(window.locator('[data-testid="channel-history-overlay"]')).toBeVisible({
    timeout: 10000,
  });
}

test.describe('Chat Channel History Viewer UI', () => {
  test.setTimeout(120000);

  test('opens from the channel view and shows a session list + transcript preview', async ({
    launchInstance,
  }) => {
    const instanceId = `chat-history-overview-${Date.now()}`;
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

    const { channelId } = await seedChannelWithTwoMessages(window, socketPath, 'history-general');

    await openChannelHistory(window, channelId);

    const sessionList = window.locator('[data-testid="channel-history-session-list"]');
    await expect(sessionList).toBeVisible();

    const sessionItems = window.locator('[data-testid="channel-history-session-item"]');
    await expect(sessionItems.first()).toBeVisible({ timeout: 10000 });

    const detailPane = window.locator('[data-testid="channel-history-detail-pane"]');
    await expect(detailPane).toBeVisible({ timeout: 10000 });
    await expect(detailPane).toContainText('First history point');
  });

  test('closes with the close button', async ({ launchInstance }) => {
    const instanceId = `chat-history-close-${Date.now()}`;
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

    const { channelId } = await seedChannelWithTwoMessages(window, socketPath, 'history-close');

    await openChannelHistory(window, channelId);

    await window.locator('[data-testid="channel-history-close-btn"]').click();

    await expect(window.locator('[data-testid="channel-history-overlay"]')).not.toBeVisible({
      timeout: 5000,
    });
  });

  test('shows a diff view comparing two points in the channel history', async ({
    launchInstance,
  }) => {
    const instanceId = `chat-history-diff-${Date.now()}`;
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

    const { channelId } = await seedChannelWithTwoMessages(window, socketPath, 'history-diff');

    await openChannelHistory(window, channelId);

    const detailPane = window.locator('[data-testid="channel-history-detail-pane"]');
    await expect(detailPane).toBeVisible({ timeout: 10000 });

    const sliderRoot = window.locator('.MuiSlider-root');
    await expect(sliderRoot).toBeVisible({ timeout: 10000 });

    const sliderBox = await sliderRoot.boundingBox();
    if (!sliderBox) throw new Error('Slider not found');

    // Move to the earliest update and mark it as the diff anchor.
    await sliderRoot.click({ position: { x: 2, y: Math.floor(sliderBox.height / 2) } });
    const diffModeBtn = window.locator('[data-testid="channel-history-diff-mode-btn"]');
    await expect(diffModeBtn).toBeVisible({ timeout: 5000 });
    await diffModeBtn.click();

    // Move to the most recent update and show the diff against the anchor.
    await sliderRoot.click({
      position: { x: sliderBox.width - 2, y: Math.floor(sliderBox.height / 2) },
    });
    const showDiffBtn = window.locator('[data-testid="channel-history-show-diff-btn"]');
    await expect(showDiffBtn).toBeVisible({ timeout: 5000 });
    await showDiffBtn.click();

    const diffView = window.locator('[data-testid="channel-history-diff-view"]');
    await expect(diffView).toBeVisible({ timeout: 5000 });

    const paneA = window.locator('[data-testid="channel-history-diff-pane-a"]');
    const paneB = window.locator('[data-testid="channel-history-diff-pane-b"]');
    await expect(paneA).toBeVisible();
    await expect(paneB).toBeVisible();
    await expect(paneA).toContainText('First history point');
    await expect(paneB).toContainText('Second history point');
  });

  test('can create a revision tag from the current history point', async ({ launchInstance }) => {
    const instanceId = `chat-history-tag-${Date.now()}`;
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

    const { channelId } = await seedChannelWithTwoMessages(window, socketPath, 'history-tag');

    await openChannelHistory(window, channelId);

    const createTagBtn = window.locator('[data-testid="channel-history-create-tag-btn"]');
    await expect(createTagBtn).toBeVisible({ timeout: 10000 });
    await createTagBtn.click();

    const tagNameInput = window.locator('[data-testid="channel-history-tag-name-input"]');
    await expect(tagNameInput).toBeVisible({ timeout: 3000 });
    await tagNameInput.fill('Release v1.0');
    await tagNameInput.press('Enter');

    const tagBadge = window.locator('[data-testid="channel-history-tag-badge"]', {
      hasText: 'Release v1.0',
    });
    await expect(tagBadge).toBeVisible({ timeout: 5000 });
  });

  test('does not show restore or duplicate affordances (channels do not support rollback)', async ({
    launchInstance,
  }) => {
    const instanceId = `chat-history-no-restore-${Date.now()}`;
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

    const { channelId } = await seedChannelWithTwoMessages(
      window,
      socketPath,
      'history-no-restore'
    );

    await openChannelHistory(window, channelId);

    const detailPane = window.locator('[data-testid="channel-history-detail-pane"]');
    await expect(detailPane).toBeVisible({ timeout: 10000 });

    await expect(window.locator('[data-testid="channel-history-restore-btn"]')).toHaveCount(0);
    await expect(window.locator('[data-testid="channel-history-duplicate-btn"]')).toHaveCount(0);
  });
});
