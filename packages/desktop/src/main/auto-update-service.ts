/**
 * Auto-Update Service
 *
 * Wraps electron-updater's autoUpdater with state management, logging,
 * and event emission. This is a pure EventEmitter — it does NOT send IPC
 * directly. The IPC handler layer listens to these events and relays them.
 */

import { EventEmitter } from 'events';
import { autoUpdater } from 'electron-updater';
import type { UpdateInfo as ElectronUpdateInfo } from 'electron-updater';
import type { IAutoUpdateService, AutoUpdateState, AutoUpdateEvents } from './auto-update-types';
import type { UpdateInfo, UpdateDownloadProgress } from './ipc/contract';

interface Logger {
  info: (msg: string) => void;
  warn: (msg: string) => void;
  error: (msg: string) => void;
  debug?: (msg: string) => void;
}

/** Map electron-updater's UpdateInfo to our simplified contract type */
function toUpdateInfo(info: ElectronUpdateInfo): UpdateInfo {
  const result: UpdateInfo = { version: info.version };
  if (typeof info.releaseNotes === 'string') {
    result.releaseNotes = info.releaseNotes;
  }
  return result;
}

/**
 * Returns true if the available version is genuinely newer than the local version.
 * Strips pre-release suffix from localVersion before comparing base versions, so
 * a nightly at the same base (e.g. "1.0.1-nightly.xxx" vs "1.0.1") is treated as
 * already at that version and returns false (no update needed).
 */
export function isUpdateNeeded(localVersion: string, availableVersion: string): boolean {
  const parseBase = (v: string): [number, number, number] => {
    const base = v.split('-')[0] ?? v;
    const parts = base.split('.').map(Number);
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
  };
  const [lMaj, lMin, lPatch] = parseBase(localVersion);
  const [aMaj, aMin, aPatch] = parseBase(availableVersion);
  if (aMaj !== lMaj) return aMaj > lMaj;
  if (aMin !== lMin) return aMin > lMin;
  return aPatch > lPatch;
}

export class AutoUpdateService extends EventEmitter implements IAutoUpdateService {
  private _state: AutoUpdateState = 'idle';
  private initialDelayTimer: ReturnType<typeof setTimeout> | null = null;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;
  private logger: Logger;
  private currentVersion: string;

  /** Whether the current check was triggered manually (show errors to user) */
  private _isManualCheck = false;

  // Bound listeners stored for cleanup (typed to match electron-updater's event signatures)
  private boundOnUpdateAvailable: (info: ElectronUpdateInfo) => void;
  private boundOnUpdateNotAvailable: (info: ElectronUpdateInfo) => void;
  private boundOnDownloadProgress: (progress: UpdateDownloadProgress) => void;
  private boundOnUpdateDownloaded: (event: ElectronUpdateInfo) => void;
  private boundOnError: (error: Error) => void;

  constructor(logger: Logger, currentVersion = '') {
    super();
    this.logger = logger;
    this.currentVersion = currentVersion;

    // Configure autoUpdater
    // Disable auto-download so we control when downloads start — this lets our guards
    // (version comparison, Linux non-AppImage check) fully cancel unwanted downloads
    // rather than only suppressing the notification while a download runs in the background.
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    // Force channel to 'latest' so nightly builds (which have a pre-release version
    // like 0.3.11-nightly.20250328) don't cause electron-updater to look for
    // nightly-mac.yml — a file that doesn't exist on the update server.
    autoUpdater.channel = 'latest';

    // Wire electron-updater's logger to ours so we can see URLs and debug info
    autoUpdater.logger = {
      info: (msg: unknown) => this.logger.info(`[electron-updater] ${String(msg)}`),
      warn: (msg: unknown) => this.logger.warn(`[electron-updater] ${String(msg)}`),
      error: (msg: unknown) => this.logger.error(`[electron-updater] ${String(msg)}`),
      debug: (msg: unknown) => this.logger.debug?.(`[electron-updater] ${String(msg)}`),
    };

    // Bind event handlers — map electron-updater types to our contract types
    this.boundOnUpdateAvailable = (info: ElectronUpdateInfo) => {
      // Belt-and-suspenders guard: skip if available version is not genuinely newer.
      // Handles the case where a nightly build (e.g. "1.0.1-nightly.xxx") would be
      // offered "1.0.1" by electron-updater, which semver considers an upgrade.
      if (this.currentVersion && !isUpdateNeeded(this.currentVersion, info.version)) {
        this._state = 'idle';
        this.logger.warn(
          `[AutoUpdate] Skipping offered v${info.version} — local v${this.currentVersion} is already >= available`
        );
        this.emit('update-not-available', toUpdateInfo(info));
        return;
      }

      // On Linux non-AppImage, don't try to download — just notify
      if (process.platform === 'linux' && !process.env['APPIMAGE']) {
        this._state = 'idle';
        this.logger.info(
          `[AutoUpdate] Update available: v${info.version} (manual download required on Linux)`
        );
        const contractInfo = toUpdateInfo(info);
        contractInfo.manualDownloadRequired = true;
        this.emit('update-available', contractInfo);
        return;
      }
      this._state = 'downloading';
      this.logger.info(`[AutoUpdate] Update available: v${info.version}`);
      this.emit('update-available', toUpdateInfo(info));
      // Trigger the download manually — autoDownload is false so electron-updater
      // won't start it on its own. Errors are handled by the registered 'error' listener.
      void autoUpdater.downloadUpdate().catch(() => {});
    };

    this.boundOnUpdateNotAvailable = (info: ElectronUpdateInfo) => {
      this._state = 'idle';
      this.logger.info(`[AutoUpdate] No update available (current: v${info.version})`);
      this.emit('update-not-available', toUpdateInfo(info));
    };

    this.boundOnDownloadProgress = (progress: UpdateDownloadProgress) => {
      this.emit('download-progress', progress);
    };

    this.boundOnUpdateDownloaded = (info: ElectronUpdateInfo) => {
      this._state = 'downloaded';
      this.logger.info(`[AutoUpdate] Update downloaded: v${info.version}`);
      this.emit('update-downloaded', toUpdateInfo(info));
    };

    this.boundOnError = (error: Error) => {
      if (this._isManualCheck) {
        this._state = 'error';
        this.logger.error(`[AutoUpdate] Error: ${error.message}`);
        this.emit('update-error', error.message);
      } else {
        // Automatic checks fail silently — just log and return to idle
        this._state = 'idle';
        this.logger.info(`[AutoUpdate] Automatic check failed (silent): ${error.message}`);
      }
    };

    // Log the resolved update feed URL for diagnostics
    try {
      const channel = autoUpdater.channel ?? 'latest';
      const feedUrl = (autoUpdater as unknown as { getFeedURL?: () => string }).getFeedURL?.();
      this.logger.info(
        `[AutoUpdate] Feed URL: ${feedUrl ?? '(not yet resolved)'}, channel: ${channel}`
      );
    } catch {
      // getFeedURL may not be available on all providers
    }

    // Register listeners on autoUpdater
    autoUpdater.on('update-available', this.boundOnUpdateAvailable);
    autoUpdater.on('update-not-available', this.boundOnUpdateNotAvailable);
    autoUpdater.on('download-progress', this.boundOnDownloadProgress);
    autoUpdater.on('update-downloaded', this.boundOnUpdateDownloaded);
    autoUpdater.on('error', this.boundOnError);
  }

