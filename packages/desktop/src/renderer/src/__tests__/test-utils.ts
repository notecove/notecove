/**
 * Test utilities for renderer tests.
 *
 * - flushPromises(): Flushes the microtask queue (replaces setTimeout(resolve, 0))
 * - waitForCondition(): Polls a predicate until it returns true (replaces setTimeout(resolve, N))
 */

/**
 * Flush the microtask/promise queue. Use this to replace zero-delay
 * `await new Promise(resolve => setTimeout(resolve, 0))` patterns.
 */
export function flushPromises(): Promise<void> {
  return new Promise((resolve) => process.nextTick(resolve));
}

export interface WaitForConditionOptions {
  /** Maximum time to wait in ms (default: 1000) */
  timeout?: number;
  /** Polling interval in ms (default: 5) */
  interval?: number;
}

/**
 * Wait until a predicate returns true, polling at a configurable interval.
 * Rejects with a timeout error if the predicate doesn't return true within the timeout.
 *
 * Use this to replace `await new Promise(resolve => setTimeout(resolve, N))`
 * patterns where the test is waiting for some observable condition.
 */
export function waitForCondition(
  predicate: () => boolean,
  options: WaitForConditionOptions = {}
): Promise<void> {
  const { timeout = 1000, interval = 5 } = options;

  return new Promise((resolve, reject) => {
    // Check immediately first
    if (predicate()) {
      resolve();
      return;
    }

    const startTime = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - startTime >= timeout) {
        clearInterval(timer);
        reject(new Error(`waitForCondition timed out after ${timeout}ms`));
      }
    }, interval);
  });
}
