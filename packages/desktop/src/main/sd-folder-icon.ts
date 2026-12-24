/**
 * SD Folder Icon
 *
 * Sets a custom NoteCove-branded icon on Storage Directory folders in the OS
 * file manager (Finder on macOS, Files on Linux/Windows).
 *
 * macOS: Uses a bundled Swift helper that calls NSWorkspace.setIcon.
 * Linux:  Uses `gio set metadata::custom-icon` (GNOME/Nautilus).
 * Windows: Writes a desktop.ini file with an IconResource entry.
 *
 * All failures are non-fatal — missing tools or icons are logged as warnings.
 */

// Not a top-level value import: see cli-server.ts's import-comment for why a top-level
// `import ... from 'electron'` crashes the packaged headless daemon at module load.
// setSDFolderIcon is only reachable via the GUI profile-creation flow, which the headless
// daemon never calls — `app` is required lazily below at its two call sites.
import { execFile } from 'child_process';
import * as fs from 'fs/promises';
import * as path from 'path';

/**
 * Sets the custom NoteCove icon on an SD folder.
 * Platform-aware and idempotent — safe to call multiple times.
 */
export async function setSDFolderIcon(sdPath: string): Promise<void> {
  const platform = process.platform;

  if (platform === 'darwin') {
    await setFolderIconMacOS(sdPath);
  } else if (platform === 'linux') {
    await setFolderIconLinux(sdPath);
  } else if (platform === 'win32') {
    await setFolderIconWindows(sdPath);
  }
}

async function setFolderIconMacOS(sdPath: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { app } = require('electron') as typeof import('electron');
  const appPath = app.getAppPath();
  const candidateBinPaths = [
    // Production (packaged): mac.extraResources lands in Contents/Resources/
    path.join(appPath, '..', 'set-folder-icon'),
    // Development: packages/desktop/bin/
    path.join(appPath, '..', '..', 'bin', 'set-folder-icon'),
    path.join(appPath, 'bin', 'set-folder-icon'),
  ];
  const candidateIconPaths = [
    path.join(appPath, '..', 'resources', 'sd-folder-icon.icns'),
    path.join(appPath, '..', '..', 'resources', 'sd-folder-icon.icns'),
    path.join(appPath, 'resources', 'sd-folder-icon.icns'),
  ];

  const binPath = await findFirstAccessible(candidateBinPaths);
  if (!binPath) {
    console.warn('[SD] set-folder-icon binary not found; skipping macOS folder icon');
    return;
  }

  const iconPath = await findFirstAccessible(candidateIconPaths);
  if (!iconPath) {
    console.warn('[SD] sd-folder-icon.icns not found; skipping macOS folder icon');
    return;
  }

  await new Promise<void>((resolve) => {
    execFile(binPath, [sdPath, iconPath], (err) => {
      if (err) console.warn(`[SD] set-folder-icon failed for ${sdPath}:`, err.message);
      resolve();
    });
  });
}

async function setFolderIconLinux(sdPath: string): Promise<void> {
  const iconPath = await findResourceFile('sd-folder-icon.png');
  if (!iconPath) {
    console.warn('[SD] sd-folder-icon.png not found; skipping Linux folder icon');
    return;
  }

  await new Promise<void>((resolve) => {
    execFile('gio', ['set', sdPath, 'metadata::custom-icon', `file://${iconPath}`], (err) => {
      if (err) console.warn('[SD] gio set failed (gio may not be installed):', err.message);
      resolve();
    });
  });
}

async function setFolderIconWindows(sdPath: string): Promise<void> {
  const iconPath = await findResourceFile('sd-folder-icon.ico');
  if (!iconPath) {
    console.warn('[SD] sd-folder-icon.ico not found; skipping Windows folder icon');
    return;
  }

  const desktopIniPath = path.join(sdPath, 'desktop.ini');
  const content = `[.ShellClassInfo]\r\nIconResource=${iconPath},0\r\n`;

  try {
    await fs.writeFile(desktopIniPath, content, 'utf8');
    await new Promise<void>((resolve) => {
      execFile('attrib', ['+s', '+h', desktopIniPath], () => {
        execFile('attrib', ['+s', sdPath], () => resolve());
      });
    });
  } catch (err) {
    console.warn('[SD] Windows folder icon setup failed:', err);
  }
}

async function findFirstAccessible(paths: string[]): Promise<string | null> {
  for (const p of paths) {
    try {
      await fs.access(p);
      return p;
    } catch {
      // try next
    }
  }
  return null;
}

async function findResourceFile(filename: string): Promise<string | null> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { app } = require('electron') as typeof import('electron');
  const appPath = app.getAppPath();
  return findFirstAccessible([
    path.join(appPath, '..', 'resources', filename),
    path.join(appPath, '..', '..', 'resources', filename),
    path.join(appPath, 'resources', filename),
  ]);
}
