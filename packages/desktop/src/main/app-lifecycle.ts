/**
 * App Lifecycle Handlers
 *
 * Handles before-quit (state saving), will-quit (graceful shutdown),
 * window-all-closed (macOS behavior), and powerMonitor resume (sleep/wake sync).
 *
 * Extracted from index.ts to reduce god-file complexity.
 */

import { app, powerMonitor } from 'electron';
import { safeBroadcast } from './safe-broadcast';
import { discoverNewNotes } from './note-discovery';
import type { CRDTManager } from './crdt';
import type { SqliteDatabase } from './database';
import type { SDWatcherManager } from './sd-watcher-manager';
import type { IPCHandlers } from './ipc';
import type { WindowStateManager } from './window-state-manager';
import type { WebServerManager } from './web-server/manager';
import type { ProfileLock } from '@notecove/shared';
import type { InstanceRegistry } from './instance-registry';

/**
 * Mutable references to app-level managers.
 * These are passed by index.ts and accessed by lifecycle handlers.
 */
export interface AppManagers {
  crdtManager: CRDTManager | null;
  database: SqliteDatabase | null;
  sdWatcherManager: SDWatcherManager | null;
  ipcHandlers: IPCHandlers | null;
  windowStateManager: WindowStateManager | null;
  webServerManager: WebServerManager | null;
  profileLock: ProfileLock | null;
  instanceRegistry: InstanceRegistry | null;
  cliServer: { close: () => Promise<void> } | null;
}

// Shutdown state flags
let isQuitting = false;
let isExplicitQuit = false;
let beforeQuitSaved = false;

// Flag to prevent quitting during profile picker → main window transition
// When true, window-all-closed will NOT trigger app.quit() on non-macOS platforms
let isInStartupTransition = false;

/** Returns true if an explicit quit has been requested (for macOS window-all-closed) */
export function getIsExplicitQuit(): boolean {
  return isExplicitQuit;
}

/**
 * Set the startup transition flag.
 * Call with true before showing profile picker, and false after main window is ready.
 * This prevents app.quit() from being called when profile picker closes on Linux/Windows.
 */
export function setStartupTransition(inTransition: boolean): void {
  isInStartupTransition = inTransition;
  console.log(`[Lifecycle] Startup transition: ${inTransition}`);
}

/**
 * Register the window-all-closed handler.
 * Must be called early (before app.whenReady) so it's active during
 * the profile picker → main window transition when windows briefly hit zero.
 */
export function registerWindowAllClosedHandler(): void {
  void app.on('window-all-closed', () => {
    // Don't quit during startup transition (profile picker → main window)
    if (isInStartupTransition) {
      console.log('[Lifecycle] window-all-closed during startup transition - not quitting');
      return;
    }
    if (process.platform !== 'darwin' || isExplicitQuit) {
      app.quit();
    }
  });
}

/**
 * Register app lifecycle event handlers that depend on managers.
 * Call this once from index.ts after managers are initialized.
 */
export function registerLifecycleHandlers(managers: AppManagers): void {
  // System resume from sleep — sync all SDs
  powerMonitor.on('resume', () => {
    handlePowerResume(managers);
  });

  // Save state before windows close
  app.on('before-quit', (event) => {
    handleBeforeQuit(event, managers);
  });

  // Graceful shutdown after windows close
  app.on('will-quit', (event) => {
    handleWillQuit(event, managers);
  });
}

