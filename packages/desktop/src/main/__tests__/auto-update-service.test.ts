/**
 * Tests for AutoUpdateService
 *
 * These test the service's state management, event emission, periodic checking,
 * and guard behavior. electron-updater's autoUpdater is mocked.
 */

import { EventEmitter } from 'events';
import type { UpdateInfo, UpdateDownloadProgress } from '../ipc/contract';

// Create a mock autoUpdater that behaves like electron-updater's
const mockAutoUpdater = Object.assign(new EventEmitter(), {
  checkForUpdates: jest.fn().mockResolvedValue(undefined),
  downloadUpdate: jest.fn().mockResolvedValue(undefined),
  quitAndInstall: jest.fn(),
  autoDownload: true,
  autoInstallOnAppQuit: true,
  channel: undefined as string | undefined,
  logger: null as unknown,
});

jest.mock('electron-updater', () => ({
  autoUpdater: mockAutoUpdater,
}));

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
  },
}));

// Import after mocks
import { AutoUpdateService, isUpdateNeeded } from '../auto-update-service';

describe('isUpdateNeeded', () => {
  describe('returns false (skip update) when', () => {
    it('local nightly is at same base version as available release', () => {
      expect(isUpdateNeeded('1.0.1-nightly.20250328', '1.0.1')).toBe(false);
    });

    it('local patch is ahead of available', () => {
      expect(isUpdateNeeded('1.0.2', '1.0.1')).toBe(false);
    });

    it('versions are identical', () => {
      expect(isUpdateNeeded('1.0.1', '1.0.1')).toBe(false);
    });

    it('local minor is ahead of available', () => {
      expect(isUpdateNeeded('1.1.0', '1.0.9')).toBe(false);
    });

    it('local major is ahead of available', () => {
      expect(isUpdateNeeded('2.0.0', '1.9.9')).toBe(false);
    });

    it('local nightly base is already ahead of available patch', () => {
      expect(isUpdateNeeded('1.0.1-nightly.20250328', '1.0.0')).toBe(false);
    });
  });

  describe('returns true (proceed with update) when', () => {
    it('available patch is newer than local', () => {
      expect(isUpdateNeeded('1.0.1', '1.0.2')).toBe(true);
    });

    it('available patch is newer than local nightly at older base', () => {
      expect(isUpdateNeeded('1.0.1-nightly.20250328', '1.0.2')).toBe(true);
    });

    it('available minor is newer than local', () => {
      expect(isUpdateNeeded('1.0.9', '1.1.0')).toBe(true);
    });

    it('available major is newer than local', () => {
      expect(isUpdateNeeded('1.9.9', '2.0.0')).toBe(true);
    });
  });
});

