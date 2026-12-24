/**
 * @jest-environment node
 */
import {
  focusWindowUnlessHeadless,
  getBrowserWindowClass,
  isHeadlessDaemon,
  isHeadlessTestRun,
  showWindowsUnlessHeadless,
} from '../headless';

describe('isHeadlessTestRun', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  const set = (nodeEnv: string | undefined, headless: string | undefined): void => {
    if (nodeEnv === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = nodeEnv;
    if (headless === undefined) delete process.env['E2E_HEADLESS'];
    else process.env['E2E_HEADLESS'] = headless;
  };

  it.each([
    ['production', undefined, false],
    ['development', undefined, false],
    [undefined, undefined, false],
    ['production', '0', false],
    ['production', '1', true],
    ['test', undefined, true],
    ['test', '0', true],
    ['test', '1', true],
  ])('NODE_ENV=%s E2E_HEADLESS=%s -> %s', (nodeEnv, headless, expected) => {
    set(nodeEnv, headless);
    expect(isHeadlessTestRun()).toBe(expected);
  });
});

describe('isHeadlessDaemon', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
    // Undo the 'node:sea' doMock below — it isn't cleared by resetModules() alone, and
    // would otherwise leak into later tests/describe blocks that re-require '../headless'.
    jest.dontMock('node:sea');
    jest.resetModules();
  });

  it.each([
    [undefined, false],
    ['0', false],
    ['1', true],
  ])('ELECTRON_RUN_AS_NODE=%s -> %s', (value, expected) => {
    if (value === undefined) delete process.env['ELECTRON_RUN_AS_NODE'];
    else process.env['ELECTRON_RUN_AS_NODE'] = value;
    expect(isHeadlessDaemon()).toBe(expected);
  });

  it('is true when running as a Node SEA binary, even without ELECTRON_RUN_AS_NODE', () => {
    delete process.env['ELECTRON_RUN_AS_NODE'];
    jest.resetModules();
    jest.doMock('node:sea', () => ({ isSea: () => true }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- must load after doMock
    const headlessWithSea = require('../headless') as typeof import('../headless');
    const isHeadlessDaemonWithSea = headlessWithSea.isHeadlessDaemon;
    expect(isHeadlessDaemonWithSea()).toBe(true);
  });
});

describe('getBrowserWindowClass', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
    jest.resetModules();
  });

  it('returns null under the headless daemon, without requiring electron', () => {
    process.env['ELECTRON_RUN_AS_NODE'] = '1';
    expect(getBrowserWindowClass()).toBeNull();
  });

  it('returns the real BrowserWindow class in a normal (non-headless) run', () => {
    delete process.env['ELECTRON_RUN_AS_NODE'];
    jest.resetModules();
    class FakeBrowserWindow {}
    jest.doMock('electron', () => ({ BrowserWindow: FakeBrowserWindow }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- must load after doMock
    const headlessWithElectron = require('../headless') as typeof import('../headless');
    expect(headlessWithElectron.getBrowserWindowClass()).toBe(FakeBrowserWindow);
  });
});

describe('window helpers', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  const win = (destroyed = false) => ({
    isDestroyed: () => destroyed,
    show: jest.fn(),
    focus: jest.fn(),
  });

  const run = (nodeEnv: string, headless: string | undefined): void => {
    process.env['NODE_ENV'] = nodeEnv;
    if (headless === undefined) delete process.env['E2E_HEADLESS'];
    else process.env['E2E_HEADLESS'] = headless;
  };

  it('showWindowsUnlessHeadless shows live windows in a normal run, skipping destroyed ones', () => {
    run('production', undefined);
    const live = win();
    const dead = win(true);
    showWindowsUnlessHeadless([live, dead]);
    expect(live.show).toHaveBeenCalledTimes(1);
    expect(dead.show).not.toHaveBeenCalled();
  });

  it.each([
    ['test', undefined],
    ['production', '1'],
  ])(
    'showWindowsUnlessHeadless shows nothing when NODE_ENV=%s E2E_HEADLESS=%s',
    (nodeEnv, headless) => {
      run(nodeEnv, headless);
      const w = win();
      showWindowsUnlessHeadless([w]);
      expect(w.show).not.toHaveBeenCalled();
    }
  );

  it('focusWindowUnlessHeadless focuses a live window in a normal run only', () => {
    run('production', undefined);
    const live = win();
    focusWindowUnlessHeadless(live);
    expect(live.focus).toHaveBeenCalledTimes(1);

    const dead = win(true);
    focusWindowUnlessHeadless(dead);
    expect(dead.focus).not.toHaveBeenCalled();
  });

  it.each([
    ['test', undefined],
    ['production', '1'],
  ])(
    'focusWindowUnlessHeadless does nothing when NODE_ENV=%s E2E_HEADLESS=%s',
    (nodeEnv, headless) => {
      run(nodeEnv, headless);
      const w = win();
      focusWindowUnlessHeadless(w);
      expect(w.focus).not.toHaveBeenCalled();
    }
  );
});
