import { BrowserWindow } from 'electron';
import { getTargetMainWindow } from '../get-target-main-window';
import { createMockBrowserWindow } from './test-utils';

// Mock electron
jest.mock('electron', () => ({
  BrowserWindow: {
    getFocusedWindow: jest.fn(),
  },
}));

const mockGetFocusedWindow = BrowserWindow.getFocusedWindow as jest.Mock;

describe('getTargetMainWindow', () => {
  const isMainWindow = jest.fn<boolean, [BrowserWindow]>();

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetFocusedWindow.mockReturnValue(null);
    isMainWindow.mockReturnValue(false);
  });

  it('returns the focused window when it is a main-type window', () => {
    const focused = createMockBrowserWindow();
    mockGetFocusedWindow.mockReturnValue(focused);
    isMainWindow.mockReturnValue(true);

    const result = getTargetMainWindow(null, isMainWindow);

    expect(result).toBe(focused);
    expect(isMainWindow).toHaveBeenCalledWith(focused);
  });

  it('skips the focused window when it is not a main-type window', () => {
    const focused = createMockBrowserWindow();
    const lastFocused = createMockBrowserWindow();
    mockGetFocusedWindow.mockReturnValue(focused);
    isMainWindow.mockImplementation((win) => win === lastFocused);

    const result = getTargetMainWindow(lastFocused, isMainWindow);

    expect(result).toBe(lastFocused);
  });

  it('returns lastFocusedMainWindow when no window is focused', () => {
    const lastFocused = createMockBrowserWindow();
    mockGetFocusedWindow.mockReturnValue(null);

    const result = getTargetMainWindow(lastFocused, isMainWindow);

    expect(result).toBe(lastFocused);
  });

  it('skips destroyed focused window and uses lastFocusedMainWindow', () => {
    const focused = createMockBrowserWindow({ isDestroyed: jest.fn().mockReturnValue(true) });
    const lastFocused = createMockBrowserWindow();
    mockGetFocusedWindow.mockReturnValue(focused);

    const result = getTargetMainWindow(lastFocused, isMainWindow);

    expect(result).toBe(lastFocused);
  });

  it('skips destroyed lastFocusedMainWindow and returns null', () => {
    const lastFocused = createMockBrowserWindow({ isDestroyed: jest.fn().mockReturnValue(true) });
    mockGetFocusedWindow.mockReturnValue(null);

    const result = getTargetMainWindow(lastFocused, isMainWindow);

    expect(result).toBeNull();
  });

  it('returns null when no main windows exist', () => {
    mockGetFocusedWindow.mockReturnValue(null);

    const result = getTargetMainWindow(null, isMainWindow);

    expect(result).toBeNull();
  });

  it('returns null when focused window is non-main and lastFocused is null', () => {
    const focused = createMockBrowserWindow();
    mockGetFocusedWindow.mockReturnValue(focused);
    isMainWindow.mockReturnValue(false);

    const result = getTargetMainWindow(null, isMainWindow);

    expect(result).toBeNull();
  });
});
