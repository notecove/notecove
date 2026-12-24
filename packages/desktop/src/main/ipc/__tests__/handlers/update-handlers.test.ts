/**
 * Update Handlers Tests
 *
 * Tests for auto-update IPC handlers.
 * These handlers use a standalone registration pattern with AutoUpdateService.
 */

import { EventEmitter } from 'events';

// Capture handler registrations
const handlerRegistry = new Map<string, (...args: unknown[]) => unknown>();

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      handlerRegistry.set(channel, handler);
    }),
    removeHandler: jest.fn((channel: string) => {
      handlerRegistry.delete(channel);
    }),
  },
}));

import { registerUpdateHandlers, unregisterUpdateHandlers } from '../../handlers/update-handlers';

async function invokeLocal<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  const handler = handlerRegistry.get(channel);
  if (!handler) {
    throw new Error(`Handler for "${channel}" not registered`);
  }
  return (await handler(...args)) as T;
}

describe('Update Handlers', () => {
  let mockAutoUpdateService: EventEmitter & {
    checkForUpdates: jest.Mock;
    quitAndInstall: jest.Mock;
  };
  let mockBroadcastToAll: jest.Mock;

  beforeEach(() => {
    handlerRegistry.clear();
    mockAutoUpdateService = Object.assign(new EventEmitter(), {
      checkForUpdates: jest.fn().mockResolvedValue(undefined),
      quitAndInstall: jest.fn(),
    });
    mockBroadcastToAll = jest.fn();
    registerUpdateHandlers(mockAutoUpdateService as any, mockBroadcastToAll);
  });

  afterEach(() => {
    unregisterUpdateHandlers();
    handlerRegistry.clear();
  });

  describe('update:check', () => {
    it('calls autoUpdateService.checkForUpdates with force=true', async () => {
      const mockEvent = { sender: { id: 1 } };
      await invokeLocal('update:check', mockEvent);

      expect(mockAutoUpdateService.checkForUpdates).toHaveBeenCalledWith(true);
    });
  });

  describe('update:install', () => {
    it('calls autoUpdateService.quitAndInstall', async () => {
      const mockEvent = { sender: { id: 1 } };
      await invokeLocal('update:install', mockEvent);

      expect(mockAutoUpdateService.quitAndInstall).toHaveBeenCalled();
    });
  });

  describe('event relays', () => {
    it('relays "checking" event to renderers', () => {
      mockAutoUpdateService.emit('checking');

      expect(mockBroadcastToAll).toHaveBeenCalledWith('update:checking');
    });

    it('relays "update-available" event with info', () => {
      const info = { version: '2.0.0', releaseNotes: 'New features' };
      mockAutoUpdateService.emit('update-available', info);

      expect(mockBroadcastToAll).toHaveBeenCalledWith('update:available', info);
    });

    it('relays "update-not-available" event with info', () => {
      const info = { version: '1.0.0' };
      mockAutoUpdateService.emit('update-not-available', info);

      expect(mockBroadcastToAll).toHaveBeenCalledWith('update:not-available', info);
    });

    it('relays "download-progress" event with progress', () => {
      const progress = { percent: 50, bytesPerSecond: 1024 };
      mockAutoUpdateService.emit('download-progress', progress);

      expect(mockBroadcastToAll).toHaveBeenCalledWith('update:download-progress', progress);
    });

    it('relays "update-downloaded" event with info', () => {
      const info = { version: '2.0.0' };
      mockAutoUpdateService.emit('update-downloaded', info);

      expect(mockBroadcastToAll).toHaveBeenCalledWith('update:downloaded', info);
    });

    it('relays "update-error" event with message', () => {
      mockAutoUpdateService.emit('update-error', 'Download failed');

      expect(mockBroadcastToAll).toHaveBeenCalledWith('update:error', 'Download failed');
    });
  });

  describe('unregisterUpdateHandlers', () => {
    it('removes event listeners from autoUpdateService', () => {
      expect(mockAutoUpdateService.listenerCount('checking')).toBe(1);
      expect(mockAutoUpdateService.listenerCount('update-available')).toBe(1);

      unregisterUpdateHandlers();

      expect(mockAutoUpdateService.listenerCount('checking')).toBe(0);
      expect(mockAutoUpdateService.listenerCount('update-available')).toBe(0);
      expect(mockAutoUpdateService.listenerCount('update-not-available')).toBe(0);
      expect(mockAutoUpdateService.listenerCount('download-progress')).toBe(0);
      expect(mockAutoUpdateService.listenerCount('update-downloaded')).toBe(0);
      expect(mockAutoUpdateService.listenerCount('update-error')).toBe(0);
    });

    it('does not relay events after unregister', () => {
      unregisterUpdateHandlers();

      mockAutoUpdateService.emit('checking');
      mockAutoUpdateService.emit('update-available', { version: '2.0.0' });

      expect(mockBroadcastToAll).not.toHaveBeenCalled();
    });
  });
});
