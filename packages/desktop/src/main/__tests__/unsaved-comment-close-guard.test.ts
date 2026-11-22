/**
 * Tests for the shared unsaved-comment close guard (gh#89).
 *
 * Extracted from window-manager.ts's createWindow so the same logic can be
 * attached to pool-claimed windows too (see window-pool.ts / claimPoolWindow).
 */

const mockShowMessageBox = jest.fn();

jest.mock('electron', () => ({
  dialog: { showMessageBox: mockShowMessageBox },
}));

import type { BrowserWindow } from 'electron';
import type { Database } from '@notecove/shared';
import {
  attachUnsavedCommentCloseGuard,
  shouldAttachUnsavedCommentCloseGuard,
} from '../unsaved-comment-close-guard';

interface MockWindow {
  destroy: jest.Mock;
  webContents: { on: jest.Mock };
  __listeners: Record<string, (event: { preventDefault: jest.Mock }) => void>;
}

function makeWindow(): MockWindow {
  const listeners: Record<string, (event: { preventDefault: jest.Mock }) => void> = {};
  return {
    destroy: jest.fn(),
    webContents: {
      on: jest.fn((event: string, cb: (e: { preventDefault: jest.Mock }) => void) => {
        listeners[event] = cb;
      }),
    },
    __listeners: listeners,
  };
}

function makeDatabase(getStateResult: string | null): Database {
  return { getState: jest.fn().mockResolvedValue(getStateResult) } as unknown as Database;
}

async function flushMicrotasks(times = 5): Promise<void> {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
  }
}

async function fireWillPreventUnload(win: MockWindow): Promise<{ preventDefault: jest.Mock }> {
  const event = { preventDefault: jest.fn() };
  win.__listeners['will-prevent-unload']!(event);
  await flushMicrotasks();
  return event;
}

describe('attachUnsavedCommentCloseGuard', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.clearAllMocks();
  });

  it('registers a will-prevent-unload listener', () => {
    const win = makeWindow();
    attachUnsavedCommentCloseGuard(win as unknown as BrowserWindow, null);
    expect(win.webContents.on).toHaveBeenCalledWith('will-prevent-unload', expect.any(Function));
  });

  it('in test mode, calls preventDefault synchronously with no database read and no dialog', async () => {
    process.env['NODE_ENV'] = 'test';
    const win = makeWindow();
    const db = makeDatabase('true');
    attachUnsavedCommentCloseGuard(win as unknown as BrowserWindow, db);

    const event = await fireWillPreventUnload(win);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(db.getState).not.toHaveBeenCalled();
    expect(mockShowMessageBox).not.toHaveBeenCalled();
    expect(win.destroy).not.toHaveBeenCalled();
  });

  it('outside test mode, with the setting on, shows the dialog without calling preventDefault', async () => {
    process.env['NODE_ENV'] = 'production';
    const win = makeWindow();
    const db = makeDatabase(null); // unset -> defaults to warn, matching the renderer-side helper
    mockShowMessageBox.mockResolvedValue({ response: 0 });
    attachUnsavedCommentCloseGuard(win as unknown as BrowserWindow, db);

    const event = await fireWillPreventUnload(win);

    expect(db.getState).toHaveBeenCalledWith('warnOnTaskStateChangeWithUnsavedComment');
    expect(mockShowMessageBox).toHaveBeenCalled();
    // Must NOT be called here: will-prevent-unload's default action already blocks the
    // close synchronously. Calling preventDefault() would mean "let it close anyway".
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(win.destroy).not.toHaveBeenCalled();
  });

  it('outside test mode, with the setting on, destroys the window when the user picks "Close Anyway"', async () => {
    process.env['NODE_ENV'] = 'production';
    const win = makeWindow();
    const db = makeDatabase('true');
    mockShowMessageBox.mockResolvedValue({ response: 1 });
    attachUnsavedCommentCloseGuard(win as unknown as BrowserWindow, db);

    await fireWillPreventUnload(win);

    expect(win.destroy).toHaveBeenCalled();
  });

  it('outside test mode, with the setting on, does not destroy the window on Cancel', async () => {
    process.env['NODE_ENV'] = 'production';
    const win = makeWindow();
    const db = makeDatabase('true');
    mockShowMessageBox.mockResolvedValue({ response: 0 });
    attachUnsavedCommentCloseGuard(win as unknown as BrowserWindow, db);

    await fireWillPreventUnload(win);

    expect(win.destroy).not.toHaveBeenCalled();
  });

  it('outside test mode, with the setting off, destroys the window immediately with no dialog', async () => {
    process.env['NODE_ENV'] = 'production';
    const win = makeWindow();
    const db = makeDatabase('false');
    attachUnsavedCommentCloseGuard(win as unknown as BrowserWindow, db);

    await fireWillPreventUnload(win);

    expect(mockShowMessageBox).not.toHaveBeenCalled();
    expect(win.destroy).toHaveBeenCalled();
  });

  it('outside test mode, with no database, treats the setting as on (shows dialog)', async () => {
    process.env['NODE_ENV'] = 'production';
    const win = makeWindow();
    mockShowMessageBox.mockResolvedValue({ response: 0 });
    attachUnsavedCommentCloseGuard(win as unknown as BrowserWindow, null);

    await fireWillPreventUnload(win);

    expect(mockShowMessageBox).toHaveBeenCalled();
  });
});

describe('shouldAttachUnsavedCommentCloseGuard', () => {
  it('is true for ordinary content windows (including minimal)', () => {
    expect(shouldAttachUnsavedCommentCloseGuard()).toBe(true);
    expect(shouldAttachUnsavedCommentCloseGuard({ noteId: 'n1' })).toBe(true);
    expect(shouldAttachUnsavedCommentCloseGuard({ noteId: 'n1', minimal: true })).toBe(true);
  });

  it.each([
    'about',
    'syncStatus',
    'noteInfo',
    'storageInspector',
    'sdPicker',
    'attachmentsBrowser',
    'printPreview',
    'presentation',
    'speakerNotes',
  ] as const)('is false for %s windows', (flag) => {
    expect(shouldAttachUnsavedCommentCloseGuard({ [flag]: true })).toBe(false);
  });
});
