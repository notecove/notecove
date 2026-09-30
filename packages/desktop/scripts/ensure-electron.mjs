#!/usr/bin/env node
/**
 * Ensures the Electron binary is downloaded.
 *
 * Recent Electron releases no longer download their binary in a postinstall
 * script; the download happens lazily the first time `require('electron')`
 * is called. electron-vite (used by `pnpm dev`) reads electron's `path.txt`
 * directly without triggering that download, so a fresh install fails with
 * "Electron uninstall". Requiring the module here performs the download.
 *
 * Run by `postinstall` and `predev`; safe to re-run (no-op once downloaded).
 */

import { createRequire } from 'module';

const require = createRequire(import.meta.url);

try {
  require('electron');
} catch (err) {
  console.error('[ensure-electron] Failed to download the Electron binary:', err.message);
  process.exit(1);
}
