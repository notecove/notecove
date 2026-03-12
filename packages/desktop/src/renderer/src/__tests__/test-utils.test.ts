import { flushPromises, waitForCondition } from './test-utils';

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
