/**
 * Tests for WindowPool — pre-warms BrowserWindows so they're ready instantly.
 */

import type { Database } from '@notecove/shared';
import { WindowPool, canClaimFromPool } from '../window-pool';
import {
  shouldAttachUnsavedCommentCloseGuard,
  attachUnsavedCommentCloseGuard,
} from '../unsaved-comment-close-guard';

jest.mock('../unsaved-comment-close-guard', () => ({
  shouldAttachUnsavedCommentCloseGuard: jest.fn(),
  attachUnsavedCommentCloseGuard: jest.fn(),
}));

// Mock electron
jest.mock('electron', () => ({
  BrowserWindow: jest.fn().mockImplementation(() => ({
    isDestroyed: jest.fn().mockReturnValue(false),
    close: jest.fn(),
    setBackgroundColor: jest.fn(),
    webContents: {
      send: jest.fn(),
      // Simulate did-finish-load firing synchronously so tests can
      // exercise pool logic without async delays.
      once: jest.fn().mockImplementation((_event: string, cb: () => void) => {
        cb();
      }),
    },
    on: jest.fn(),
    once: jest.fn(),
    loadFile: jest.fn().mockResolvedValue(undefined),
    loadURL: jest.fn().mockResolvedValue(undefined),
  })),
  app: {
    getAppPath: jest.fn().mockReturnValue('/app'),
    isPackaged: false,
  },
}));

const { BrowserWindow } = jest.requireMock('electron') as unknown as {
  BrowserWindow: jest.MockedClass<{ new (): PoolWindow }>;
};

interface PoolWindow {
  isDestroyed: jest.Mock;
  close: jest.Mock;
  setBackgroundColor: jest.Mock;
  webContents: { send: jest.Mock; once: jest.Mock };
  on: jest.Mock;
  once: jest.Mock;
  loadFile: jest.Mock;
  loadURL: jest.Mock;
}

describe('WindowPool', () => {
  let pool: WindowPool;
  let loadRenderer: jest.Mock<void, [Electron.BrowserWindow]>;

  beforeEach(() => {
    jest.clearAllMocks();
    loadRenderer = jest.fn();
    pool = new WindowPool({ poolSize: 2, preloadPath: '/mock/preload.js', loadRenderer });
  });

  afterEach(() => {
    pool.destroy();
  });

  it('should fill pool to target size on init', () => {
    pool.fill();
    expect(BrowserWindow).toHaveBeenCalledTimes(2);
    expect(loadRenderer).toHaveBeenCalledTimes(2);
  });

  it('should claim a window from the pool', () => {
    pool.fill();
    const win = pool.claim();
    expect(win).not.toBeNull();
    expect(win).toBeDefined();
  });

  it('should return null when pool is empty', () => {
    // Don't fill
    const win = pool.claim();
    expect(win).toBeNull();
  });

  it('should reduce pool size by 1 after claim', () => {
    pool.fill();
    expect(pool.size).toBe(2);
    pool.claim();
    expect(pool.size).toBe(1);
  });

  it('should close non-destroyed windows on destroy', () => {
    pool.fill();
    const mockResults = BrowserWindow.mock.results.map((r) => r.value as PoolWindow);
    pool.destroy();
    for (const instance of mockResults) {
      expect(instance.close).toHaveBeenCalled();
    }
  });

  it('should skip already-destroyed windows on destroy', () => {
    pool.fill();
    const mockResults = BrowserWindow.mock.results.map((r) => r.value as PoolWindow);
    // Mark first window as destroyed
    mockResults[0]!.isDestroyed.mockReturnValue(true);
    pool.destroy();
    expect(mockResults[0]!.close).not.toHaveBeenCalled();
    expect(mockResults[1]!.close).toHaveBeenCalled();
  });

  describe('updateBackgroundColor', () => {
    it('should call setBackgroundColor on all idle pool windows', () => {
      pool.fill();
      const mockResults = BrowserWindow.mock.results.map((r) => r.value as PoolWindow);
      pool.updateBackgroundColor('#1E1E1E');
      for (const instance of mockResults) {
        expect(instance.setBackgroundColor).toHaveBeenCalledWith('#1E1E1E');
      }
    });

    it('should skip destroyed windows when updating background color', () => {
      pool.fill();
      const mockResults = BrowserWindow.mock.results.map((r) => r.value as PoolWindow);
      mockResults[0]!.isDestroyed.mockReturnValue(true);
      pool.updateBackgroundColor('#1E1E1E');
      expect(mockResults[0]!.setBackgroundColor).not.toHaveBeenCalled();
      expect(mockResults[1]!.setBackgroundColor).toHaveBeenCalledWith('#1E1E1E');
    });

    it('should do nothing when pool is empty', () => {
      // No fill — pool is empty
      expect(() => pool.updateBackgroundColor('#1E1E1E')).not.toThrow();
    });
  });
});

describe('WindowPool.claim — unsaved-comment close guard (gh#89)', () => {
  let pool: WindowPool;
  let loadRenderer: jest.Mock<void, [Electron.BrowserWindow]>;

  beforeEach(() => {
    jest.clearAllMocks();
    loadRenderer = jest.fn();
    pool = new WindowPool({ poolSize: 2, preloadPath: '/mock/preload.js', loadRenderer });
  });

  afterEach(() => {
    pool.destroy();
  });

  it('attaches the close guard to the claimed window when the options qualify', () => {
    (shouldAttachUnsavedCommentCloseGuard as jest.Mock).mockReturnValue(true);
    pool.fill();

    const win = pool.claim({ noteId: 'n1' }, null);

    expect(shouldAttachUnsavedCommentCloseGuard).toHaveBeenCalledWith({ noteId: 'n1' });
    expect(attachUnsavedCommentCloseGuard).toHaveBeenCalledWith(win, null);
  });

  it('does not attach the close guard when the options are excluded (e.g. about window)', () => {
    (shouldAttachUnsavedCommentCloseGuard as jest.Mock).mockReturnValue(false);
    pool.fill();

    pool.claim({ about: true }, null);

    expect(attachUnsavedCommentCloseGuard).not.toHaveBeenCalled();
  });

  it('passes the database through to the close guard', () => {
    (shouldAttachUnsavedCommentCloseGuard as jest.Mock).mockReturnValue(true);
    const fakeDb = { getState: jest.fn() } as unknown as Database;
    pool.fill();

    const win = pool.claim({ noteId: 'n1' }, fakeDb);

    expect(attachUnsavedCommentCloseGuard).toHaveBeenCalledWith(win, fakeDb);
  });

  it('does nothing when the pool is empty (claim returns null)', () => {
    const win = pool.claim({ noteId: 'n1' }, null);

    expect(win).toBeNull();
    expect(attachUnsavedCommentCloseGuard).not.toHaveBeenCalled();
  });
});

describe('canClaimFromPool', () => {
  it('allows ordinary windows', () => {
    expect(canClaimFromPool()).toBe(true);
    expect(canClaimFromPool({ noteId: 'n1' })).toBe(true);
    expect(canClaimFromPool({ noteId: 'n1', minimal: true })).toBe(true);
  });

  it('refuses session-restored windows', () => {
    expect(canClaimFromPool({ savedWindowId: 'w1' })).toBe(false);
  });

  it('refuses tabbed windows (tabbingIdentifier is fixed at creation)', () => {
    expect(canClaimFromPool({ noteId: 'n1', minimal: true, tabbed: true })).toBe(false);
  });
});
