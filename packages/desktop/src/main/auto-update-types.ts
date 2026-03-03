/**
 * Auto-Update Service Types
 *
 * Defines the interface for the auto-update service, used for both
 * the real implementation and test mocks.
 */

import type { UpdateInfo, UpdateDownloadProgress } from './ipc/contract';

export type AutoUpdateState = 'idle' | 'checking' | 'downloading' | 'downloaded' | 'error';

export interface AutoUpdateEvents {
  checking: [];
  'update-available': [info: UpdateInfo];
  'update-not-available': [info: UpdateInfo];
  'download-progress': [progress: UpdateDownloadProgress];
  'update-downloaded': [info: UpdateInfo];
  /** Named 'update-error' to avoid Node.js EventEmitter's special 'error' throw behavior */
  'update-error': [message: string];
}

export interface IAutoUpdateService {
  /** Current state of the update process */
  readonly state: AutoUpdateState;

  /** Start periodic update checks */
  startPeriodicChecks(initialDelayMs: number, intervalMs: number): void;

  /** Trigger an update check. If manual=true, errors are shown to the user. */
  checkForUpdates(manual?: boolean): Promise<void>;

  /** Quit the app and install the downloaded update */
  quitAndInstall(): void;

  /** Clean up timers and listeners */
  dispose(): void;

  /** Register event listener */
  on<K extends keyof AutoUpdateEvents>(
    event: K,
    listener: (...args: AutoUpdateEvents[K]) => void
  ): this;

  /** Remove event listener */
  off<K extends keyof AutoUpdateEvents>(
    event: K,
    listener: (...args: AutoUpdateEvents[K]) => void
  ): this;
}
