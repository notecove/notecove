/**
 * Shared utilities for cross-machine sync E2E tests
 *
 * Common helpers and setup functions used across multiple test files.
 */

import { ElectronApplication, Page } from 'playwright';
import { FileSyncSimulator } from './utils/sync-simulator';

/**
 * Options for waitForSyncBarrier
 */
export interface WaitForSyncBarrierOptions {
  /** Timeout for file sync barrier in ms (default 30000) */
  fileSyncTimeoutMs?: number;
  /** Timeout for UI sync polling in ms (default 30000) */
  uiSyncTimeoutMs?: number;
  /** Polling interval for UI sync check in ms (default 500) */
  pollIntervalMs?: number;
  /** Whether to log progress (default true) */
  verbose?: boolean;
}

/**
 * Wait for file sync to complete.
 *
 * This is a simpler barrier that only ensures all files are synced between SD directories.
 * It doesn't wait for ActivitySync to process - that's handled by Playwright's retrying assertions.
 *
 * Use this when you want deterministic file sync without blocking on ActivitySync.
 */
export async function waitForFileSyncBarrier(
  simulator: FileSyncSimulator,
  options: { timeoutMs?: number; verbose?: boolean } = {}
): Promise<void> {
  const { timeoutMs = 30000, verbose = true } = options;

  const log = (msg: string) => {
    if (verbose) {
      console.log(`[FileSyncBarrier] ${msg}`);
    }
  };

  log('Flushing pending file syncs...');
  await simulator.barrier(timeoutMs);
  log('File syncs complete');
}

/**
 * Wait for sync to complete end-to-end:
 * 1. Flush all pending file syncs via simulator.barrier()
 * 2. Wait for each window's ActivitySync to process changes
 * 3. Give UI time to re-render
 *
 * NOTE: This full barrier may not work reliably if ActivitySync has pending syncs
 * that can't be resolved (e.g., waiting for files from other instances that don't exist).
 * Consider using waitForFileSyncBarrier + Playwright retrying assertions instead.
 */
export async function waitForSyncBarrier(
  simulator: FileSyncSimulator,
  windows: Page[],
  options: WaitForSyncBarrierOptions = {}
): Promise<void> {
  const {
    fileSyncTimeoutMs = 30000,
    uiSyncTimeoutMs = 30000,
    pollIntervalMs = 500,
    verbose = true,
  } = options;

  const log = (msg: string) => {
    if (verbose) {
      console.log(`[SyncBarrier] ${msg}`);
    }
  };

  // Phase 1: Complete all file syncs
  log('Phase 1: Flushing pending file syncs...');
  await simulator.barrier(fileSyncTimeoutMs);
  log('Phase 1: File syncs complete');

  // Phase 2: Wait for each window's ActivitySync to finish processing
  log(`Phase 2: Waiting for ${windows.length} window(s) to process sync...`);
  for (let i = 0; i < windows.length; i++) {
    const window = windows[i]!;
    await waitForWindowSyncComplete(window, {
      timeoutMs: uiSyncTimeoutMs,
      pollIntervalMs,
      windowLabel: `Window ${i + 1}`,
      verbose,
    });
  }
  log('Phase 2: All windows synced');

  // Phase 3: Small delay for UI to settle
  log('Phase 3: Waiting for UI to settle...');
  await new Promise((resolve) => setTimeout(resolve, 200));
  log('Sync barrier complete');
}

/**
 * Wait for a single window's ActivitySync to complete
 */
async function waitForWindowSyncComplete(
  window: Page,
  options: {
    timeoutMs: number;
    pollIntervalMs: number;
    windowLabel: string;
    verbose: boolean;
  }
): Promise<void> {
  const { timeoutMs, pollIntervalMs, windowLabel, verbose } = options;
  const startTime = Date.now();

  const log = (msg: string) => {
    if (verbose) {
      console.log(`[SyncBarrier] ${windowLabel}: ${msg}`);
    }
  };

  // Poll sync status until pendingCount is 0
  let lastPendingCount = -1;
  while (Date.now() - startTime < timeoutMs) {
    try {
      // Get sync status via IPC
      const syncStatus = await window.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return await (window as any).electronAPI?.sync?.getStatus?.();
      });

      const pendingCount = syncStatus?.pendingCount ?? 0;
      const isSyncing = syncStatus?.isSyncing ?? false;

      if (pendingCount !== lastPendingCount) {
        log(`pendingCount=${pendingCount}, isSyncing=${isSyncing}`);
        lastPendingCount = pendingCount;
      }

      if (pendingCount === 0 && !isSyncing) {
        log('Sync complete');
        return;
      }
    } catch (error) {
      // Window may not have the API ready yet, or may be closed
      log(`Error getting sync status: ${error}`);
    }

    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  throw new Error(
    `${windowLabel}: Timed out waiting for sync to complete after ${timeoutMs}ms. ` +
      `Last pendingCount: ${lastPendingCount}`
  );
}

/**
 * Helper to get the first window with a longer timeout.
 * The default firstWindow() timeout is 30 seconds, which can be flaky on slower machines.
 */
export async function getFirstWindow(app: ElectronApplication, timeoutMs = 60000): Promise<Page> {
  return app.waitForEvent('window', { timeout: timeoutMs });
}

/**
 * Type content in chunks with pauses to simulate human typing and trigger multiple sync operations.
 *
 * From QUESTIONS-1.md Q5: The goal is "ensuring that multiple sync operations have occurred on the note,
 * not that icloud syncs all the edits in one go."
 *
 * This function types content in chunks with pauses between them to trigger multiple
 * file sync operations, simulating how iCloud might sync a note incrementally rather than
 * all at once.
 */
export async function typeWithMultipleSyncs(window: Page, text: string): Promise<void> {
  // Split text into words
  const words = text.split(' ');

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const wordToType = i === 0 ? word! : ' ' + word!;

    // Type the word using keyboard input
    await window.keyboard.type(wordToType!);

    // Wait after each word (except the last one) to trigger multiple sync operations
    if (i < words.length - 1) {
      // 3-5 second pause to allow sync to trigger
      const pause = 3000 + Math.random() * 2000;
      console.log(`[Human Typing] Pausing for ${(pause / 1000).toFixed(1)}s to allow sync...`);
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
}