  get state(): AutoUpdateState {
    return this._state;
  }

  startPeriodicChecks(initialDelayMs: number, intervalMs: number): void {
    this.logger.info(
      `[AutoUpdate] Starting periodic checks (initial: ${initialDelayMs}ms, interval: ${intervalMs}ms)`
    );

    this.initialDelayTimer = setTimeout(() => {
      void this.checkForUpdates();

      this.intervalTimer = setInterval(() => {
        void this.checkForUpdates();
      }, intervalMs);
    }, initialDelayMs);
  }

  async checkForUpdates(manual = false): Promise<void> {
    if (this._state === 'checking') {
      this.logger.info('[AutoUpdate] Check already in progress, skipping');
      return;
    }

    if (this._state === 'downloading') {
      this.logger.info('[AutoUpdate] Download in progress, skipping check');
      return;
    }

    if (this._state === 'downloaded') {
      this.logger.info('[AutoUpdate] Update already downloaded, skipping check');
      return;
    }

    this._isManualCheck = manual;
    this._state = 'checking';
    this.logger.info(`[AutoUpdate] Checking for updates...${manual ? ' (manual)' : ''}`);
    this.emit('checking');

    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (manual) {
        this._state = 'error';
        this.logger.error(`[AutoUpdate] Check failed: ${message}`);
        this.emit('update-error', message);
      } else {
        // Automatic checks fail silently — just log and return to idle
        this._state = 'idle';
        this.logger.info(`[AutoUpdate] Automatic check failed (silent): ${message}`);
      }
    }
  }

  quitAndInstall(): void {
    if (this._state !== 'downloaded') {
      this.logger.warn('[AutoUpdate] No update downloaded, cannot install');
      return;
    }

    this.logger.info('[AutoUpdate] Quitting and installing update...');
    autoUpdater.quitAndInstall();
  }

  dispose(): void {
    if (this.initialDelayTimer) {
      clearTimeout(this.initialDelayTimer);
      this.initialDelayTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }

    // Remove listeners from autoUpdater
    autoUpdater.off('update-available', this.boundOnUpdateAvailable);
    autoUpdater.off('update-not-available', this.boundOnUpdateNotAvailable);
    autoUpdater.off('download-progress', this.boundOnDownloadProgress);
    autoUpdater.off('update-downloaded', this.boundOnUpdateDownloaded);
    autoUpdater.off('error', this.boundOnError);

    this.removeAllListeners();
  }

  // Type-safe event methods
  override on<K extends keyof AutoUpdateEvents>(
    event: K,
    listener: (...args: AutoUpdateEvents[K]) => void
  ): this {
    return super.on(event, listener as (...args: unknown[]) => void);
  }

  override off<K extends keyof AutoUpdateEvents>(
    event: K,
    listener: (...args: AutoUpdateEvents[K]) => void
  ): this {
    return super.off(event, listener as (...args: unknown[]) => void);
  }
}
