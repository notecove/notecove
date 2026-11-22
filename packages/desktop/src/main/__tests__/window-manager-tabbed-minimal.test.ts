/**
 * Tests for the `tabbed` option on minimal windows.
 *
 * Minimal windows normally get no tabbingIdentifier (they are standalone).
 * When opened as a native macOS tab (double-click with openIn = tab), they
 * must carry the shared 'notecove-main' tabbingIdentifier so addTabbedWindow
 * can group them with the sender window.
 */

const mockBrowserWindowInstance = {
  loadFile: jest.fn(),
  loadURL: jest.fn(),
  on: jest.fn(),
  once: jest.fn(),
  show: jest.fn(),
  webContents: {
    send: jest.fn(),
    on: jest.fn(),
    setWindowOpenHandler: jest.fn(),
    openDevTools: jest.fn(),
  },
  setSize: jest.fn(),
  setPosition: jest.fn(),
  setBackgroundColor: jest.fn(),
  maximize: jest.fn(),
  setFullScreen: jest.fn(),
  isDestroyed: jest.fn().mockReturnValue(false),
  setMenu: jest.fn(),
};

const mockBrowserWindowCtor = jest.fn().mockImplementation(() => mockBrowserWindowInstance);

jest.mock('electron', () => ({
  screen: {
    getAllDisplays: jest
      .fn()
      .mockReturnValue([{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }]),
    getPrimaryDisplay: jest.fn().mockReturnValue({
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    }),
  },
  app: {
    isPackaged: false,
    getPath: jest.fn(() => '/mock/path'),
    getAppPath: jest.fn(() => '/mock/app'),
  },
  BrowserWindow: mockBrowserWindowCtor,
}));

jest.mock('@electron-toolkit/utils', () => ({
  is: { dev: false, mac: true, windows: false, linux: false },
  platform: { isWindows: false, isMacOS: true, isLinux: false },
}));

jest.mock('fs/promises', () => ({
  access: jest.fn().mockResolvedValue(undefined),
}));

import { createWindow } from '../window-manager';

function makeContext() {
  return {
    isPackaged: false,
    selectedProfileName: null,
    windowStateManager: null,
    syncStatusWindow: null,
    mainWindow: null,
    allWindows: [],
    database: null,
  };
}

function lastWindowOptions(): Record<string, unknown> {
  const calls = mockBrowserWindowCtor.mock.calls;
  return calls[calls.length - 1][0] as Record<string, unknown>;
}

describe('createWindow — minimal + tabbed (macOS)', () => {
  const originalPlatform = process.platform;

  beforeAll(() => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
  });

  afterAll(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockBrowserWindowInstance.loadFile.mockResolvedValue(undefined);
    mockBrowserWindowInstance.on.mockImplementation(jest.fn());
    mockBrowserWindowInstance.once.mockImplementation(jest.fn());
    mockBrowserWindowInstance.webContents.on.mockImplementation(jest.fn());
  });

  it('gives a minimal window with tabbed:true the shared tabbingIdentifier', () => {
    createWindow({ noteId: 'n1', minimal: true, tabbed: true }, makeContext());

    expect(lastWindowOptions()['tabbingIdentifier']).toBe('notecove-main');
  });

  it('gives a plain minimal window no tabbingIdentifier', () => {
    createWindow({ noteId: 'n1', minimal: true }, makeContext());

    expect(lastWindowOptions()['tabbingIdentifier']).toBeUndefined();
  });

  it('is harmless without minimal: full windows keep the shared tabbingIdentifier', () => {
    createWindow({ noteId: 'n1', tabbed: true }, makeContext());

    expect(lastWindowOptions()['tabbingIdentifier']).toBe('notecove-main');
  });

  it('still loads the minimal layout when tabbed', () => {
    createWindow({ noteId: 'n1', minimal: true, tabbed: true }, makeContext());

    expect(mockBrowserWindowInstance.loadFile).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ hash: expect.stringContaining('minimal=true') })
    );
  });
});
