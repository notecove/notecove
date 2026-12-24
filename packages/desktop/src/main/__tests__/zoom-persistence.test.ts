/**
 * Zoom level persists across launches (WCAG 1.4.4): users who need 200% should not have to
 * re-zoom every window on every launch.
 */

import { EventEmitter } from 'events';
import {
  attachZoomPersistence,
  clampZoomFactor,
  flushZoom,
  setZoomStore,
  type ZoomStore,
} from '../zoom-persistence';

class FakeWebContents extends EventEmitter {
  factor = 1;
  setZoomFactor = jest.fn((f: number) => {
    this.factor = f;
  });
  getZoomFactor = jest.fn(() => this.factor);
}

class FakeWindow extends EventEmitter {
  webContents = new FakeWebContents();
  isDestroyed = () => false;
}

const attached: FakeWindow[] = [];
const attach = (win: FakeWindow): void => {
  attached.push(win);
  attachZoomPersistence(win as unknown as Parameters<typeof attachZoomPersistence>[0]);
};

describe('zoom persistence', () => {
  let saved: number | null;
  let store: ZoomStore;

  beforeEach(() => {
    saved = null;
    store = {
      get: jest.fn(() => Promise.resolve(saved)),
      set: jest.fn((f: number) => {
        saved = f;
        return Promise.resolve();
      }),
    };
    setZoomStore(store);
  });

  afterEach(() => {
    setZoomStore(null);
    // Drop windows from the module's registry so tests stay independent
    for (const win of attached.splice(0)) win.emit('closed');
  });

  it('clamps to the range Chromium supports and rejects junk', () => {
    expect(clampZoomFactor(2)).toBe(2);
    expect(clampZoomFactor(10)).toBe(5);
    expect(clampZoomFactor(0.01)).toBe(0.25);
    expect(clampZoomFactor(Number.NaN)).toBe(1);
  });

  it('applies the saved zoom when a window finishes loading', async () => {
    saved = 2;
    const win = new FakeWindow();
    attach(win);
    win.webContents.emit('did-finish-load');
    await new Promise((r) => setTimeout(r, 0));
    expect(win.webContents.setZoomFactor).toHaveBeenCalledWith(2);
  });

  it('leaves zoom alone when nothing was saved', async () => {
    const win = new FakeWindow();
    attach(win);
    win.webContents.emit('did-finish-load');
    await new Promise((r) => setTimeout(r, 0));
    expect(win.webContents.setZoomFactor).not.toHaveBeenCalled();
  });

  it('saves the current zoom when the window closes', () => {
    const win = new FakeWindow();
    attach(win);
    win.webContents.factor = 1.5;
    win.emit('close');
    expect(store.set).toHaveBeenCalledWith(1.5);
  });

  it('flushZoom saves the zoom of a live window before the database closes', async () => {
    const win = new FakeWindow();
    attach(win);
    win.webContents.factor = 2;
    await flushZoom();
    expect(store.set).toHaveBeenCalledWith(2);
  });

  it('flushZoom ignores windows that have closed', async () => {
    const win = new FakeWindow();
    attach(win);
    win.emit('closed');
    await flushZoom();
    expect(store.set).not.toHaveBeenCalled();
  });

  it('does nothing before a store is configured', () => {
    setZoomStore(null);
    const win = new FakeWindow();
    attach(win);
    expect(() => win.emit('close')).not.toThrow();
    win.webContents.emit('did-finish-load');
    expect(win.webContents.setZoomFactor).not.toHaveBeenCalled();
  });
});
