/**
 * Platform Detection Utilities
 *
 * Provides functions to detect the runtime environment (Electron vs browser)
 * and determine which features are available.
 */

/**
 * True when running on macOS — safe to call in the renderer (does not use `process`).
 * Uses the User-Agent string, which Electron populates with the real OS info.
 */
export const IS_MAC =
  typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('mac os');

/**
 * Check if running in Electron environment
 */
export function isElectron(): boolean {
  return typeof window !== 'undefined' && typeof window.electronAPI !== 'undefined';
}

/**
 * Check if running in browser environment (connected via web server)
 */
export function isBrowser(): boolean {
  return !isElectron();
}

/**
 * Features that require Electron and are not available in browser mode.
 * These features need native OS dialogs or direct filesystem access.
 */
export const ELECTRON_ONLY_FEATURES = {
  /** Export notes to files (requires file save dialog) */
  export: true,
  /** Storage directory management (requires folder picker) */
  storageDirectoryManagement: true,
  /** Database settings (requires filesystem access) */
  databaseSettings: true,
  /** Recovery settings (requires database access) */
  recoverySettings: true,
  /** Profile switching (Electron app-level feature) */
  profileSwitching: true,
} as const;

/**
 * Check if a specific feature is available in the current environment.
 * Returns true if the feature is available, false if it's gated.
 */
export function isFeatureAvailable(feature: keyof typeof ELECTRON_ONLY_FEATURES): boolean {
  if (isElectron()) {
    return true; // All features available in Electron
  }
  // In browser, Electron-only features are not available
  return !ELECTRON_ONLY_FEATURES[feature];
}
