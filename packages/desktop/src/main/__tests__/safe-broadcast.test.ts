/**
 * @jest-environment node
 */
const mockGetAllWindows = jest.fn();

jest.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: mockGetAllWindows,
  },
}));

import { safeBroadcast } from '../safe-broadcast';

describe('safeBroadcast', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    mockGetAllWindows.mockReset();
  });

  const win = (destroyed = false) => ({
    isDestroyed: () => destroyed,
    webContents: { send: jest.fn() },
  });

  it('sends to every live window and skips destroyed ones in a normal run', () => {
    delete process.env['ELECTRON_RUN_AS_NODE'];
    const live = win();
    const dead = win(true);
    mockGetAllWindows.mockReturnValue([live, dead]);

    safeBroadcast('channel', 'payload');

    expect(live.webContents.send).toHaveBeenCalledWith('channel', 'payload');
    expect(dead.webContents.send).not.toHaveBeenCalled();
  });

  it('no-ops under the headless daemon instead of touching BrowserWindow', () => {
    process.env['ELECTRON_RUN_AS_NODE'] = '1';
    mockGetAllWindows.mockImplementation(() => {
      throw new Error('BrowserWindow is unavailable under the headless daemon');
    });

    expect(() => safeBroadcast('channel', 'payload')).not.toThrow();
    expect(mockGetAllWindows).not.toHaveBeenCalled();
  });
});
