/**
 * Unit tests for the shared @notecove/mac-tabs addon loader.
 */

describe('mac-tabs-loader', () => {
  const originalPlatform = process.platform;

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
    jest.dontMock('@notecove/mac-tabs');
  });

  it('returns null on non-darwin without requiring the native module', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const factory = jest.fn();
    jest.doMock('@notecove/mac-tabs', factory, { virtual: true });

    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getMacTabsAddon } = require('../mac-tabs-loader');
      expect(getMacTabsAddon()).toBeNull();
    });
    expect(factory).not.toHaveBeenCalled();
  });

  it('returns the addon on darwin and caches it across calls', () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    const fakeAddon = { getTabCount: jest.fn() };
    const factory = jest.fn(() => fakeAddon);
    jest.doMock('@notecove/mac-tabs', factory, { virtual: true });

    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getMacTabsAddon } = require('../mac-tabs-loader');
      expect(getMacTabsAddon()).toBe(fakeAddon);
      expect(getMacTabsAddon()).toBe(fakeAddon);
    });
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('silently returns null when the module is not found (expected off-macOS)', () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.doMock(
      '@notecove/mac-tabs',
      () => {
        throw Object.assign(new Error('Cannot find module'), { code: 'MODULE_NOT_FOUND' });
      },
      { virtual: true }
    );

    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getMacTabsAddon } = require('../mac-tabs-loader');
      expect(getMacTabsAddon()).toBeNull();
    });
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('logs and returns null when the module throws for a reason other than missing', () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.doMock(
      '@notecove/mac-tabs',
      () => {
        throw new Error('NODE_MODULE_VERSION mismatch');
      },
      { virtual: true }
    );

    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getMacTabsAddon } = require('../mac-tabs-loader');
      expect(getMacTabsAddon()).toBeNull();
    });
    expect(errorSpy).toHaveBeenCalledWith(
      '[MacTabs] Failed to load native addon:',
      expect.any(Error)
    );
    errorSpy.mockRestore();
  });
});
