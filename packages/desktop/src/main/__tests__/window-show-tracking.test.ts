/**
 * Tests for window-show-tracking — lets a caller await the moment a
 * BrowserWindow actually becomes visible, instead of relying on the
 * fire-and-forget show() paths in index.ts/window-manager.ts.
 */

import {
  trackShow,
  trackShowAfter,
  whenShown,
  SHOWN_SAFETY_TIMEOUT_MS,
} from '../window-show-tracking';

interface FakeWindow {
  once: jest.Mock;
}

function makeFakeWindow(): FakeWindow {
  return { once: jest.fn() };
}

function getHandler(win: FakeWindow, event: string): () => void {
  const call = win.once.mock.calls.find(([e]) => e === event);
  if (!call) throw new Error(`expected win.once('${event}', ...) to have been registered`);
  return call[1] as () => void;
}

describe('window-show-tracking', () => {
  describe('whenShown', () => {
    it('resolves immediately for a window that was never tracked', async () => {
      const win = makeFakeWindow();
      await expect(whenShown(win as unknown as Electron.BrowserWindow)).resolves.toBeUndefined();
    });

    it('warns when called on a window that was never tracked', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const win = makeFakeWindow();
        await whenShown(win as unknown as Electron.BrowserWindow);
        expect(warnSpy).toHaveBeenCalledTimes(1);
      } finally {
        warnSpy.mockRestore();
      }
    });
  });

  describe('trackShowAfter', () => {
    it('does not resolve until the tracked show signal resolves', async () => {
      const win = makeFakeWindow();
      let resolveShow: () => void = () => {};
      const showSignal = new Promise<void>((resolve) => {
        resolveShow = resolve;
      });
      trackShowAfter(win as unknown as Electron.BrowserWindow, showSignal);

      let resolved = false;
      void whenShown(win as unknown as Electron.BrowserWindow).then(() => {
        resolved = true;
      });

      await Promise.resolve();
      await Promise.resolve();
      expect(resolved).toBe(false);

      resolveShow();
      await whenShown(win as unknown as Electron.BrowserWindow);
      expect(resolved).toBe(true);
    });

    it("resolves on the window's closed event if the show signal never resolves", async () => {
      const win = makeFakeWindow();
      const showSignal = new Promise<void>(() => {
        // never resolves — simulates a window closed before it was ever shown
      });
      trackShowAfter(win as unknown as Electron.BrowserWindow, showSignal);

      getHandler(win, 'closed')();

      await expect(whenShown(win as unknown as Electron.BrowserWindow)).resolves.toBeUndefined();
    });

    it("resolves on the window's own 'show' event even if the passed-in showSignal never resolves", async () => {
      const win = makeFakeWindow();
      const showSignal = new Promise<void>(() => {
        // never resolves — simulates a window shown via a code path other than
        // the one trackShowAfter() was wired to (e.g. splash-screen show coordination)
      });
      trackShowAfter(win as unknown as Electron.BrowserWindow, showSignal);

      getHandler(win, 'show')();

      await expect(whenShown(win as unknown as Electron.BrowserWindow)).resolves.toBeUndefined();
    });

    it('resolves via a bounded safety timeout if neither show nor closed ever fire', async () => {
      jest.useFakeTimers();
      try {
        const win = makeFakeWindow();
        const showSignal = new Promise<void>(() => {
          // never resolves, and 'closed' is never fired either — simulates a bug
          // in the tracking wiring; whenShown() must still settle eventually.
        });
        trackShowAfter(win as unknown as Electron.BrowserWindow, showSignal);

        let resolved = false;
        void whenShown(win as unknown as Electron.BrowserWindow).then(() => {
          resolved = true;
        });

        jest.advanceTimersByTime(SHOWN_SAFETY_TIMEOUT_MS - 1);
        await Promise.resolve();
        expect(resolved).toBe(false);

        jest.advanceTimersByTime(1);
        await Promise.resolve();
        expect(resolved).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('trackShow', () => {
    it('does not resolve until the window emits show', async () => {
      const win = makeFakeWindow();
      trackShow(win as unknown as Electron.BrowserWindow);

      let resolved = false;
      void whenShown(win as unknown as Electron.BrowserWindow).then(() => {
        resolved = true;
      });

      await Promise.resolve();
      await Promise.resolve();
      expect(resolved).toBe(false);

      getHandler(win, 'show')();
      await whenShown(win as unknown as Electron.BrowserWindow);
      expect(resolved).toBe(true);
    });

    it("resolves on the window's closed event if it is never shown", async () => {
      const win = makeFakeWindow();
      trackShow(win as unknown as Electron.BrowserWindow);

      getHandler(win, 'closed')();

      await expect(whenShown(win as unknown as Electron.BrowserWindow)).resolves.toBeUndefined();
    });

    it('resolves via a bounded safety timeout if neither show nor closed ever fire', async () => {
      jest.useFakeTimers();
      try {
        const win = makeFakeWindow();
        trackShow(win as unknown as Electron.BrowserWindow);

        let resolved = false;
        void whenShown(win as unknown as Electron.BrowserWindow).then(() => {
          resolved = true;
        });

        jest.advanceTimersByTime(SHOWN_SAFETY_TIMEOUT_MS - 1);
        await Promise.resolve();
        expect(resolved).toBe(false);

        jest.advanceTimersByTime(1);
        await Promise.resolve();
        expect(resolved).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
