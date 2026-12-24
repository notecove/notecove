/**
 * E2E Tests for Sync Nearby window (macOS Phase 1 — manual trigger).
 *
 * Uses TEST_MPC_MOCK=1 to inject fake peer events instead of real MultipeerConnectivity.
 * Mock helpers:
 *   mpc.testMockPeerFound(peerId, displayName) — simulate a peer appearing
 *   mpc.testMockConnectAndSync(peerName, itemsExchanged) — simulate full connect + sync flow
 */

import { test, expect, type ElectronApplication } from './fixtures';
import { waitForAppReady } from './utils/e2e-wait-helpers';
import type { Page } from 'playwright';

async function openSyncNearbyWindow(electronApp: ElectronApplication): Promise<Page> {
  const windowPromise = electronApp.waitForEvent('window', { timeout: 10000 });
  await electronApp.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu();
    if (!menu) throw new Error('No application menu found');
    const toolsMenu = menu.items.find((item) => item.label === 'Tools');
    if (!toolsMenu?.submenu) throw new Error('Tools menu not found');
    const syncNearby = toolsMenu.submenu.items.find((item) => item.label === 'Sync Nearby');
    if (!syncNearby) throw new Error('Sync Nearby menu item not found');
    syncNearby.click?.(
      {} as Electron.KeyboardEvent,
      undefined as unknown as Electron.BrowserWindow,
      undefined as unknown as Electron.MenuItem
    );
  });
  return windowPromise;
}

