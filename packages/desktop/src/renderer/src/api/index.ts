/**
 * Platform Detection for API Access
 *
 * Detects whether running in Electron environment.
 */

/**
 * Check if running in Electron environment
 */
export function isElectron(): boolean {
  return typeof window !== 'undefined' && typeof window.electronAPI !== 'undefined';
}

/**
 * Check if running in browser environment
 */
export function isBrowser(): boolean {
  return !isElectron();
}
