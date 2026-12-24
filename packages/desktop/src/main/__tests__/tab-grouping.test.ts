/**
 * Tests for tab-grouping — the shared addTabbedWindowWhenShown() helper that
 * every "open this window as a native macOS tab" call site uses, so none of
 * them can regress the gh#90 fix (grouping a window into a tab before it's
 * shown causes AppKit to zoom/maximize the whole tab group).
 */

jest.mock('../window-show-tracking', () => ({
  whenShown: jest.fn(),
}));

import { whenShown } from '../window-show-tracking';
import { addTabbedWindowWhenShown } from '../tab-grouping';

const mockWhenShown = whenShown as jest.Mock;

interface FakeWindow {
  isDestroyed: jest.Mock;
  addTabbedWindow: jest.Mock;
}

function makeWindow(): FakeWindow {
  return { isDestroyed: jest.fn().mockReturnValue(false), addTabbedWindow: jest.fn() };
}

describe('addTabbedWindowWhenShown', () => {
  const originalPlatform = process.platform;

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
    jest.clearAllMocks();
  });

  it('does nothing on non-darwin platforms', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const anchor = makeWindow();
    const tab = makeWindow();

    await addTabbedWindowWhenShown(anchor as never, tab as never);

    expect(mockWhenShown).not.toHaveBeenCalled();
    expect(anchor.addTabbedWindow).not.toHaveBeenCalled();
  });

  it('waits for the tab window to be shown before grouping it, on darwin', async () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    const anchor = makeWindow();
    const tab = makeWindow();
    let resolveShown: () => void = () => {};
    mockWhenShown.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveShown = resolve;
      })
    );

    const result = addTabbedWindowWhenShown(anchor as never, tab as never);

    await Promise.resolve();
    await Promise.resolve();
    expect(anchor.addTabbedWindow).not.toHaveBeenCalled();

    resolveShown();
    await result;

    expect(mockWhenShown).toHaveBeenCalledWith(tab);
    expect(anchor.addTabbedWindow).toHaveBeenCalledWith(tab);
  });

  it('skips grouping if the tab window was destroyed while awaiting', async () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    const anchor = makeWindow();
    const tab = makeWindow();
    let resolveShown: () => void = () => {};
    mockWhenShown.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveShown = resolve;
      })
    );

    const result = addTabbedWindowWhenShown(anchor as never, tab as never);
    tab.isDestroyed.mockReturnValue(true);
    resolveShown();
    await result;

    expect(anchor.addTabbedWindow).not.toHaveBeenCalled();
  });

  it('skips grouping if the anchor window was destroyed while awaiting', async () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    const anchor = makeWindow();
    const tab = makeWindow();
    let resolveShown: () => void = () => {};
    mockWhenShown.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveShown = resolve;
      })
    );

    const result = addTabbedWindowWhenShown(anchor as never, tab as never);
    anchor.isDestroyed.mockReturnValue(true);
    resolveShown();
    await result;

    expect(anchor.addTabbedWindow).not.toHaveBeenCalled();
  });

  it('swallows and logs an error if addTabbedWindow itself throws', async () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const anchor = makeWindow();
      anchor.addTabbedWindow.mockImplementation(() => {
        throw new Error('boom');
      });
      const tab = makeWindow();
      mockWhenShown.mockResolvedValue(undefined);

      await expect(
        addTabbedWindowWhenShown(anchor as never, tab as never)
      ).resolves.toBeUndefined();

      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
