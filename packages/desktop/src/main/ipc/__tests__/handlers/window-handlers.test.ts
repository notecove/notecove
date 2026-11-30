/**
 * Window Handlers Tests
 *
 * Tests for window management IPC handlers.
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  invokeHandler,
  type AllMocks,
} from './test-utils';

// Track BrowserWindow instances for assertions
let mockWindowInstances: any[] = [];
let windowIdCounter = 100;

/* eslint-disable @typescript-eslint/no-require-imports */
// NODE_ENV=test (set by Jest) is itself a headless signal, so drive the decision explicitly.
// The helper's own env logic is covered in headless.test.ts.
let mockHeadless = false;
jest.mock('../../../headless', () => ({
  isHeadlessTestRun: () => mockHeadless,
  isHeadlessDaemon: () => false,
}));

jest.mock('../../../window-show-tracking', () => ({
  trackShow: jest.fn(),
  whenShown: jest.fn(),
}));

jest.mock('electron', () => {
  const mockBrowserWindow = jest.fn().mockImplementation((opts: any) => {
    const id = ++windowIdCounter;
    const closedListeners: (() => void)[] = [];
    const instance = {
      id,
      opts,
      loadURL: jest.fn().mockResolvedValue(undefined),
      show: jest.fn(),
      on: jest.fn((event: string, listener: () => void) => {
        if (event === 'closed') closedListeners.push(listener);
      }),
      _emitClosed: () => closedListeners.forEach((l) => l()),
    };
    mockWindowInstances.push(instance);
    return instance;
  });
  (mockBrowserWindow as any).getAllWindows = jest.fn(() => []);
  (mockBrowserWindow as any).fromWebContents = jest.fn();

  return {
    ipcMain: require('./test-utils').createMockIpcMain(),
    BrowserWindow: mockBrowserWindow,
    app: {
      getPath: jest.fn((name: string) => `/mock/${name}`),
    },
  };
});

jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn(() => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));

