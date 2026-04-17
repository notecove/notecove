/**
 * Feature Flag Handlers Tests
 *
 * Tests for feature flag IPC handlers.
 */

// Mock electron
jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
  },
  app: {
    getPath: jest.fn((name: string) => {
      if (name === 'userData') {
        return '/mock/user/data';
      }
      return `/mock/${name}`;
    }),
  },
}));

import { ipcMain } from 'electron';
import {
  registerFeatureFlagHandlers,
  unregisterFeatureFlagHandlers,
} from '../../handlers/feature-flag-handlers';
import { createMockConfigManager, createMockEvent, type MockConfigManager } from './test-utils';
import type { HandlerContext } from '../../handlers/types';

describe('Feature Flag Handlers', () => {
  let mockConfigManager: MockConfigManager;
  let mockBroadcastToAll: jest.Mock;
  let ctx: HandlerContext;
  let registeredHandlers: Map<string, (...args: unknown[]) => Promise<unknown>>;

  beforeEach(() => {
    // Reset mocks
    jest.clearAllMocks();

    // Create mocks
    mockConfigManager = createMockConfigManager();
    mockBroadcastToAll = jest.fn();

    // Create minimal context for feature flag handlers
    ctx = {
      configManager: mockConfigManager as any,
      broadcastToAll: mockBroadcastToAll,
      createWindow: jest.fn() as any,
      // Other required fields (not used by feature flag handlers)
      crdtManager: {} as any,
      database: {} as any,
      storageManager: {} as any,
      diagnosticsManager: {} as any,
      logger: {
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
        setLevel: jest.fn(),
        getLevel: jest.fn(),
      } as any,
      profileId: 'test-profile',
      discoverImageAcrossSDs: jest.fn() as any,
      eventBus: { on: jest.fn(), emit: jest.fn() } as any,
      bibTeXWatcher: {
        updateWatcher: jest.fn(),
        triggerExport: jest.fn(),
        startAll: jest.fn().mockResolvedValue(undefined),
        stopAll: jest.fn().mockReturnValue(undefined),
      } as any,
      openedEventDebouncer: {
        shouldEmit: jest.fn().mockReturnValue(true),
        clear: jest.fn(),
      } as any,
    };

    // Capture registered handlers
    registeredHandlers = new Map();
    (ipcMain.handle as jest.Mock).mockImplementation((channel: string, handler: unknown) => {
      registeredHandlers.set(channel, handler as (...args: unknown[]) => Promise<unknown>);
    });

    // Register handlers
    registerFeatureFlagHandlers(ctx);
  });

  afterEach(() => {
    unregisterFeatureFlagHandlers();
  });

  describe('featureFlags:getAll', () => {
    it('should return empty array when no flags configured', async () => {
      mockConfigManager.getFeatureFlags.mockResolvedValue({});

      const handler = registeredHandlers.get('featureFlags:getAll');
      expect(handler).toBeDefined();

      const mockEvent = createMockEvent();
      const result = await handler!(mockEvent);

      expect(result).toEqual([]);
    });
  });

  describe('featureFlags:get', () => {
    it('should throw for invalid feature flag', async () => {
      const handler = registeredHandlers.get('featureFlags:get');
      const mockEvent = createMockEvent();

      await expect(handler!(mockEvent, 'invalidFlag')).rejects.toThrow(
        'Invalid feature flag: invalidFlag'
      );
    });
  });

  describe('featureFlags:set', () => {
    it('should throw for invalid feature flag', async () => {
      const handler = registeredHandlers.get('featureFlags:set');
      const mockEvent = createMockEvent();

      await expect(handler!(mockEvent, 'invalidFlag', true)).rejects.toThrow(
        'Invalid feature flag: invalidFlag'
      );
    });
  });

  describe('handler registration', () => {
    it('should register all handlers', () => {
      expect(ipcMain.handle).toHaveBeenCalledWith('featureFlags:getAll', expect.any(Function));
      expect(ipcMain.handle).toHaveBeenCalledWith('featureFlags:get', expect.any(Function));
      expect(ipcMain.handle).toHaveBeenCalledWith('featureFlags:set', expect.any(Function));
    });

    it('should unregister all handlers', () => {
      unregisterFeatureFlagHandlers();

      expect(ipcMain.removeHandler).toHaveBeenCalledWith('featureFlags:getAll');
      expect(ipcMain.removeHandler).toHaveBeenCalledWith('featureFlags:get');
      expect(ipcMain.removeHandler).toHaveBeenCalledWith('featureFlags:set');
    });
  });
});