test.describe('Sync Nearby window', () => {
  test.use({ extraEnv: { TEST_MPC_MOCK: '1' } });

  test('opens Sync Nearby window from the Tools menu', async ({ electronApp, page }) => {
    await waitForAppReady(page);
    const syncWindow = await openSyncNearbyWindow(electronApp);
    await expect(syncWindow.locator('[data-testid="sync-nearby-panel"]')).toBeVisible({
      timeout: 10000,
    });
  });

  test('shows discovering state immediately on open', async ({ electronApp, page }) => {
    await waitForAppReady(page);
    const syncWindow = await openSyncNearbyWindow(electronApp);
    await expect(syncWindow.locator('[data-testid="sync-nearby-panel"]')).toBeVisible({
      timeout: 10000,
    });
    await expect(syncWindow.locator('[data-testid="nearby-status-discovering"]')).toBeVisible({
      timeout: 5000,
    });
  });

  test('shows discovered peer in list', async ({ electronApp, page }) => {
    await waitForAppReady(page);
    const syncWindow = await openSyncNearbyWindow(electronApp);
    await expect(syncWindow.locator('[data-testid="sync-nearby-panel"]')).toBeVisible({
      timeout: 10000,
    });

    // Inject a mock peer via the test API
    await syncWindow.evaluate(() => {
      void window.electronAPI.mpc.testMockPeerFound('mock-peer-1', "Drew's MacBook Air");
    });

    await expect(syncWindow.locator('[data-testid="peer-item-mock-peer-1"]')).toBeVisible({
      timeout: 5000,
    });
    await expect(syncWindow.locator('text="Drew\'s MacBook Air"')).toBeVisible({ timeout: 3000 });
  });

  test('shows done state after mock sync completes', async ({ electronApp, page }) => {
    await waitForAppReady(page);
    const syncWindow = await openSyncNearbyWindow(electronApp);
    await expect(syncWindow.locator('[data-testid="sync-nearby-panel"]')).toBeVisible({
      timeout: 10000,
    });

    // Inject peer, click it, simulate full sync flow
    await syncWindow.evaluate(() => {
      void window.electronAPI.mpc.testMockPeerFound('mock-peer-1', "Drew's MacBook Air");
    });
    await syncWindow.locator('[data-testid="peer-item-mock-peer-1"]').click();

    await syncWindow.evaluate(() => {
      void window.electronAPI.mpc.testMockConnectAndSync("Drew's MacBook Air", 3);
    });

    await expect(syncWindow.locator('[data-testid="nearby-status-done"]')).toBeVisible({
      timeout: 10000,
    });
    await expect(syncWindow.locator('text=/Synced 3 items/')).toBeVisible({ timeout: 5000 });
  });

  test('cancel returns to idle and closes session', async ({ electronApp, page }) => {
    await waitForAppReady(page);
    const syncWindow = await openSyncNearbyWindow(electronApp);
    await expect(syncWindow.locator('[data-testid="sync-nearby-panel"]')).toBeVisible({
      timeout: 10000,
    });

    await syncWindow.locator('[data-testid="nearby-cancel-btn"]').click();
    await expect(syncWindow.locator('[data-testid="nearby-status-idle"]')).toBeVisible({
      timeout: 5000,
    });
  });

  // ---------------------------------------------------------------------------
  // Per-state text assertions (uses testMockFireState to step states one-at-a-time)
  // ---------------------------------------------------------------------------

  const PEER = "Alice's iPhone";

  async function openAndFireState(
    electronApp: ElectronApplication,
    page: Page,
    state: Parameters<typeof window.electronAPI.mpc.testMockFireState>[0]
  ): Promise<Page> {
    await waitForAppReady(page);
    const syncWindow = await openSyncNearbyWindow(electronApp);
    await expect(syncWindow.locator('[data-testid="sync-nearby-panel"]')).toBeVisible({
      timeout: 10000,
    });
    await syncWindow.evaluate(
      (s) => window.electronAPI.mpc.testMockFireState(s),
      state as Record<string, unknown>
    );
    return syncWindow;
  }

  test('shows "Connecting to…" text for connecting state', async ({ electronApp, page }) => {
    const syncWindow = await openAndFireState(electronApp, page, {
      status: 'connecting',
      peerName: PEER,
    });
    await expect(syncWindow.locator(`text="Connecting to ${PEER}…"`)).toBeVisible({
      timeout: 5000,
    });
  });

  test('shows "Handshaking with…" text for handshaking state', async ({ electronApp, page }) => {
    const syncWindow = await openAndFireState(electronApp, page, {
      status: 'handshaking',
      peerName: PEER,
    });
    await expect(syncWindow.locator(`text="Handshaking with ${PEER}…"`)).toBeVisible({
      timeout: 5000,
    });
  });

  test('shows "Awaiting approval from…" text for awaitingApproval state', async ({
    electronApp,
    page,
  }) => {
    const syncWindow = await openAndFireState(electronApp, page, {
      status: 'awaitingApproval',
      peerName: PEER,
    });
    await expect(syncWindow.locator(`text="Awaiting approval from ${PEER}…"`)).toBeVisible({
      timeout: 5000,
    });
  });

  test('shows "Exchanging activity logs with…" text for exchangingLogs state', async ({
    electronApp,
    page,
  }) => {
    const syncWindow = await openAndFireState(electronApp, page, {
      status: 'exchangingLogs',
      peerName: PEER,
    });
    await expect(syncWindow.locator(`text="Exchanging activity logs with ${PEER}…"`)).toBeVisible({
      timeout: 5000,
    });
  });

  test('shows singular "Checking 1 item with…" for candidateCount=1', async ({
    electronApp,
    page,
  }) => {
    const syncWindow = await openAndFireState(electronApp, page, {
      status: 'syncing',
      peerName: PEER,
      candidateCount: 1,
    });
    await expect(syncWindow.locator(`text="Checking 1 item with ${PEER}…"`)).toBeVisible({
      timeout: 5000,
    });
  });

  test('shows plural "Checking N items with…" for candidateCount>1', async ({
    electronApp,
    page,
  }) => {
    const syncWindow = await openAndFireState(electronApp, page, {
      status: 'syncing',
      peerName: PEER,
      candidateCount: 5,
    });
    await expect(syncWindow.locator(`text="Checking 5 items with ${PEER}…"`)).toBeVisible({
      timeout: 5000,
    });
  });

  test('shows "Already up to date with…" when itemsExchanged=0', async ({ electronApp, page }) => {
    const syncWindow = await openAndFireState(electronApp, page, {
      status: 'done',
      peerName: PEER,
      itemsExchanged: 0,
    });
    await expect(syncWindow.locator(`text="Already up to date with ${PEER}"`)).toBeVisible({
      timeout: 5000,
    });
  });

  test('shows singular "Synced 1 item with…" when itemsExchanged=1', async ({
    electronApp,
    page,
  }) => {
    const syncWindow = await openAndFireState(electronApp, page, {
      status: 'done',
      peerName: PEER,
      itemsExchanged: 1,
    });
    await expect(syncWindow.locator(`text="Synced 1 item with ${PEER}"`)).toBeVisible({
      timeout: 5000,
    });
  });

  test('shows plural "Synced N items with…" when itemsExchanged>1', async ({
    electronApp,
    page,
  }) => {
    const syncWindow = await openAndFireState(electronApp, page, {
      status: 'done',
      peerName: PEER,
      itemsExchanged: 4,
    });
    await expect(syncWindow.locator(`text="Synced 4 items with ${PEER}"`)).toBeVisible({
      timeout: 5000,
    });
  });

  test('shows error Alert and Try Again button for failed state', async ({ electronApp, page }) => {
    const syncWindow = await openAndFireState(electronApp, page, {
      status: 'failed',
      error: 'Connection timed out',
    });
    await expect(syncWindow.locator('text="Connection timed out"')).toBeVisible({ timeout: 5000 });
    await expect(syncWindow.locator('text="Try Again"')).toBeVisible({ timeout: 3000 });
  });

  test('cancel from in-progress state returns to idle', async ({ electronApp, page }) => {
    const syncWindow = await openAndFireState(electronApp, page, {
      status: 'connecting',
      peerName: PEER,
    });
    await expect(syncWindow.locator(`text="Connecting to ${PEER}…"`)).toBeVisible({
      timeout: 5000,
    });
    await syncWindow.locator('[data-testid="nearby-cancel-btn"]').click();
    await expect(syncWindow.locator('[data-testid="nearby-status-idle"]')).toBeVisible({
      timeout: 5000,
    });
  });
});
