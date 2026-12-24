/**
 * Tests for pooled-window-show — the renderer-ack/fallback-timer show-wiring
 * used when a window is reused from the window pool (claimPoolWindow in
 * index.ts). Extracted into its own module because index.ts itself can never
 * be imported in Jest (it runs Electron app bootstrap side effects on
 * import), so this logic was previously untestable.
 */

jest.mock('../window-show-tracking', () => ({
  trackShowAfter: jest.fn(),
}));

const mockIpcMain = {
  on: jest.fn(),
  removeListener: jest.fn(),
};

jest.mock('electron', () => ({
  ipcMain: mockIpcMain,
}));

import { trackShowAfter } from '../window-show-tracking';
import { wirePooledWindowShow } from '../pooled-window-show';

const mockTrackShowAfter = trackShowAfter as jest.Mock;

interface FakeWindow {
  isDestroyed: jest.Mock;
  show: jest.Mock;
  webContents: { id: number };
}

function makeWindow(): FakeWindow {
  return { isDestroyed: jest.fn().mockReturnValue(false), show: jest.fn(), webContents: { id: 1 } };
}

function getRegisteredAckHandler(): (event: { sender: unknown }) => void {
  const call = mockIpcMain.on.mock.calls.find(([channel]) => channel === 'window:configure-ack');
  if (!call)
    throw new Error("expected ipcMain.on('window:configure-ack', ...) to have been called");
  return call[1] as (event: { sender: unknown }) => void;
}

describe('wirePooledWindowShow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('in headless mode, resolves the show signal immediately without showing or registering ipc', async () => {
    const win = makeWindow();

    wirePooledWindowShow(win as never, true);

    expect(win.show).not.toHaveBeenCalled();
    expect(mockIpcMain.on).not.toHaveBeenCalled();
    const [, showSignal] = mockTrackShowAfter.mock.calls[0];
    await expect(showSignal).resolves.toBeUndefined();
  });

  it('shows the window and resolves the show signal when the renderer acks', async () => {
    const win = makeWindow();

    wirePooledWindowShow(win as never, false);
    const [, showSignal] = mockTrackShowAfter.mock.calls[0];
    const ackHandler = getRegisteredAckHandler();

    expect(win.show).not.toHaveBeenCalled();

    ackHandler({ sender: win.webContents });

    expect(win.show).toHaveBeenCalledTimes(1);
    await expect(showSignal).resolves.toBeUndefined();
    expect(mockIpcMain.removeListener).toHaveBeenCalledWith('window:configure-ack', ackHandler);
  });

  it('ignores an ack from a different window', () => {
    const win = makeWindow();
    const otherSender = { id: 999 };

    wirePooledWindowShow(win as never, false);
    const ackHandler = getRegisteredAckHandler();

    ackHandler({ sender: otherSender });

    expect(win.show).not.toHaveBeenCalled();
    expect(mockIpcMain.removeListener).not.toHaveBeenCalled();
  });

  it('shows the window via the fallback timer if no ack arrives, and removes the ack listener', async () => {
    const win = makeWindow();

    wirePooledWindowShow(win as never, false);
    const [, showSignal] = mockTrackShowAfter.mock.calls[0];
    const ackHandler = getRegisteredAckHandler();

    jest.advanceTimersByTime(500);

    expect(win.show).toHaveBeenCalledTimes(1);
    await expect(showSignal).resolves.toBeUndefined();
    expect(mockIpcMain.removeListener).toHaveBeenCalledWith('window:configure-ack', ackHandler);
  });

  it('does not call show() again via the fallback timer once the ack already fired', () => {
    const win = makeWindow();

    wirePooledWindowShow(win as never, false);
    const ackHandler = getRegisteredAckHandler();
    ackHandler({ sender: win.webContents });

    jest.advanceTimersByTime(500);

    expect(win.show).toHaveBeenCalledTimes(1);
  });

  it('does not call win.show() if the window was destroyed before being shown', () => {
    const win = makeWindow();
    win.isDestroyed.mockReturnValue(true);

    wirePooledWindowShow(win as never, false);
    jest.advanceTimersByTime(500);

    expect(win.show).not.toHaveBeenCalled();
  });
});