describe('AutoUpdateService', () => {
  let service: AutoUpdateService;
  const mockLogger = {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockAutoUpdater.removeAllListeners();
    mockAutoUpdater.autoDownload = true; // reset before each test; constructor will set it
    mockAutoUpdater.checkForUpdates.mockResolvedValue(undefined);
    mockAutoUpdater.downloadUpdate.mockResolvedValue(undefined);
    service = new AutoUpdateService(mockLogger);
  });

  afterEach(() => {
    service.dispose();
    jest.useRealTimers();
  });

  describe('initialization', () => {
    it('should start in idle state', () => {
      expect(service.state).toBe('idle');
    });

    it('should not start checks automatically', () => {
      expect(mockAutoUpdater.checkForUpdates).not.toHaveBeenCalled();
    });

    it('should force channel to latest so nightly builds do not look for nightly-mac.yml', () => {
      expect(mockAutoUpdater.channel).toBe('latest');
    });

    it('should disable autoDownload so the service controls download timing', () => {
      expect(mockAutoUpdater.autoDownload).toBe(false);
    });
  });

  describe('startPeriodicChecks', () => {
    it('should schedule first check after initial delay', () => {
      service.startPeriodicChecks(10_000, 4 * 60 * 60 * 1000);

      expect(mockAutoUpdater.checkForUpdates).not.toHaveBeenCalled();

      jest.advanceTimersByTime(10_000);

      expect(mockAutoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    });

    it('should repeat checks at the interval after initial check', () => {
      const intervalMs = 4 * 60 * 60 * 1000; // 4 hours
      service.startPeriodicChecks(10_000, intervalMs);

      // Initial delay
      jest.advanceTimersByTime(10_000);
      expect(mockAutoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);

      // Simulate check completing (back to idle)
      mockAutoUpdater.emit('update-not-available', { version: '0.3.3' });

      // First interval
      jest.advanceTimersByTime(intervalMs);
      expect(mockAutoUpdater.checkForUpdates).toHaveBeenCalledTimes(2);
    });
  });

  describe('checkForUpdates', () => {
    it('should trigger autoUpdater.checkForUpdates', async () => {
      await service.checkForUpdates();
      expect(mockAutoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    });

    it('should transition to checking state', async () => {
      const checkingPromise = service.checkForUpdates();
      expect(service.state).toBe('checking');
      mockAutoUpdater.emit('update-not-available', { version: '0.3.3' });
      await checkingPromise;
    });

    it('should not check if already checking', async () => {
      // Start a check but don't resolve it
      const firstCheck = service.checkForUpdates();
      const secondCheck = service.checkForUpdates();

      expect(mockAutoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
      expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('already in progress'));

      // Resolve
      mockAutoUpdater.emit('update-not-available', { version: '0.3.3' });
      await firstCheck;
      await secondCheck;
    });

    it('should not check if already downloading', async () => {
      // Trigger check, then simulate download starting
      const check = service.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '0.4.0' });
      await check;

      // Now try to check again while downloading
      await service.checkForUpdates();
      // Only one actual call to checkForUpdates
      expect(mockAutoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    });
  });

  describe('event emission', () => {
    it('should emit checking event when check starts', async () => {
      const listener = jest.fn();
      service.on('checking', listener);

      const check = service.checkForUpdates();
      expect(listener).toHaveBeenCalledTimes(1);

      mockAutoUpdater.emit('update-not-available', { version: '0.3.3' });
      await check;
    });

    it('should emit update-available with info', async () => {
      const listener = jest.fn();
      service.on('update-available', listener);

      const check = service.checkForUpdates();

      const info: UpdateInfo = { version: '0.4.0', releaseNotes: 'Bug fixes' };
      mockAutoUpdater.emit('update-available', info);
      await check;

      expect(listener).toHaveBeenCalledWith(info);
      expect(service.state).toBe('downloading');
    });

    it('should emit download-progress with progress info', async () => {
      const listener = jest.fn();
      service.on('download-progress', listener);

      const check = service.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '0.4.0' });
      await check;

      const progress: UpdateDownloadProgress = {
        percent: 50,
        bytesPerSecond: 1024,
        transferred: 512,
        total: 1024,
      };
      mockAutoUpdater.emit('download-progress', progress);

      expect(listener).toHaveBeenCalledWith(progress);
    });

    it('should emit update-downloaded with info', async () => {
      const listener = jest.fn();
      service.on('update-downloaded', listener);

      const check = service.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '0.4.0' });
      await check;

      const info: UpdateInfo = { version: '0.4.0' };
      mockAutoUpdater.emit('update-downloaded', info);

      expect(listener).toHaveBeenCalledWith(info);
      expect(service.state).toBe('downloaded');
    });

    it('should emit error on manual check failure', async () => {
      const listener = jest.fn();
      service.on('update-error', listener);

      mockAutoUpdater.checkForUpdates.mockRejectedValueOnce(new Error('Network error'));
      await service.checkForUpdates(true);

      expect(listener).toHaveBeenCalledWith('Network error');
      expect(service.state).toBe('error');
    });

    it('should emit error when autoUpdater emits error during manual check', async () => {
      const listener = jest.fn();
      service.on('update-error', listener);

      const check = service.checkForUpdates(true);
      mockAutoUpdater.emit('error', new Error('Download failed'));
      await check;

      expect(listener).toHaveBeenCalledWith('Download failed');
      expect(service.state).toBe('error');
    });

    it('should silently fail on automatic check failure (no error event)', async () => {
      const listener = jest.fn();
      service.on('update-error', listener);

      mockAutoUpdater.checkForUpdates.mockRejectedValueOnce(new Error('Network error'));
      await service.checkForUpdates(); // manual=false by default

      expect(listener).not.toHaveBeenCalled();
      expect(service.state).toBe('idle');
    });

    it('should silently fail when autoUpdater emits error during automatic check', async () => {
      const listener = jest.fn();
      service.on('update-error', listener);

      const check = service.checkForUpdates(); // manual=false by default
      mockAutoUpdater.emit('error', new Error('Server unreachable'));
      await check;

      expect(listener).not.toHaveBeenCalled();
      expect(service.state).toBe('idle');
    });
  });

  describe('quitAndInstall', () => {
    it('should call autoUpdater.quitAndInstall', async () => {
      // Get to downloaded state
      const check = service.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '0.4.0' });
      await check;
      mockAutoUpdater.emit('update-downloaded', { version: '0.4.0' });

      service.quitAndInstall();
      expect(mockAutoUpdater.quitAndInstall).toHaveBeenCalledTimes(1);
    });

    it('should log when called without downloaded update', () => {
      service.quitAndInstall();
      expect(mockAutoUpdater.quitAndInstall).not.toHaveBeenCalled();
      expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('No update downloaded'));
    });
  });

  describe('error handling', () => {
    it('should not crash on manual check error', async () => {
      service.on('update-error', () => {}); // prevent unhandled
      mockAutoUpdater.checkForUpdates.mockRejectedValueOnce(new Error('fail'));
      await expect(service.checkForUpdates(true)).resolves.toBeUndefined();
    });

    it('should return to idle after error so next check can proceed', async () => {
      service.on('update-error', () => {}); // prevent unhandled
      mockAutoUpdater.checkForUpdates.mockRejectedValueOnce(new Error('fail'));
      await service.checkForUpdates(true);
      expect(service.state).toBe('error');

      // Should be able to check again (state resets on next check attempt)
      mockAutoUpdater.checkForUpdates.mockResolvedValueOnce(undefined);
      const check = service.checkForUpdates();
      expect(service.state).toBe('checking');

      mockAutoUpdater.emit('update-not-available', { version: '0.3.3' });
      await check;
      expect(service.state).toBe('idle');
    });
  });

  describe('dispose', () => {
    it('should clear periodic check timer', () => {
      service.startPeriodicChecks(10_000, 60_000);
      service.dispose();

      jest.advanceTimersByTime(100_000);
      expect(mockAutoUpdater.checkForUpdates).not.toHaveBeenCalled();
    });

    it('should remove autoUpdater listeners', () => {
      // Track if service receives events after dispose
      const listener = jest.fn();
      service.on('update-available', listener);
      service.dispose();

      // Add a no-op error handler on mock to prevent EventEmitter throw
      mockAutoUpdater.on('error', () => {});

      // Emitting events after dispose should not reach the service
      mockAutoUpdater.emit('update-available', { version: '1.0.0' });
      mockAutoUpdater.emit('error', new Error('test'));

      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('logging', () => {
    it('should log check start', async () => {
      const check = service.checkForUpdates();
      expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('Checking for updates'));
      mockAutoUpdater.emit('update-not-available', { version: '0.3.3' });
      await check;
    });

    it('should log when update available', async () => {
      const check = service.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '0.4.0' });
      await check;
      expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('0.4.0'));
    });

    it('should log errors on manual check', async () => {
      service.on('update-error', () => {}); // prevent unhandled
      mockAutoUpdater.checkForUpdates.mockRejectedValueOnce(new Error('Network error'));
      await service.checkForUpdates(true);
      expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Network error'));
    });

    it('should log silent failures on automatic check', async () => {
      mockAutoUpdater.checkForUpdates.mockRejectedValueOnce(new Error('Network error'));
      await service.checkForUpdates();
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.stringContaining('Automatic check failed (silent)')
      );
    });
  });

  describe('nightly builds', () => {
    // Primary guard: index.ts skips creating the service when buildInfo.isNightly is true.
    // Secondary guard: the service itself (when given a currentVersion) will also block
    // downgrade offers. Tests below cover the secondary guard; the primary guard is
    // tested implicitly by the service never being constructed for nightly builds.

    it('relays update-available when constructed without currentVersion (primary guard relied upon)', async () => {
      // service in beforeEach has no currentVersion — guard inactive
      const listener = jest.fn();
      service.on('update-available', listener);

      const check = service.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '0.3.11' });
      await check;

      expect(listener).toHaveBeenCalledWith(expect.objectContaining({ version: '0.3.11' }));
    });
  });

  describe('version guard', () => {
    let guardedService: AutoUpdateService;

    beforeEach(() => {
      // Dispose outer service so only guardedService listens to mockAutoUpdater in each test.
      // Without this, both services respond to emitted events and downloadUpdate counts double.
      service.dispose();
    });

    afterEach(() => {
      guardedService?.dispose();
    });

    it('blocks update when nightly local version is at same base as available release', async () => {
      guardedService = new AutoUpdateService(mockLogger, '1.0.1-nightly.20250328');
      const availableListener = jest.fn();
      const notAvailableListener = jest.fn();
      guardedService.on('update-available', availableListener);
      guardedService.on('update-not-available', notAvailableListener);

      const check = guardedService.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '1.0.1' });
      await check;

      expect(availableListener).not.toHaveBeenCalled();
      expect(notAvailableListener).toHaveBeenCalled();
      expect(guardedService.state).toBe('idle');
      expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('1.0.1'));
    });

    it('blocks update when local release version is ahead of available', async () => {
      guardedService = new AutoUpdateService(mockLogger, '1.0.2');
      const availableListener = jest.fn();
      guardedService.on('update-available', availableListener);

      const check = guardedService.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '1.0.1' });
      await check;

      expect(availableListener).not.toHaveBeenCalled();
      expect(guardedService.state).toBe('idle');
    });

    it('allows update when available version is genuinely newer', async () => {
      guardedService = new AutoUpdateService(mockLogger, '1.0.1');
      const availableListener = jest.fn();
      guardedService.on('update-available', availableListener);

      const check = guardedService.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '1.0.2' });
      await check;

      expect(availableListener).toHaveBeenCalledWith(expect.objectContaining({ version: '1.0.2' }));
      expect(guardedService.state).toBe('downloading');
    });

    it('allows update for nightly when available version has a newer base', async () => {
      guardedService = new AutoUpdateService(mockLogger, '1.0.1-nightly.20250328');
      const availableListener = jest.fn();
      guardedService.on('update-available', availableListener);

      const check = guardedService.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '1.0.2' });
      await check;

      expect(availableListener).toHaveBeenCalledWith(expect.objectContaining({ version: '1.0.2' }));
      expect(guardedService.state).toBe('downloading');
    });

    it('guard is inactive when constructed without currentVersion', async () => {
      guardedService = new AutoUpdateService(mockLogger);
      const availableListener = jest.fn();
      guardedService.on('update-available', availableListener);

      const check = guardedService.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '0.1.0' });
      await check;

      expect(availableListener).toHaveBeenCalled();
    });

    it('triggers downloadUpdate when a genuine update is accepted', async () => {
      guardedService = new AutoUpdateService(mockLogger, '1.0.1');

      const check = guardedService.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '1.0.2' });
      await check;

      expect(mockAutoUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
    });

    it('does not trigger downloadUpdate when secondary guard blocks same-base nightly update', async () => {
      guardedService = new AutoUpdateService(mockLogger, '1.0.1-nightly.20250328');

      const check = guardedService.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '1.0.1' });
      await check;

      expect(mockAutoUpdater.downloadUpdate).not.toHaveBeenCalled();
    });
  });

  describe('linux non-AppImage behavior', () => {
    const originalPlatform = process.platform;
    const originalEnv = process.env['APPIMAGE'];

    beforeEach(() => {
      Object.defineProperty(process, 'platform', { value: 'linux', writable: true });
      delete process.env['APPIMAGE'];
    });

    afterEach(() => {
      Object.defineProperty(process, 'platform', { value: originalPlatform, writable: true });
      if (originalEnv !== undefined) {
        process.env['APPIMAGE'] = originalEnv;
      }
    });

    it('should set manualDownloadRequired on Linux non-AppImage', async () => {
      // Need to create a fresh service after changing platform
      service.dispose();
      service = new AutoUpdateService(mockLogger);

      const listener = jest.fn();
      service.on('update-available', listener);

      const check = service.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '0.4.0' });
      await check;

      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({ manualDownloadRequired: true })
      );
      // Should return to idle (no download attempted)
      expect(service.state).toBe('idle');
    });

    it('autoDownload is disabled (global behavior, Linux non-AppImage verified)', () => {
      service.dispose();
      service = new AutoUpdateService(mockLogger);
      expect(mockAutoUpdater.autoDownload).toBe(false);
    });

    it('does not call downloadUpdate for Linux non-AppImage (manual download only)', async () => {
      service.dispose();
      service = new AutoUpdateService(mockLogger);

      const check = service.checkForUpdates();
      mockAutoUpdater.emit('update-available', { version: '0.4.0' });
      await check;

      expect(mockAutoUpdater.downloadUpdate).not.toHaveBeenCalled();
    });
  });
});
