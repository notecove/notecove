/**
 * Profile Launcher
 *
 * Spawns a second independent Electron instance attached to a different profile,
 * leaving the current instance running. The spawned process is fully detached —
 * it survives the parent quitting and manages its own lifecycle.
 */

import { spawn } from 'child_process';
import { join } from 'path';
import { ProfileLock } from '@notecove/shared';
import { NodeFileSystemAdapter } from './storage/node-fs-adapter';

/**
 * Launch a new NoteCove instance for the given profile alongside the current one.
 *
 * The child process:
 * - Uses the same Electron binary as the current process
 * - Inherits process.argv args (minus any existing --profile-id) so it loads the
 *   correct main script in dev mode
 * - Has ELECTRON_RENDERER_URL cleared so it loads the renderer from the built dist
 *   rather than coupling to the current dev server's lifetime
 * - Is fully detached and unref'd — parent exit does not kill it
 */
export function launchProfileAlongside(profileId: string): void {
  // Strip any existing --profile-id arg and add the new one
  const args = process.argv
    .slice(1)
    .filter((arg) => !arg.startsWith('--profile-id='))
    .concat([`--profile-id=${profileId}`]);

  // Clear ELECTRON_RENDERER_URL so the child loads from dist files rather than
  // the dev server (which is tied to the current process's lifetime)
  const env: NodeJS.ProcessEnv = { ...process.env, ELECTRON_RENDERER_URL: '' };

  const child = spawn(process.execPath, args, {
    detached: true,
    stdio: 'ignore',
    env,
  });

  child.unref();
}

/**
 * Check whether a profile is currently locked by a live process.
 *
 * @param appDataDir - The Electron userData path (from app.getPath('userData'))
 * @param profileId - The ID of the profile to check
 * @returns true if the profile is locked by a live process, false otherwise
 */
export async function isProfileLocked(appDataDir: string, profileId: string): Promise<boolean> {
  const profileDataDir = join(appDataDir, 'profiles', profileId);
  const fs = new NodeFileSystemAdapter();
  const lock = new ProfileLock(fs);
  return lock.isLocked(profileDataDir);
}
