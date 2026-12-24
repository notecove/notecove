/**
 * Test utilities for renderer tests.
 *
 * - flushPromises(): Flushes the microtask queue (replaces setTimeout(resolve, 0))
 * - waitForCondition(): Polls a predicate until it returns true (replaces setTimeout(resolve, N))
 * - setWindowElectronAPI / clearWindowElectronAPI: Typed window.electronAPI injection
 * - setWindowProfilePickerAPI / clearWindowProfilePickerAPI: Typed window.profilePickerAPI injection
 * - setWindowProperty / clearWindowProperty: Generic typed window property injection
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

// =============================================================================
// Window Property Injection Helpers
// =============================================================================

// Typed accessor for window properties that aren't part of the standard Window type.
// Centralizes the `as unknown as Record<string, unknown>` cast in one place.
const windowRecord = window as unknown as Record<string, unknown>;

/**
 * Set a property on `window` in a type-safe way for tests.
 * Replaces `(window as unknown as Record<string, unknown>)['propName'] = value`.
 */
export function setWindowProperty<T>(key: string, value: T): void {
  windowRecord[key] = value;
}

/**
 * Delete a property from `window` for test cleanup.
 * Replaces `delete (window as unknown as Record<string, unknown>)['propName']`.
 */
export function clearWindowProperty(key: string): void {
  delete windowRecord[key];
}

/**
 * Get a property from `window`.
 * Replaces `(window as unknown as Record<string, unknown>)['propName']`.
 */
export function getWindowProperty<T>(key: string): T | undefined {
  return windowRecord[key] as T | undefined;
}

/**
 * Set `window.electronAPI` for renderer tests.
 */
export function setWindowElectronAPI<T>(api: T): void {
  setWindowProperty('electronAPI', api);
}

/**
 * Clear `window.electronAPI` after tests.
 */
export function clearWindowElectronAPI(): void {
  clearWindowProperty('electronAPI');
}

/**
 * Set `window.profilePickerAPI` for profile picker tests.
 */
export function setWindowProfilePickerAPI<T>(api: T): void {
  setWindowProperty('profilePickerAPI', api);
}

/**
 * Clear `window.profilePickerAPI` after tests.
 */
export function clearWindowProfilePickerAPI(): void {
  clearWindowProperty('profilePickerAPI');
}
