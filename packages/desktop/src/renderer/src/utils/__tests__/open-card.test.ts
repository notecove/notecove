/**
 * Tests for openNoteCard / openTaskCard — what a double-click on a note/task
 * card opens, based on platform and the `openIn` preference.
 *
 * - window (or non-mac): minimal window
 * - tab (mac default):   minimal-layout window grouped as a native tab
 */

import { AppStateKey } from '@notecove/shared';

let mockIsMac = true;
jest.mock('../platform', () => ({
  ...jest.requireActual('../platform'),
  get IS_MAC() {
    return mockIsMac;
  },
}));

import { openNoteCard, openTaskCard } from '../open-card';

const windowApi = {
  openNoteInNewWindow: jest.fn().mockResolvedValue({ success: true }),
  openTaskInNewWindow: jest.fn().mockResolvedValue({ success: true }),
  openNoteInNewTab: jest.fn().mockResolvedValue({ success: true }),
  openTaskInNewTab: jest.fn().mockResolvedValue({ success: true }),
};
const appStateGet = jest.fn();

describe('open-card', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsMac = true;
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      window: windowApi,
      appState: { get: appStateGet },
    };
  });

  describe.each([
    ['note', openNoteCard, 'openNoteInNewWindow', 'openNoteInNewTab'],
    ['task', openTaskCard, 'openTaskInNewWindow', 'openTaskInNewTab'],
  ] as const)('%s', (_kind, open, windowFn, tabFn) => {
    it('opens a minimal tab on macOS when openIn is "tab"', async () => {
      appStateGet.mockResolvedValue('tab');
      await open('id-1');
      expect(appStateGet).toHaveBeenCalledWith(AppStateKey.OpenIn);
      expect(windowApi[tabFn]).toHaveBeenCalledWith('id-1', true);
      expect(windowApi[windowFn]).not.toHaveBeenCalled();
    });

    it('opens a minimal tab on macOS when openIn is unset (default)', async () => {
      appStateGet.mockResolvedValue(null);
      await open('id-1');
      expect(windowApi[tabFn]).toHaveBeenCalledWith('id-1', true);
    });

    it('opens a minimal window on macOS when openIn is "window"', async () => {
      appStateGet.mockResolvedValue('window');
      await open('id-1');
      expect(windowApi[windowFn]).toHaveBeenCalledWith('id-1');
      expect(windowApi[tabFn]).not.toHaveBeenCalled();
    });

    it('opens a minimal window on non-mac without reading the preference', async () => {
      mockIsMac = false;
      await open('id-1');
      expect(appStateGet).not.toHaveBeenCalled();
      expect(windowApi[windowFn]).toHaveBeenCalledWith('id-1');
      expect(windowApi[tabFn]).not.toHaveBeenCalled();
    });

    it('logs and does not throw when the main process reports failure', async () => {
      appStateGet.mockResolvedValue('window');
      windowApi[windowFn].mockResolvedValueOnce({ success: false, error: 'not found' });
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      await expect(open('id-1')).resolves.toBeUndefined();
      expect(errSpy).toHaveBeenCalled();
      errSpy.mockRestore();
    });

    it('logs and does not throw when an IPC call rejects', async () => {
      appStateGet.mockRejectedValueOnce(new Error('ipc down'));
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      await expect(open('id-1')).resolves.toBeUndefined();
      expect(errSpy).toHaveBeenCalled();
      errSpy.mockRestore();
    });

    it('does nothing outside Electron', async () => {
      delete (window as unknown as { electronAPI?: unknown }).electronAPI;
      await open('id-1');
      expect(windowApi[windowFn]).not.toHaveBeenCalled();
      expect(windowApi[tabFn]).not.toHaveBeenCalled();
    });
  });
});
