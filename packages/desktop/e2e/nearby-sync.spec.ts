/**
 * Phase D: Desktop two-process Playwright integration tests for Nearby Sync.
 *
 * Uses real @notecove/mpc-native MultipeerConnectivity addon (no TEST_MPC_MOCK).
 * Two Electron instances run on the same machine and discover each other via
 * real MPC transport.
 *
 * Prerequisites:
 *   - mpc-native addon must be built for Electron ABI
 *     (run: cd packages/mpc-native && pnpm rebuild:electron)
 *
 * Timing: MPC peer discovery takes 2–15 seconds on macOS. Tests use 30s timeouts
 * for discovery and 15s for data-sync assertions.
 */

import { test, expect } from './fixtures';
import { waitForAppReady } from './utils/e2e-wait-helpers';
import type { ElectronApplication, Page } from 'playwright';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Wait for a nearby-sync state change matching the given status. */
async function waitForNearbyState(
  window: Page,
  status: string,
  timeoutMs = 30000
): Promise<{ status: string; peerName?: string; itemsExchanged?: number }> {
  return window.evaluate(
    ({ status: expectedStatus }) =>
      new Promise((resolve, reject) => {
        const timeoutId = setTimeout(
          () => reject(new Error(`nearbyState '${expectedStatus}' not reached within timeout`)),
          30000
        );
        window.electronAPI.mpc.onNearbyStateChanged((state) => {
          if (state.status === expectedStatus) {
            clearTimeout(timeoutId);
            resolve(state as { status: string; peerName?: string; itemsExchanged?: number });
          }
        });
      }),
    { status }
  );
}

/** Wait for at least one peerDiscovered event, return the first peerId. */
async function waitForPeerDiscovered(window: Page, timeoutMs = 30000): Promise<string> {
  return window.evaluate(
    ({ timeout }) =>
      new Promise<string>((resolve, reject) => {
        const timeoutId = setTimeout(
          () => reject(new Error(`peerDiscovered not fired within ${timeout}ms`)),
          timeout
        );
        window.electronAPI.mpc.onPeerDiscovered((peerId) => {
          clearTimeout(timeoutId);
          resolve(peerId);
        });
      }),
    { timeout: timeoutMs }
  );
}

/** Register an auto-approve handler that immediately approves all peer requests. */
async function setupAutoApprove(window: Page): Promise<void> {
  await window.evaluate(() => {
    window.electronAPI.mpc.onRequestApproval(async () => true);
  });
}

/**
 * Start a native MPC call on each window with a stagger between them rather
 * than truly concurrently. Real Nearby Sync usage is always cross-machine
 * (separate kernels); this avoids a same-kernel SIGKILL race that only
 * exists when two instances run on one machine, as our test harness does.
 * See the KNOWN TEST-HARNESS ISSUE comment on the top-level describe block.
 */
async function startStaggered(first: () => Promise<unknown>, second: () => Promise<unknown>) {
  await first();
  await new Promise((resolve) => setTimeout(resolve, 3000));
  await second();
}

// ---------------------------------------------------------------------------
// D1: Smoke test — MPC addon available + two-process peer discovery
// ---------------------------------------------------------------------------

