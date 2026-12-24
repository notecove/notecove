/**
 * Tests for file-size settings IPC handlers
 */

import type { HandlerContext } from '../types';

// Mock electron before importing handlers
jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

import { registerMiscHandlers, unregisterMiscHandlers } from '../misc-handlers';
import { ipcMain } from 'electron';
import { createMockConfigManager } from '../../__tests__/handlers/test-utils';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;

describe('File Size Settings IPC Handlers', () => {
  let mockContext: HandlerContext;
  let mockConfigManager: ReturnType<typeof createMockConfigManager>;

  beforeEach(() => {
    mockConfigManager = createMockConfigManager();
    mockConfigManager.getFileSizeSettings = jest.fn().mockResolvedValue({ warnMB: 50, maxMB: 500 });
    mockConfigManager.setFileSizeSettings = jest.fn().mockResolvedValue(undefined);

    mockContext = {
      configManager: mockConfigManager,
    } as unknown as HandlerContext;

    jest.clearAllMocks();
    // Re-assign after clearAllMocks
    mockConfigManager.getFileSizeSettings = jest.fn().mockResolvedValue({ warnMB: 50, maxMB: 500 });
    mockConfigManager.setFileSizeSettings = jest.fn().mockResolvedValue(undefined);
  });

  function getHandler(channel: string) {
    registerMiscHandlers(mockContext);
    const calls = (mockIpcMain.handle as jest.Mock).mock.calls as [
      string,
      (...args: unknown[]) => unknown,
    ][];
    const call = calls.find(([ch]) => ch === channel);
    if (!call) throw new Error(`Handler not registered: ${channel}`);
    return call[1];
  }

  describe('settings:getFileSizes', () => {
    it('should be registered', () => {
      registerMiscHandlers(mockContext);
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'settings:getFileSizes',
        expect.any(Function)
      );
    });

    it('should return configured file size settings', async () => {
      mockConfigManager.getFileSizeSettings = jest
        .fn()
        .mockResolvedValue({ warnMB: 75, maxMB: 300 });

      const handler = getHandler('settings:getFileSizes');
      const result = await handler(null);

      expect(result).toEqual({ warnMB: 75, maxMB: 300 });
    });

    it('should return defaults when not configured', async () => {
      mockConfigManager.getFileSizeSettings = jest
        .fn()
        .mockResolvedValue({ warnMB: 50, maxMB: 500 });

      const handler = getHandler('settings:getFileSizes');
      const result = await handler(null);

      expect(result).toEqual({ warnMB: 50, maxMB: 500 });
    });
  });

  describe('settings:setFileSizes', () => {
    it('should be registered', () => {
      registerMiscHandlers(mockContext);
      expect(mockIpcMain.handle).toHaveBeenCalledWith(
        'settings:setFileSizes',
        expect.any(Function)
      );
    });

    it('should call configManager.setFileSizeSettings with the provided values', async () => {
      const handler = getHandler('settings:setFileSizes');
      await handler(null, { warnMB: 100, maxMB: 1000 });

      expect(mockConfigManager.setFileSizeSettings).toHaveBeenCalledWith({
        warnMB: 100,
        maxMB: 1000,
      });
    });
  });

  describe('unregisterMiscHandlers', () => {
    it('should unregister settings:getFileSizes', () => {
      unregisterMiscHandlers();
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('settings:getFileSizes');
    });

    it('should unregister settings:setFileSizes', () => {
      unregisterMiscHandlers();
      expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('settings:setFileSizes');
    });
  });
});
