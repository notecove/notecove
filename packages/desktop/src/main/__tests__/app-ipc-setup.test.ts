import path from 'path';
import { ipcMain, shell } from 'electron';
import { registerBasicIPCHandlers } from '../app-ipc-setup';

// Mock electron modules
jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
  },
  shell: {
    openExternal: jest.fn(),
    openPath: jest.fn(),
  },
  clipboard: {
    writeText: jest.fn(),
    readText: jest.fn(),
    write: jest.fn(),
  },
  ClipboardItem: class MockClipboardItem {
    items: Record<string, unknown>;
    constructor(items: Record<string, unknown>) {
      this.items = items;
    }
  },
}));

jest.mock('../profile-picker', () => ({
  getProfileStorage: jest.fn().mockReturnValue({
    loadProfiles: jest.fn().mockResolvedValue({ profiles: [] }),
  }),
}));

describe('registerBasicIPCHandlers', () => {
  const mockDeps = {
    selectedProfileId: 'test-profile',
    instanceId: 'test-instance',
    isPackaged: false,
    appVersion: '1.0.0',
    appDataDir: '/tmp/test',
    createMenu: jest.fn(),
    buildInfo: { isNightly: false as const },
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('shell:openExternal', () => {
    it('should allow http:// URLs', async () => {
      registerBasicIPCHandlers(mockDeps);

      const handlers = (ipcMain.handle as jest.Mock).mock.calls;
      const openExternalHandler = handlers.find(
        (call: unknown[]) => call[0] === 'shell:openExternal'
      );
      expect(openExternalHandler).toBeDefined();

      const handler = openExternalHandler![1] as (event: unknown, url: string) => Promise<void>;
      await handler({}, 'http://example.com');
      expect(shell.openExternal).toHaveBeenCalledWith('http://example.com');
    });

    it('should allow https:// URLs', async () => {
      registerBasicIPCHandlers(mockDeps);

      const handlers = (ipcMain.handle as jest.Mock).mock.calls;
      const openExternalHandler = handlers.find(
        (call: unknown[]) => call[0] === 'shell:openExternal'
      );
      const handler = openExternalHandler![1] as (event: unknown, url: string) => Promise<void>;
      await handler({}, 'https://example.com');
      expect(shell.openExternal).toHaveBeenCalledWith('https://example.com');
    });

    it('should reject file:// URLs', async () => {
      registerBasicIPCHandlers(mockDeps);

      const handlers = (ipcMain.handle as jest.Mock).mock.calls;
      const openExternalHandler = handlers.find(
        (call: unknown[]) => call[0] === 'shell:openExternal'
      );
      const handler = openExternalHandler![1] as (event: unknown, url: string) => Promise<void>;
      await expect(handler({}, 'file:///etc/passwd')).rejects.toThrow();
      expect(shell.openExternal).not.toHaveBeenCalled();
    });

    it('should allow shortcuts:// URLs', async () => {
      registerBasicIPCHandlers(mockDeps);

      const handlers = (ipcMain.handle as jest.Mock).mock.calls;
      const openExternalHandler = handlers.find(
        (call: unknown[]) => call[0] === 'shell:openExternal'
      );
      const handler = openExternalHandler![1] as (event: unknown, url: string) => Promise<void>;
      const shortcutsUrl = 'shortcuts://run?name=MyShortcut';
      await handler({}, shortcutsUrl);
      expect(shell.openExternal).toHaveBeenCalledWith(shortcutsUrl);
    });

    it('should reject javascript: URLs', async () => {
      registerBasicIPCHandlers(mockDeps);

      const handlers = (ipcMain.handle as jest.Mock).mock.calls;
      const openExternalHandler = handlers.find(
        (call: unknown[]) => call[0] === 'shell:openExternal'
      );
      const handler = openExternalHandler![1] as (event: unknown, url: string) => Promise<void>;
      await expect(handler({}, 'javascript:alert(1)')).rejects.toThrow();
      expect(shell.openExternal).not.toHaveBeenCalled();
    });

    it('should reject URLs with no scheme', async () => {
      registerBasicIPCHandlers(mockDeps);

      const handlers = (ipcMain.handle as jest.Mock).mock.calls;
      const openExternalHandler = handlers.find(
        (call: unknown[]) => call[0] === 'shell:openExternal'
      );
      const handler = openExternalHandler![1] as (event: unknown, url: string) => Promise<void>;
      await expect(handler({}, 'not-a-url')).rejects.toThrow();
      expect(shell.openExternal).not.toHaveBeenCalled();
    });
  });

  describe('app:getInfo', () => {
    function getAppInfoHandler() {
      const handlers = (ipcMain.handle as jest.Mock).mock.calls;
      const entry = handlers.find((call: unknown[]) => call[0] === 'app:getInfo');
      return entry![1] as (event: unknown) => Promise<Record<string, unknown>>;
    }

    it('should not include commit or buildDate when buildInfo.isNightly is false', async () => {
      registerBasicIPCHandlers({ ...mockDeps, buildInfo: { isNightly: false } });
      const handler = getAppInfoHandler();
      const result = await handler({});
      expect(result).not.toHaveProperty('commit');
      expect(result).not.toHaveProperty('buildDate');
    });

    it('should include commit and buildDate when buildInfo.isNightly is true', async () => {
      registerBasicIPCHandlers({
        ...mockDeps,
        buildInfo: { isNightly: true, commit: 'abc1234', date: '2026-03-23' },
      });
      const handler = getAppInfoHandler();
      const result = await handler({});
      expect(result['commit']).toBe('abc1234');
      expect(result['buildDate']).toBe('2026-03-23');
    });
  });

  describe('shell:openPath', () => {
    const SD_DIR = path.resolve('/Users/test/Documents/NoteCove');
    const NOTE_PATH = path.join(SD_DIR, 'notes', 'note1.md');
    const depsWithSdPaths = {
      ...mockDeps,
      getAllStorageDirPaths: jest.fn().mockReturnValue([SD_DIR]),
    };

    function getHandler(channel: string) {
      const handlers = (ipcMain.handle as jest.Mock).mock.calls;
      const entry = handlers.find((call: unknown[]) => call[0] === channel);
      return entry![1] as (event: unknown, path: string) => Promise<string>;
    }

    it('should allow paths within a registered SD directory', async () => {
      registerBasicIPCHandlers(depsWithSdPaths);
      const handler = getHandler('shell:openPath');
      await handler({}, NOTE_PATH);
      expect(shell.openPath).toHaveBeenCalledWith(NOTE_PATH);
    });

    it('should reject paths outside SD directories', async () => {
      registerBasicIPCHandlers(depsWithSdPaths);
      const handler = getHandler('shell:openPath');
      await expect(handler({}, path.resolve('/etc/passwd'))).rejects.toThrow();
      expect(shell.openPath).not.toHaveBeenCalled();
    });

    it('should reject path traversal attempts', async () => {
      registerBasicIPCHandlers(depsWithSdPaths);
      const handler = getHandler('shell:openPath');
      await expect(
        handler({}, path.join(SD_DIR, '..', '..', '..', 'etc', 'passwd'))
      ).rejects.toThrow();
      expect(shell.openPath).not.toHaveBeenCalled();
    });
  });

  describe('app:claimStartupWhatsNew', () => {
    function getClaimHandler() {
      const handlers = (ipcMain.handle as jest.Mock).mock.calls;
      const entry = handlers.find((call: unknown[]) => call[0] === 'app:claimStartupWhatsNew');
      return entry![1] as (event: { sender: { id: number } }) => boolean;
    }

    it('grants the claim to the first window, lets it re-claim, and denies other windows', () => {
      registerBasicIPCHandlers(mockDeps);
      const handler = getClaimHandler();

      // First window to claim the session slot wins.
      expect(handler({ sender: { id: 1 } })).toBe(true);
      // The same window re-claiming (e.g. React StrictMode double-invoke or
      // a window reload that preserves the webContents id) still gets true.
      expect(handler({ sender: { id: 1 } })).toBe(true);
      // Any other window (a new tab) is denied — it must not show the changelog.
      expect(handler({ sender: { id: 2 } })).toBe(false);
    });
  });

  describe('app:claimStartupRemoteInstallNag', () => {
    function getClaimHandler() {
      const handlers = (ipcMain.handle as jest.Mock).mock.calls;
      const entry = handlers.find(
        (call: unknown[]) => call[0] === 'app:claimStartupRemoteInstallNag'
      );
      return entry![1] as (event: { sender: { id: number } }) => boolean;
    }

    it('grants the claim to the first window, lets it re-claim, and denies other windows', () => {
      registerBasicIPCHandlers(mockDeps);
      const handler = getClaimHandler();

      expect(handler({ sender: { id: 11 } })).toBe(true);
      expect(handler({ sender: { id: 11 } })).toBe(true);
      expect(handler({ sender: { id: 12 } })).toBe(false);
    });
  });
});