test.describe('Nearby Sync — real MPC two-process (Phase D)', () => {
  // These tests do NOT use TEST_MPC_MOCK — they require the real native addon.

  // KNOWN TEST-HARNESS ISSUE (macOS 26.x / Tahoe): calling the real native MPC
  // discovery/sync APIs on BOTH instances at the exact same instant (via
  // Promise.all) reliably (100% reproduced) triggers an OS-level SIGKILL of
  // one instance, with no crash report. Confirmed via bisection: (a) two
  // plain Electron instances with no MPC calls never trigger it; (b) only one
  // instance calling the MPC APIs never triggers it; (c) staggering the two
  // instances' calls by a few seconds instead of calling concurrently avoids
  // it entirely. Root cause is presumed to be an OS/WindowServer-level race
  // when two processes on the SAME kernel invoke MultipeerConnectivity native
  // calls simultaneously (see the similar, unresolved electron/electron#49261
  // for the broader macOS 26.x SIGKILL-without-crash-report symptom; `--disable-gpu`
  // was also tried and did NOT help). This is a test-infrastructure artifact,
  // not a real end-user risk: real Nearby Sync usage is between two SEPARATE
  // physical Macs (separate kernels), which cannot exhibit a same-kernel
  // concurrent-syscall race regardless of timing. The tests below stagger
  // their native MPC calls accordingly to reflect realistic (cross-machine)
  // usage instead of this artificial same-kernel worst case.

  test('D1: mpc:isAvailable returns true in Electron', async ({ electronApp, page }) => {
    await waitForAppReady(page);
    const available = await page.evaluate(() => window.electronAPI.mpc.isAvailable());
    expect(available).toBe(true);
  });

  test('D1: two Electron instances discover each other via real MPC', async ({
    electronApp,
    page,
    launchInstance,
    storageDir,
  }) => {
    test.setTimeout(90000);

    await waitForAppReady(page);

    // Check MPC availability before launching a second instance
    const available = await page.evaluate(() => window.electronAPI.mpc.isAvailable());
    if (!available) {
      test.skip();
      return;
    }

    const inst2 = await launchInstance({ name: 'mpc-d1-2', storageDir });
    await waitForAppReady(inst2.window);

    // Set up peer-found listener on the default (inst1) window BEFORE starting discovery
    const peerFoundPromise = waitForPeerDiscovered(page, 30000);

    // Start discovery on both instances (staggered — see startStaggered doc comment)
    await startStaggered(
      () => page.evaluate(() => window.electronAPI.mpc.startDiscovery()),
      () => inst2.window.evaluate(() => window.electronAPI.mpc.startDiscovery())
    );

    // Wait for inst1 to discover inst2 (real MPC discovery typically takes 2–15 s)
    const peerId = await peerFoundPromise;
    expect(typeof peerId).toBe('string');
    expect(peerId.length).toBeGreaterThan(0);

    // Cleanup
    await Promise.all([
      page.evaluate(() => window.electronAPI.mpc.cancelDiscovery()),
      inst2.window.evaluate(() => window.electronAPI.mpc.cancelDiscovery()),
    ]);
  });

  // ---------------------------------------------------------------------------
  // D2: Full sync — two instances sync with auto-approval
  // ---------------------------------------------------------------------------

  test('D2: two instances complete a full sync via real MPC (auto-approve)', async ({
    electronApp,
    page,
    launchInstance,
    storageDir,
  }) => {
    test.setTimeout(120000);

    await waitForAppReady(page);

    const available = await page.evaluate(() => window.electronAPI.mpc.isAvailable());
    if (!available) {
      test.skip();
      return;
    }

    const inst2 = await launchInstance({ name: 'mpc-d2-2', storageDir });
    await waitForAppReady(inst2.window);

    // Set up auto-approval on both sides
    await Promise.all([setupAutoApprove(page), setupAutoApprove(inst2.window)]);

    // Set up done-state listener on inst1 before starting discovery
    const doneSateOnInst1 = page.evaluate(
      () =>
        new Promise<{ status: string; peerName?: string; itemsExchanged?: number }>(
          (resolve, reject) => {
            const timeout = setTimeout(
              () => reject(new Error('nearbyState done not reached within 60s')),
              60000
            );
            window.electronAPI.mpc.onNearbyStateChanged((state) => {
              if (state.status === 'done') {
                clearTimeout(timeout);
                resolve(state as { status: string; peerName?: string; itemsExchanged?: number });
              }
            });
          }
        )
    );

    // Listen for peer discovery on inst1, then auto-invite
    const peerFoundAndInvited = page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          window.electronAPI.mpc.onPeerDiscovered((peerId) => {
            void window.electronAPI.mpc.invitePeer(peerId).then(resolve);
          });
        })
    );

    // Start discovery on both (staggered — see startStaggered doc comment)
    await startStaggered(
      () => page.evaluate(() => window.electronAPI.mpc.startDiscovery()),
      () => inst2.window.evaluate(() => window.electronAPI.mpc.startDiscovery())
    );

    await peerFoundAndInvited;

    // Wait for the full sync to complete on inst1
    const doneState = await doneSateOnInst1;
    expect(doneState.status).toBe('done');
  });

  // ---------------------------------------------------------------------------
  // D3: Disconnect mid-sync — kill inst2, verify inst1 transitions to failed
  // ---------------------------------------------------------------------------

  test('D3: disconnect mid-sync transitions remaining instance to failed state', async ({
    electronApp,
    page,
    launchInstance,
    storageDir,
  }) => {
    test.setTimeout(120000);

    await waitForAppReady(page);

    const available = await page.evaluate(() => window.electronAPI.mpc.isAvailable());
    if (!available) {
      test.skip();
      return;
    }

    // Launch inst2 with a 2-second pre-protocol delay so the test has a reliable window to
    // call cancelDiscovery() after the MPC connection is established but before inst2 starts
    // the protocol exchange.
    const inst2 = await launchInstance({
      name: 'mpc-d3-2',
      storageDir,
      env: { TEST_MPC_PROTOCOL_DELAY_MS: '2000' },
    });
    await waitForAppReady(inst2.window);

    await Promise.all([setupAutoApprove(page), setupAutoApprove(inst2.window)]);

    // Set up failed-state listener on inst1 BEFORE discovery starts.
    const failedOnInst1 = page.evaluate(
      () =>
        new Promise<{ status: string; error?: string }>((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error('failed state not reached within 90s')),
            90000
          );
          window.electronAPI.mpc.onNearbyStateChanged((state) => {
            if (state.status === 'failed') {
              clearTimeout(timeout);
              resolve(state as { status: string; error?: string });
            }
          });
        })
    );

    // Start discovery on both instances (staggered — see startStaggered doc comment).
    await startStaggered(
      () => page.evaluate(() => window.electronAPI.mpc.startDiscovery()),
      () => inst2.window.evaluate(() => window.electronAPI.mpc.startDiscovery())
    );

    // Wait for inst1 to discover inst2, then invite.
    const peerId = await waitForPeerDiscovered(page, 30000);
    await page.evaluate((id) => window.electronAPI.mpc.invitePeer(id), peerId);

    // Wait for inst1 to reach 'connecting' (MPC session established).
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error('connecting state not reached within 30s')),
            30000
          );
          window.electronAPI.mpc.onNearbyStateChanged((state) => {
            if (state.status === 'connecting' || state.status === 'handshaking') {
              clearTimeout(timeout);
              resolve();
            }
          });
        })
    );

    // Disconnect inst2 while it is in the pre-protocol delay window.  The 2-second delay
    // guarantees the session is still open here; cancelDiscovery closes it cleanly, which
    // triggers onDisconnected on inst1 and causes both sides to error → 'failed'.
    await inst2.window.evaluate(() => window.electronAPI.mpc.cancelDiscovery());

    const failedState = await failedOnInst1;
    expect(failedState.status).toBe('failed');
  });

  // ---------------------------------------------------------------------------
  // D4: Background sync loop — mpc:startSync auto-discovers and syncs
  // ---------------------------------------------------------------------------

  test('D4: background sync loop discovers peer and completes a sync cycle', async ({
    electronApp,
    page,
    launchInstance,
    storageDir,
  }) => {
    test.setTimeout(120000);

    await waitForAppReady(page);

    const available = await page.evaluate(() => window.electronAPI.mpc.isAvailable());
    if (!available) {
      test.skip();
      return;
    }

    const inst2 = await launchInstance({ name: 'mpc-d4-2', storageDir });
    await waitForAppReady(inst2.window);

    await Promise.all([setupAutoApprove(page), setupAutoApprove(inst2.window)]);

    // Listen for nearbyState 'done' on inst1
    const donePromise = page.evaluate(
      () =>
        new Promise<{ status: string }>((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error('background sync did not complete within 60s')),
            60000
          );
          window.electronAPI.mpc.onNearbyStateChanged((state) => {
            if (state.status === 'done') {
              clearTimeout(timeout);
              resolve(state as { status: string });
            }
          });
        })
    );

    // Start background sync loop on both instances (staggered — see startStaggered doc comment)
    await startStaggered(
      () => page.evaluate(() => window.electronAPI.mpc.startSync()),
      () => inst2.window.evaluate(() => window.electronAPI.mpc.startSync())
    );

    const doneState = await donePromise;
    expect(doneState.status).toBe('done');

    // Stop the sync loop
    await Promise.all([
      page.evaluate(() => window.electronAPI.mpc.stopSync()),
      inst2.window.evaluate(() => window.electronAPI.mpc.stopSync()),
    ]);
  });

  // ---------------------------------------------------------------------------
  // D5: BUG-3 concurrent startSync guard — calling startSync while already
  //     syncing is a no-op (isSyncing guard in mpc-ipc-handler).
  // ---------------------------------------------------------------------------

  test('D5: calling startSync while already syncing is a no-op and sync completes', async ({
    electronApp,
    page,
    launchInstance,
    storageDir,
  }) => {
    test.setTimeout(120000);

    await waitForAppReady(page);

    const available = await page.evaluate(() => window.electronAPI.mpc.isAvailable());
    if (!available) {
      test.skip();
      return;
    }

    const inst2 = await launchInstance({ name: 'mpc-d5-2', storageDir });
    await waitForAppReady(inst2.window);

    await Promise.all([setupAutoApprove(page), setupAutoApprove(inst2.window)]);

    // Set up done listener BEFORE starting sync to avoid race with fast connections
    const donePromise = page.evaluate(
      () =>
        new Promise<{ status: string }>((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error('sync did not complete within 60s')),
            60000
          );
          window.electronAPI.mpc.onNearbyStateChanged((state) => {
            if (state.status === 'done') {
              clearTimeout(timeout);
              resolve(state as { status: string });
            }
          });
        })
    );

    // Start sync on both instances (staggered — see startStaggered doc comment)
    await startStaggered(
      () => page.evaluate(() => window.electronAPI.mpc.startSync()),
      () => inst2.window.evaluate(() => window.electronAPI.mpc.startSync())
    );

    // Call startSync again immediately on inst1 — isSyncing guard makes it a no-op
    await page.evaluate(() => window.electronAPI.mpc.startSync());

    const doneState = await donePromise;
    expect(doneState.status).toBe('done');

    await Promise.all([
      page.evaluate(() => window.electronAPI.mpc.stopSync()),
      inst2.window.evaluate(() => window.electronAPI.mpc.stopSync()),
    ]);
  });
});