function handlePowerResume(managers: AppManagers): void {
  console.log('[PowerMonitor] System resumed from sleep, triggering activity and deletion sync...');

  // Sync all storage directories - activity sync
  /* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
  for (const [sdId, activitySync] of (
    managers.sdWatcherManager?.getActivitySyncs() ?? new Map()
  ).entries()) {
    console.log(`[PowerMonitor] Syncing activity for SD ${sdId}...`);
    void (async () => {
      try {
        const affectedNotes = await activitySync.syncFromOtherInstances();
        console.log(
          `[PowerMonitor] SD ${sdId} activity sync complete, affected notes:`,
          Array.from(affectedNotes)
        );

        if (affectedNotes.size > 0) {
          const noteIds = Array.from(affectedNotes);
          /* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
          safeBroadcast('note:externalUpdate', {
            operation: 'sync-resume',
            noteIds,
          });
        }
      } catch (error) {
        console.error(`[PowerMonitor] Failed to sync activity for SD ${sdId}:`, error);
      }
    })();
  }

  // Sync all storage directories - deletion sync
  /* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
  for (const [sdId, deletionSync] of (
    managers.sdWatcherManager?.getDeletionSyncs() ?? new Map()
  ).entries()) {
    console.log(`[PowerMonitor] Syncing deletions for SD ${sdId}...`);
    void (async () => {
      try {
        const deletedNotes = await deletionSync.syncFromOtherInstances();
        console.log(
          `[PowerMonitor] SD ${sdId} deletion sync complete, deleted notes:`,
          Array.from(deletedNotes)
        );
        /* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
      } catch (error) {
        console.error(`[PowerMonitor] Failed to sync deletions for SD ${sdId}:`, error);
      }
    })();
  }

  // Delayed note discovery (wait for cloud sync)
  setTimeout(() => {
    console.log('[PowerMonitor] Starting note discovery scan...');
    void (async () => {
      if (!managers.database) {
        console.error('[PowerMonitor] Database not initialized');
        return;
      }
      try {
        const storageDirs = await managers.database.getAllStorageDirs();
        for (const sd of storageDirs) {
          console.log(`[PowerMonitor] Discovering notes for SD ${sd.id}...`);
          try {
            if (managers.crdtManager) {
              const discovered = await discoverNewNotes(
                sd.id,
                sd.path,
                managers.database,
                managers.crdtManager
              );
              if (discovered.size > 0) {
                console.log(
                  `[PowerMonitor] Discovered ${discovered.size} new notes in SD ${sd.id}:`,
                  Array.from(discovered)
                );
              } else {
                console.log(`[PowerMonitor] No new notes discovered in SD ${sd.id}`);
              }
            }
          } catch (error: unknown) {
            console.error(`[PowerMonitor] Failed to discover notes for SD ${sd.id}:`, error);
          }
        }
        console.log('[PowerMonitor] Note discovery scan complete');
      } catch (error: unknown) {
        console.error('[PowerMonitor] Failed to get storage directories:', error);
      }
    })();
  }, 5000);
}

function handleBeforeQuit(event: Electron.Event, managers: AppManagers): void {
  isExplicitQuit = true;

  if (isQuitting || beforeQuitSaved) return;

  event.preventDefault();
  beforeQuitSaved = true;

  console.log('[App] Saving state (before-quit)...');

  void (async () => {
    try {
      // 1. Save CRDT snapshots FIRST (while notes are still loaded)
      if (managers.crdtManager) {
        console.log('[App] Flushing CRDT updates before quit...');
        await managers.crdtManager.flush();
        const pendingCount = managers.crdtManager.getPendingSnapshotCount();
        if (pendingCount > 0) {
          console.log(`[App] Creating pre-quit snapshots for ${pendingCount} notes...`);
          await managers.crdtManager.flushSnapshots();
          console.log('[App] Pre-quit snapshots saved');
        }
      }

      // 2. Save window state
      if (managers.windowStateManager) {
        const states = managers.windowStateManager.getCurrentState();
        console.log(`[App] Captured ${states.length} window state(s)`);
        await managers.windowStateManager.saveState();
        console.log('[App] Window state saved to database');
      }
    } catch (error) {
      console.error('[App] Failed to save state before quit:', error);
    }
    app.quit();
  })();
}

function handleWillQuit(event: Electron.Event, managers: AppManagers): void {
  if (isQuitting) return;

  event.preventDefault();
  isQuitting = true;

  console.log('[App] Starting graceful shutdown...');

  const isTestMode = process.env['NODE_ENV'] === 'test' || process.env['E2E_FAST_SHUTDOWN'] === '1';
  if (isTestMode) {
    setTimeout(() => {
      console.warn('[App] Shutdown timeout reached in test mode, forcing quit');
      app.exit(0);
    }, 4000);
  }

  void (async () => {
    try {
      // 0. Dispose window state manager
      if (managers.windowStateManager) {
        managers.windowStateManager.dispose();
        managers.windowStateManager = null;
      }

      // 1. Final CRDT flush
      const manager = managers.crdtManager;
      if (manager) {
        console.log('[App] Final CRDT flush...');
        await manager.flush();
        console.log('[App] CRDT updates flushed');
        console.log('[App] Destroying CRDT manager...');
        manager.destroy();
      }

      // 2. Stop web server
      if (managers.webServerManager?.isRunning()) {
        console.log('[App] Stopping web server...');
        await managers.webServerManager.stop();
        console.log('[App] Web server stopped');
      }

      // 3. Destroy IPC handlers
      if (managers.ipcHandlers) {
        console.log('[App] Destroying IPC handlers...');
        managers.ipcHandlers.destroy();
      }

      // 4. Clean up SD watchers
      if (managers.sdWatcherManager) {
        managers.sdWatcherManager.stopPollingGroup();
        const syncTimeout = isTestMode ? 1000 : 5000;
        await managers.sdWatcherManager.waitForPendingSyncs(syncTimeout);
        await managers.sdWatcherManager.cleanupAllWatchers();
      }

      // 5. Close database
      if (managers.database) {
        console.log('[App] Closing database...');
        await managers.database.close();
        console.log('[App] Database closed successfully');
      }

      // 6. Release profile lock
      if (managers.profileLock) {
        console.log('[App] Releasing profile lock...');
        await managers.profileLock.release();
        console.log('[App] Profile lock released');
      }

      // 7. Stop CLI server
      if (managers.cliServer) {
        console.log('[App] Stopping CLI server...');
        await managers.cliServer.close();
        console.log('[App] CLI server stopped');
      }

      // 8. Unregister instance
      if (managers.instanceRegistry) {
        console.log('[App] Unregistering instance from registry...');
        await managers.instanceRegistry.unregister();
        console.log('[App] Instance unregistered');
      }

      console.log('[App] Graceful shutdown complete');
      app.exit(0);
    } catch (error: unknown) {
      console.error('[App] Error during graceful shutdown:', error);
      app.exit(1);
    }
  })();
}
