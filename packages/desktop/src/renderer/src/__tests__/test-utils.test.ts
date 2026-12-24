import {
  flushPromises,
  waitForCondition,
  setWindowProperty,
  clearWindowProperty,
  getWindowProperty,
  setWindowElectronAPI,
  clearWindowElectronAPI,
  setWindowProfilePickerAPI,
  clearWindowProfilePickerAPI,
} from './test-utils';

describe('flushPromises', () => {
  it('resolves after microtasks are flushed', async () => {
    let resolved = false;
    void Promise.resolve().then(() => {
      resolved = true;
    });

    expect(resolved).toBe(false);
    await flushPromises();
    expect(resolved).toBe(true);
  });
});

describe('waitForCondition', () => {
  it('resolves immediately if predicate is already true', async () => {
    await waitForCondition(() => true);
    // No timeout = success
  });

  it('resolves once predicate becomes true', async () => {
    let ready = false;
    setTimeout(() => {
      ready = true;
    }, 20);

    await waitForCondition(() => ready, { timeout: 500 });
    expect(ready).toBe(true);
  });

  it('rejects if predicate never becomes true', async () => {
    await expect(waitForCondition(() => false, { timeout: 50, interval: 5 })).rejects.toThrow(
      'waitForCondition timed out after 50ms'
    );
  });

  it('uses default timeout of 1000ms', async () => {
    const start = Date.now();
    await expect(waitForCondition(() => false, { interval: 50 })).rejects.toThrow(
      'timed out after 1000ms'
    );
    const elapsed = Date.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(900);
    expect(elapsed).toBeLessThan(2000);
  });

  it('resolves as soon as condition is met without waiting full interval', async () => {
    let ready = false;
    setTimeout(() => {
      ready = true;
    }, 10);

    const start = Date.now();
    await waitForCondition(() => ready, { timeout: 5000, interval: 5 });
    const elapsed = Date.now() - start;
    // Should resolve quickly, not wait the full 5s timeout
    expect(elapsed).toBeLessThan(200);
  });
});

describe('window property helpers', () => {
  afterEach(() => {
    clearWindowProperty('__test_prop');
    clearWindowElectronAPI();
    clearWindowProfilePickerAPI();
  });

  describe('setWindowProperty / getWindowProperty / clearWindowProperty', () => {
    it('sets and gets a property on window', () => {
      setWindowProperty('__test_prop', { foo: 'bar' });
      expect(getWindowProperty<{ foo: string }>('__test_prop')).toEqual({ foo: 'bar' });
    });

    it('clears a property from window', () => {
      setWindowProperty('__test_prop', 'value');
      clearWindowProperty('__test_prop');
      expect(getWindowProperty('__test_prop')).toBeUndefined();
    });

    it('returns undefined for missing property', () => {
      expect(getWindowProperty('__nonexistent')).toBeUndefined();
    });
  });

  describe('setWindowElectronAPI / clearWindowElectronAPI', () => {
    it('sets and clears window.electronAPI', () => {
      const mockAPI = { sd: { list: jest.fn() } };
      setWindowElectronAPI(mockAPI);
      expect(getWindowProperty('electronAPI')).toBe(mockAPI);

      clearWindowElectronAPI();
      expect(getWindowProperty('electronAPI')).toBeUndefined();
    });
  });

  describe('setWindowProfilePickerAPI / clearWindowProfilePickerAPI', () => {
    it('sets and clears window.profilePickerAPI', () => {
      const mockAPI = { listProfiles: jest.fn() };
      setWindowProfilePickerAPI(mockAPI);
      expect(getWindowProperty('profilePickerAPI')).toBe(mockAPI);

      clearWindowProfilePickerAPI();
      expect(getWindowProperty('profilePickerAPI')).toBeUndefined();
    });
  });
});
