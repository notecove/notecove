/**
 * Shared loader for the native @notecove/mac-tabs addon.
 *
 * Centralizes the lazy require + cache so window-manager.ts,
 * window-state-manager.ts, and tabs/tab-switcher.ts don't each reimplement
 * (and drift on) the same loading logic.
 */

import type { MacTabsAddon } from '@notecove/mac-tabs';

let cachedMacTabsAddon: MacTabsAddon | null | undefined;

/**
 * Loads the native mac-tabs addon lazily (and only on macOS). Cached after the
 * first call; returns null if unavailable so tab-group/selection features
 * degrade to a no-op rather than throwing.
 *
 * Module-not-found is expected on non-macOS platforms (the addon has
 * `"os": ["darwin"]` in its package.json) and is swallowed silently. Any
 * other error — an ABI/NODE_MODULE_VERSION mismatch, a corrupted binary, a
 * thrown static initializer — is logged, since it indicates a real bug
 * rather than "not on this platform".
 */
export function getMacTabsAddon(): MacTabsAddon | null {
  // Checked on every call (cheap) rather than folded into the cache below, so
  // that caching the require() outcome can't accidentally "stick" a stale
  // non-darwin null result if platform is ever flipped at runtime (e.g. tests
  // that temporarily patch process.platform).
  if (process.platform !== 'darwin') return null;
  if (cachedMacTabsAddon !== undefined) return cachedMacTabsAddon;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedMacTabsAddon = require('@notecove/mac-tabs') as MacTabsAddon;
  } catch (error) {
    const code = (error as { code?: string } | undefined)?.code;
    if (code !== 'MODULE_NOT_FOUND') {
      console.error('[MacTabs] Failed to load native addon:', error);
    }
    cachedMacTabsAddon = null;
  }
  return cachedMacTabsAddon;
}
