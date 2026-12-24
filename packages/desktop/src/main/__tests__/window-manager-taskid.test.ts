/**
 * Tests for createWindow with taskId option.
 *
 * Verifies that taskId is propagated to the window URL params so the renderer
 * can pick it up and open the task detail view.
 */

// Must mock electron before importing window-manager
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
  BrowserWindow: jest.fn().mockImplementation(() => mockBrowserWindowInstance),
}));

jest.mock('@electron-toolkit/utils', () => ({
  is: { dev: false, mac: false, windows: false, linux: false },
  platform: { isWindows: false, isMacOS: true, isLinux: false },
}));

jest.mock('fs/promises', () => ({
  access: jest.fn().mockResolvedValue(undefined),
}));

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

describe('createWindow — taskId URL param', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBrowserWindowInstance.loadFile.mockResolvedValue(undefined);
    mockBrowserWindowInstance.on.mockImplementation(jest.fn());
    mockBrowserWindowInstance.once.mockImplementation(jest.fn());
    mockBrowserWindowInstance.webContents.on.mockImplementation(jest.fn());
  });

  it('includes taskId in URL hash when taskId option is provided', () => {
    createWindow({ taskId: 'task-abc123' }, makeContext());

    expect(mockBrowserWindowInstance.loadFile).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        hash: expect.stringContaining('taskId=task-abc123'),
      })
    );
  });

  it('does not include taskId in URL when not provided', () => {
    createWindow({ noteId: 'note-xyz' }, makeContext());

    expect(mockBrowserWindowInstance.loadFile).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        hash: expect.not.stringContaining('taskId'),
      })
    );
  });

  it('does not include noteId when only taskId is provided', () => {
    createWindow({ taskId: 'task-abc123' }, makeContext());

    const call = mockBrowserWindowInstance.loadFile.mock.calls[0] as [string, { hash: string }];
    const params = new URLSearchParams(call[1].hash);
    expect(params.get('taskId')).toBe('task-abc123');
    expect(params.get('noteId')).toBeNull();
  });
});

describe('createWindow — attachments browser title', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBrowserWindowInstance.loadFile.mockResolvedValue(undefined);
  });

  it('includes the profile name in the title', () => {
    createWindow(
      { attachmentsBrowser: true },
      { ...makeContext(), isPackaged: true, selectedProfileName: 'devprod' }
    );
    const { BrowserWindow } = jest.requireMock('electron') as { BrowserWindow: jest.Mock };
    const opts = BrowserWindow.mock.calls[0][0] as { title: string };
    expect(opts.title).toBe('Attachments Browser - devprod');
  });

  it('has no profile suffix when there is no profile', () => {
    createWindow({ attachmentsBrowser: true }, { ...makeContext(), isPackaged: true });
    const { BrowserWindow } = jest.requireMock('electron') as { BrowserWindow: jest.Mock };
    const opts = BrowserWindow.mock.calls[0][0] as { title: string };
    expect(opts.title).toBe('Attachments Browser');
  });
});
