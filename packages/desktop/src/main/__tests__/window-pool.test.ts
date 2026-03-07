/**
 * Tests for WindowPool — pre-warms BrowserWindows so they're ready instantly.
 */

import { WindowPool } from '../window-pool';

// Mock electron
jest.mock('electron', () => ({
  BrowserWindow: jest.fn().mockImplementation(() => ({
    isDestroyed: jest.fn().mockReturnValue(false),
    close: jest.fn(),
    webContents: {
      send: jest.fn(),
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
  webContents: { send: jest.Mock };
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
});
