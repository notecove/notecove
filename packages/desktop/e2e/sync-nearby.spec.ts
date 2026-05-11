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
});
