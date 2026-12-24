/**
 * Tests for page width (wide page mode) IPC handlers
 */

import type { HandlerContext } from '../types';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

import { registerMiscHandlers, unregisterMiscHandlers } from '../misc-handlers';
import { ipcMain } from 'electron';

const mockIpcMain = ipcMain as jest.Mocked<typeof ipcMain>;

describe('Page Width IPC Handlers', () => {
  let setState: jest.Mock;
  let broadcastToAll: jest.Mock;
  let mockContext: HandlerContext;

  beforeEach(() => {
    jest.clearAllMocks();
    setState = jest.fn().mockResolvedValue(undefined);
    broadcastToAll = jest.fn();
    mockContext = { database: { setState }, broadcastToAll } as unknown as HandlerContext;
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

  it('pageWidth:setItem persists per-item width and broadcasts', async () => {
    const handler = getHandler('pageWidth:setItem');
    await handler(null, 'note-1', 'wide');

    expect(setState).toHaveBeenCalledWith('pageWidth:note-1', 'wide');
    expect(broadcastToAll).toHaveBeenCalledWith('pageWidth:changed', {
      itemId: 'note-1',
      width: 'wide',
    });
  });

  it('pageWidth:setDefault persists the default width and broadcasts with null itemId', async () => {
    const handler = getHandler('pageWidth:setDefault');
    await handler(null, 'wide');

    expect(setState).toHaveBeenCalledWith('pageWidthDefault', 'wide');
    expect(broadcastToAll).toHaveBeenCalledWith('pageWidth:changed', {
      itemId: null,
      width: 'wide',
    });
  });

  it('rejects invalid widths without persisting', async () => {
    const handler = getHandler('pageWidth:setItem');
    await expect(handler(null, 'note-1', 'huge')).rejects.toThrow();
    expect(setState).not.toHaveBeenCalled();
    expect(broadcastToAll).not.toHaveBeenCalled();
  });

  it('unregisters the handlers', () => {
    unregisterMiscHandlers();
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('pageWidth:setItem');
    expect(mockIpcMain.removeHandler).toHaveBeenCalledWith('pageWidth:setDefault');
  });
});