jest.mock('uuid', () => ({
  v4: jest.fn(() => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));
/* eslint-enable @typescript-eslint/no-require-imports */

jest.mock('fs/promises', () => ({
  readdir: jest.fn().mockResolvedValue([]),
  readFile: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  writeFile: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
  mkdir: jest.fn().mockResolvedValue(undefined),
  access: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
}));

jest.mock('../../../storage/node-fs-adapter', () => ({
  NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({
    exists: jest.fn().mockResolvedValue(false),
    mkdir: jest.fn().mockResolvedValue(undefined),
    readFile: jest.fn().mockRejectedValue(new Error('ENOENT')),
    writeFile: jest.fn().mockResolvedValue(undefined),
    deleteFile: jest.fn().mockResolvedValue(undefined),
    listFiles: jest.fn().mockResolvedValue([]),
    listDirectories: jest.fn().mockResolvedValue([]),
  })),
}));

import { IPCHandlers } from '../../handlers';
import { BrowserWindow } from 'electron';
import { whenShown } from '../../../window-show-tracking';

const mockWhenShown = whenShown as jest.Mock;

describe('Window Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  let mockCreateWindowFn: jest.Mock;
  let mockParentWindow: any;

  beforeEach(async () => {
    mockHeadless = false;
    resetUuidCounter();
    mockWindowInstances = [];
    windowIdCounter = 100;

    mocks = createAllMocks();
    mockCreateWindowFn = jest.fn().mockReturnValue({
      id: 999,
      on: jest.fn(),
      show: jest.fn(),
      isDestroyed: jest.fn().mockReturnValue(false),
    });
    mockWhenShown.mockReset().mockResolvedValue(undefined);

    mockParentWindow = {
      id: 1,
      getBounds: jest.fn().mockReturnValue({ x: 100, y: 200, width: 800, height: 600 }),
    };
    (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(mockParentWindow);

    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks, { createWindowFn: mockCreateWindowFn }));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  function createMockEvent(windowId = 1): any {
    return {
      sender: {
        id: windowId,
        send: jest.fn(),
        isDestroyed: jest.fn().mockReturnValue(false),
      },
      frameId: 1,
      processId: 1,
    };
  }

  describe('testing:createWindow', () => {
    it('calls createWindowFn with options', async () => {
      const mockEvent = createMockEvent();
      const options = { noteId: 'note-1', minimal: true };

      await invokeHandler('testing:createWindow', mockEvent, options);

      expect(mockCreateWindowFn).toHaveBeenCalledWith(options);
    });

    it('is not registered when createWindowFn is not provided', async () => {
      handlers.destroy();
      clearHandlerRegistry();

      const realMocks = castMocksToReal(mocks);
      // Don't provide createWindowFn
      handlers = new IPCHandlers(buildHandlerDeps(realMocks));

      // The handler should not be registered
      const { hasHandler } = require('./test-utils'); // eslint-disable-line @typescript-eslint/no-require-imports
      expect(hasHandler('testing:createWindow')).toBe(false);
      // But JSON viewer should still be registered
      expect(hasHandler('window:openJSONViewer')).toBe(true);
    });
  });

  describe('window:openNoteInfo', () => {
    it('creates note info window when note exists', async () => {
      mocks.database.getNote.mockResolvedValue({
        id: 'note-1',
        title: 'Test Note',
        sdId: 'sd-1',
      });

      const result = await invokeHandler<any>('window:openNoteInfo', createMockEvent(), 'note-1');

      expect(result).toEqual({ success: true });
      expect(mockCreateWindowFn).toHaveBeenCalledWith(
        expect.objectContaining({
          noteInfo: true,
          targetNoteId: 'note-1',
          noteTitle: 'Test Note',
          parentWindow: mockParentWindow,
        })
      );
    });

    it('returns error when note does not exist', async () => {
      mocks.database.getNote.mockResolvedValue(null);

      const result = await invokeHandler<any>(
        'window:openNoteInfo',
        createMockEvent(),
        'nonexistent'
      );

      expect(result).toEqual({ success: false, error: 'Note not found' });
      expect(mockCreateWindowFn).not.toHaveBeenCalled();
    });

    it('returns error when parent window cannot be determined', async () => {
      mocks.database.getNote.mockResolvedValue({ id: 'note-1', title: 'Test' });
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(null);

      const result = await invokeHandler<any>('window:openNoteInfo', createMockEvent(), 'note-1');

      expect(result).toEqual({ success: false, error: 'Could not determine parent window' });
    });
  });

  describe('window:openStorageInspector', () => {
    it('creates storage inspector window', async () => {
      const result = await invokeHandler<any>(
        'window:openStorageInspector',
        createMockEvent(),
        'sd-1',
        '/path/to/sd',
        'My Storage'
      );

      expect(result).toEqual({ success: true });
      expect(mockCreateWindowFn).toHaveBeenCalledWith(
        expect.objectContaining({
          storageInspector: true,
          sdId: 'sd-1',
          sdPath: '/path/to/sd',
          sdName: 'My Storage',
        })
      );
    });

    it('returns error when parent window cannot be determined', async () => {
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(null);

      const result = await invokeHandler<any>(
        'window:openStorageInspector',
        createMockEvent(),
        'sd-1',
        '/path',
        'Name'
      );

      expect(result).toEqual({ success: false, error: 'Could not determine parent window' });
    });
  });

  describe('window:openPrintPreview', () => {
    it('creates print preview window when note exists', async () => {
      mocks.database.getNote.mockResolvedValue({ id: 'note-1', title: 'Test Note' });

      const result = await invokeHandler<any>(
        'window:openPrintPreview',
        createMockEvent(),
        'note-1'
      );

      expect(result).toEqual({ success: true });
      expect(mockCreateWindowFn).toHaveBeenCalledWith(
        expect.objectContaining({
          printPreview: true,
          noteId: 'note-1',
          parentWindow: mockParentWindow,
        })
      );
    });

    it('returns error when note does not exist', async () => {
      mocks.database.getNote.mockResolvedValue(null);

      const result = await invokeHandler<any>(
        'window:openPrintPreview',
        createMockEvent(),
        'nonexistent'
      );

      expect(result).toEqual({ success: false, error: 'Note not found' });
    });

    it('returns a typed failure instead of rejecting when the existence check throws', async () => {
      mocks.database.getNote.mockRejectedValue(new Error('db unavailable'));

      const result = await invokeHandler<any>('window:openPrintPreview', createMockEvent(), 'n1');

      expect(result).toEqual({ success: false, error: 'db unavailable' });
    });

    // "Lying success" bug: createWindowFn's return value was previously ignored entirely —
    // the handler claimed success even if window creation itself failed.
    it('returns a failure if createWindowFn does not actually create a window', async () => {
      mocks.database.getNote.mockResolvedValue({ id: 'note-1', title: 'Test Note' });
      mockCreateWindowFn.mockReturnValue(undefined);

      const result = await invokeHandler<any>(
        'window:openPrintPreview',
        createMockEvent(),
        'note-1'
      );

      expect(result).toEqual({ success: false, error: 'Failed to create print preview window' });
    });
  });

  describe('window:openPrintPreviewForTask', () => {
    it('creates print preview window when task exists', async () => {
      const taskRepo = mocks.database.getTaskRepository();
      (taskRepo.getTask as jest.Mock).mockResolvedValue({ id: 'task-1', title: 'Test Task' });

      const result = await invokeHandler<any>(
        'window:openPrintPreviewForTask',
        createMockEvent(),
        'task-1'
      );

      expect(result).toEqual({ success: true });
      expect(mockCreateWindowFn).toHaveBeenCalledWith(
        expect.objectContaining({
          printPreview: true,
          taskId: 'task-1',
          parentWindow: mockParentWindow,
        })
      );
    });

    it('returns error when task does not exist', async () => {
      const taskRepo = mocks.database.getTaskRepository();
      (taskRepo.getTask as jest.Mock).mockResolvedValue(null);

      const result = await invokeHandler<any>(
        'window:openPrintPreviewForTask',
        createMockEvent(),
        'nonexistent'
      );

      expect(result).toEqual({ success: false, error: 'Task not found' });
      expect(mockCreateWindowFn).not.toHaveBeenCalled();
    });

    it('returns error when parent window cannot be determined', async () => {
      const taskRepo = mocks.database.getTaskRepository();
      (taskRepo.getTask as jest.Mock).mockResolvedValue({ id: 'task-1', title: 'Test Task' });
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(null);

      const result = await invokeHandler<any>(
        'window:openPrintPreviewForTask',
        createMockEvent(),
        'task-1'
      );

      expect(result).toEqual({ success: false, error: 'Could not determine parent window' });
    });

    it('returns a typed failure instead of rejecting when the existence check throws', async () => {
      const taskRepo = mocks.database.getTaskRepository();
      (taskRepo.getTask as jest.Mock).mockRejectedValue(new Error('db unavailable'));

      const result = await invokeHandler<any>(
        'window:openPrintPreviewForTask',
        createMockEvent(),
        't1'
      );

      expect(result).toEqual({ success: false, error: 'db unavailable' });
    });

    // "Lying success" bug: createWindowFn's return value was previously ignored entirely —
    // the handler claimed success even if window creation itself failed.
    it('returns a failure if createWindowFn does not actually create a window', async () => {
      const taskRepo = mocks.database.getTaskRepository();
      (taskRepo.getTask as jest.Mock).mockResolvedValue({ id: 'task-1', title: 'Test Task' });
      mockCreateWindowFn.mockReturnValue(undefined);

      const result = await invokeHandler<any>(
        'window:openPrintPreviewForTask',
        createMockEvent(),
        'task-1'
      );

      expect(result).toEqual({ success: false, error: 'Failed to create print preview window' });
    });
  });

  describe('window:openJSONViewer', () => {
    it('creates a BrowserWindow with JSON content', async () => {
      const json = { key: 'value', nested: { a: 1 } };

      const result = await invokeHandler<any>(
        'window:openJSONViewer',
        createMockEvent(),
        json,
        'My Note'
      );

      expect(result).toEqual({ success: true });
      expect(mockWindowInstances).toHaveLength(1);
      const win = mockWindowInstances[0];
      expect(win.opts.title).toBe('Note JSON - My Note');
      expect(win.opts.width).toBe(800);
      expect(win.opts.height).toBe(600);
      expect(win.loadURL).toHaveBeenCalled();
      expect(win.show).toHaveBeenCalled();
    });

    it('creates the window hidden in a headless test run', async () => {
      mockHeadless = true;
      await invokeHandler('window:openJSONViewer', createMockEvent(), { a: 1 }, 'My Note');

      const win = mockWindowInstances[0];
      expect(win.opts.show).toBe(false);
      expect(win.show).not.toHaveBeenCalled();
    });

    it('positions window offset from parent', async () => {
      await invokeHandler('window:openJSONViewer', createMockEvent(), {}, 'Test');

      const win = mockWindowInstances[0];
      expect(win.opts.x).toBe(150); // 100 + 50
      expect(win.opts.y).toBe(250); // 200 + 50
    });

    it('cleans up data when window is closed', async () => {
      await invokeHandler('window:openJSONViewer', createMockEvent(), { data: 'test' }, 'Test');

      const win = mockWindowInstances[0];

      // Mock fromWebContents to return the window for the getJSONViewerData call
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue({ id: win.id });
      const dataResult2 = await invokeHandler<any>('window:getJSONViewerData', {
        sender: { id: win.id },
        frameId: 1,
        processId: 1,
      });
      expect(dataResult2).toEqual({ json: { data: 'test' }, noteTitle: 'Test' });

      // Simulate window close
      win._emitClosed();

      // Data should be cleaned up
      const afterClose = await invokeHandler<any>('window:getJSONViewerData', {
        sender: { id: win.id },
        frameId: 1,
        processId: 1,
      });
      expect(afterClose).toBeNull();
    });
  });

  describe('window:openNoteInNewWindow', () => {
    it('creates minimal window with noteId when note exists', async () => {
      mocks.database.getNote.mockResolvedValue({ id: 'note-1', title: 'Test Note' });

      const result = await invokeHandler<any>(
        'window:openNoteInNewWindow',
        createMockEvent(),
        'note-1'
      );

      expect(result).toEqual({ success: true });
      expect(mockCreateWindowFn).toHaveBeenCalledWith(
        expect.objectContaining({
          minimal: true,
          noteId: 'note-1',
        })
      );
    });

    it('returns error when note does not exist', async () => {
      mocks.database.getNote.mockResolvedValue(null);

      const result = await invokeHandler<any>(
        'window:openNoteInNewWindow',
        createMockEvent(),
        'nonexistent'
      );

      expect(result).toEqual({ success: false, error: 'Note not found' });
      expect(mockCreateWindowFn).not.toHaveBeenCalled();
    });
  });

  describe('window:openTaskInNewWindow', () => {
    it('creates minimal window with taskId when task exists', async () => {
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue({ id: 'task-1', title: 'Test Task' }),
      });

      const result = await invokeHandler<any>(
        'window:openTaskInNewWindow',
        createMockEvent(),
        'task-1'
      );

      expect(result).toEqual({ success: true });
      expect(mockCreateWindowFn).toHaveBeenCalledWith(
        expect.objectContaining({
          minimal: true,
          taskId: 'task-1',
        })
      );
    });

    it('returns error when task does not exist', async () => {
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      });

      const result = await invokeHandler<any>(
        'window:openTaskInNewWindow',
        createMockEvent(),
        'nonexistent'
      );

      expect(result).toEqual({ success: false, error: 'Task not found' });
      expect(mockCreateWindowFn).not.toHaveBeenCalled();
    });
  });

  describe('window:openNoteInNewTab / window:openTaskInNewTab', () => {
    const originalPlatform = process.platform;
    let sender: { id: number; isDestroyed: jest.Mock; addTabbedWindow: jest.Mock };
    let newWindow: object;

    beforeEach(() => {
      Object.defineProperty(process, 'platform', { value: 'darwin' });
      sender = { id: 1, isDestroyed: jest.fn().mockReturnValue(false), addTabbedWindow: jest.fn() };
      newWindow = { id: 2, isDestroyed: jest.fn().mockReturnValue(false) };
      mockCreateWindowFn.mockReturnValue(newWindow);
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(sender);
      mocks.database.getNote.mockResolvedValue({ id: 'note-1', title: 'Test Note' });
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue({ id: 'task-1', title: 'Test Task' }),
      });
    });

    afterEach(() => {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    });

    it('openNoteInNewTab defaults to a full window grouped as a tab', async () => {
      const result = await invokeHandler<any>(
        'window:openNoteInNewTab',
        createMockEvent(),
        'note-1'
      );

      expect(result).toEqual({ success: true });
      expect(mockCreateWindowFn).toHaveBeenCalledWith({ noteId: 'note-1' });
      expect(sender.addTabbedWindow).toHaveBeenCalledWith(newWindow);
    });

    it('openNoteInNewTab with minimal=true creates a minimal tabbed window', async () => {
      const result = await invokeHandler<any>(
        'window:openNoteInNewTab',
        createMockEvent(),
        'note-1',
        true
      );

      expect(result).toEqual({ success: true });
      expect(mockCreateWindowFn).toHaveBeenCalledWith({
        noteId: 'note-1',
        minimal: true,
        tabbed: true,
      });
      expect(sender.addTabbedWindow).toHaveBeenCalledWith(newWindow);
    });

    it('openNoteInNewTab returns error when note does not exist', async () => {
      mocks.database.getNote.mockResolvedValue(null);

      const result = await invokeHandler<any>(
        'window:openNoteInNewTab',
        createMockEvent(),
        'nope',
        true
      );

      expect(result).toEqual({ success: false, error: 'Note not found' });
      expect(mockCreateWindowFn).not.toHaveBeenCalled();
    });

    it('openTaskInNewTab defaults to a full window grouped as a tab', async () => {
      const result = await invokeHandler<any>(
        'window:openTaskInNewTab',
        createMockEvent(),
        'task-1'
      );

      expect(result).toEqual({ success: true });
      expect(mockCreateWindowFn).toHaveBeenCalledWith({ taskId: 'task-1' });
      expect(sender.addTabbedWindow).toHaveBeenCalledWith(newWindow);
    });

    it('openTaskInNewTab with minimal=true creates a minimal tabbed window', async () => {
      const result = await invokeHandler<any>(
        'window:openTaskInNewTab',
        createMockEvent(),
        'task-1',
        true
      );

      expect(result).toEqual({ success: true });
      expect(mockCreateWindowFn).toHaveBeenCalledWith({
        taskId: 'task-1',
        minimal: true,
        tabbed: true,
      });
      expect(sender.addTabbedWindow).toHaveBeenCalledWith(newWindow);
    });

    it('openTaskInNewTab returns error when task does not exist', async () => {
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      });

      const result = await invokeHandler<any>(
        'window:openTaskInNewTab',
        createMockEvent(),
        'nope',
        true
      );

      expect(result).toEqual({ success: false, error: 'Task not found' });
      expect(mockCreateWindowFn).not.toHaveBeenCalled();
    });

    it('openNoteInNewTab does not call addTabbedWindow until the new window has been shown (gh#90)', async () => {
      let resolveShown: () => void = () => {};
      mockWhenShown.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveShown = resolve;
        })
      );

      const invocation = invokeHandler<any>('window:openNoteInNewTab', createMockEvent(), 'note-1');

      await Promise.resolve();
      await Promise.resolve();
      expect(sender.addTabbedWindow).not.toHaveBeenCalled();

      resolveShown();
      await invocation;

      expect(sender.addTabbedWindow).toHaveBeenCalledWith(newWindow);
    });

    it('openNoteInNewTab skips addTabbedWindow if the new window was destroyed while awaiting (gh#90)', async () => {
      let resolveShown: () => void = () => {};
      mockWhenShown.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveShown = resolve;
        })
      );

      const invocation = invokeHandler<any>('window:openNoteInNewTab', createMockEvent(), 'note-1');
      (newWindow as { isDestroyed: jest.Mock }).isDestroyed.mockReturnValue(true);
      resolveShown();
      await invocation;

      expect(sender.addTabbedWindow).not.toHaveBeenCalled();
    });

    it('openTaskInNewTab does not call addTabbedWindow until the new window has been shown (gh#90)', async () => {
      let resolveShown: () => void = () => {};
      mockWhenShown.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveShown = resolve;
        })
      );

      const invocation = invokeHandler<any>('window:openTaskInNewTab', createMockEvent(), 'task-1');

      await Promise.resolve();
      await Promise.resolve();
      expect(sender.addTabbedWindow).not.toHaveBeenCalled();

      resolveShown();
      await invocation;

      expect(sender.addTabbedWindow).toHaveBeenCalledWith(newWindow);
    });

    it('openTaskInNewTab skips addTabbedWindow if the new window was destroyed while awaiting (gh#90)', async () => {
      let resolveShown: () => void = () => {};
      mockWhenShown.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveShown = resolve;
        })
      );

      const invocation = invokeHandler<any>('window:openTaskInNewTab', createMockEvent(), 'task-1');
      (newWindow as { isDestroyed: jest.Mock }).isDestroyed.mockReturnValue(true);
      resolveShown();
      await invocation;

      expect(sender.addTabbedWindow).not.toHaveBeenCalled();
    });
  });

  describe('window:newTab (gh#90)', () => {
    const originalPlatform = process.platform;
    let sender: { id: number; isDestroyed: jest.Mock; addTabbedWindow: jest.Mock };
    let newWindow: { isDestroyed: jest.Mock };

    beforeEach(() => {
      Object.defineProperty(process, 'platform', { value: 'darwin' });
      sender = { id: 1, isDestroyed: jest.fn().mockReturnValue(false), addTabbedWindow: jest.fn() };
      newWindow = { isDestroyed: jest.fn().mockReturnValue(false) };
      mockCreateWindowFn.mockReturnValue(newWindow);
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(sender);
    });

    afterEach(() => {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    });

    it('does not call addTabbedWindow until the new window has been shown', async () => {
      let resolveShown: () => void = () => {};
      mockWhenShown.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveShown = resolve;
        })
      );

      const invocation = invokeHandler<any>('window:newTab', createMockEvent());

      await Promise.resolve();
      await Promise.resolve();
      expect(sender.addTabbedWindow).not.toHaveBeenCalled();

      resolveShown();
      await invocation;

      expect(sender.addTabbedWindow).toHaveBeenCalledWith(newWindow);
    });

    it('skips addTabbedWindow if the new window was destroyed while awaiting', async () => {
      let resolveShown: () => void = () => {};
      mockWhenShown.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveShown = resolve;
        })
      );

      const invocation = invokeHandler<any>('window:newTab', createMockEvent());
      newWindow.isDestroyed.mockReturnValue(true);
      resolveShown();
      await invocation;

      expect(sender.addTabbedWindow).not.toHaveBeenCalled();
    });
  });

  describe('window:getJSONViewerData', () => {
    it('returns null when no data exists for window', async () => {
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue({ id: 999 });

      const result = await invokeHandler<any>('window:getJSONViewerData', createMockEvent());

      expect(result).toBeNull();
    });

    it('returns null when window cannot be determined', async () => {
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(null);

      const result = await invokeHandler<any>('window:getJSONViewerData', createMockEvent());

      expect(result).toBeNull();
    });
  });
});
