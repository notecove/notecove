import * as path from 'path';
import * as fs from 'fs';
import * as childProcess from 'child_process';
import { app } from 'electron';

/**
 * Resolve the path to the bundled NoteCoveMacShortcuts.app.
 *
 * Tries several candidate paths:
 * - Production (packaged): mac.extraResources lands in Contents/Resources/
 * - Development: packages/desktop/resources/NoteCoveMacShortcuts.app
 *
 * Returns the first accessible path, or null if not found.
 */
function getCompanionAppPath(): string | null {
  const appPath = app.getAppPath();
  const candidates = [
    path.join(appPath, '..', 'NoteCoveMacShortcuts.app'),
    path.join(appPath, '..', '..', 'resources', 'NoteCoveMacShortcuts.app'),
    path.join(appPath, 'resources', 'NoteCoveMacShortcuts.app'),
  ];
  for (const candidate of candidates) {
    const execPath = path.join(candidate, 'Contents', 'MacOS', 'NoteCoveMacShortcuts');
    try {
      fs.accessSync(execPath, fs.constants.X_OK);
      return candidate;
    } catch {
      // Not accessible — try next
    }
  }
  return null;
}

/**
 * Launch the NoteCoveMacShortcuts companion app if present.
 *
 * Uses `open` so macOS handles single-instance enforcement: if the companion
 * is already running with the same bundle ID, the second open is a no-op.
 * No-ops silently on non-macOS platforms or when the companion is not bundled.
 */
export function launchMacShortcutsCompanion(): void {
  if (process.platform !== 'darwin') return;
  // The VoiceOver audit script opts out: the companion steals focus and has no windows
  if (process.env['NOTECOVE_SKIP_MAC_SHORTCUTS_COMPANION'] === '1') return;

  const appPath = getCompanionAppPath();
  if (!appPath) {
    console.log('[MacShortcuts] Companion app not found; skipping launch');
    return;
  }

  const child = childProcess.spawn('open', [appPath], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  console.log(`[MacShortcuts] Launched companion from ${appPath}`);
}
