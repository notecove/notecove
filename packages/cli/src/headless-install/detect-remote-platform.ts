/**
 * Detects a remote host's platform/arch over SSH, via the same `uname -s`/`uname -m`
 * probe and normalization `remote-cli-provision.ts`'s `installRemoteCli` also uses.
 */
import { parseRemotePlatformArch } from '../lib/parse-remote-platform-arch.js';
import { lastLine, sshExec } from '../lib/remote-cli-provision.js';

export interface RemotePlatform {
  platform: 'darwin' | 'linux';
  arch: 'x64' | 'arm64';
}

export async function detectRemotePlatform(
  sshHost: string,
  extraSSHOpts: string[]
): Promise<RemotePlatform> {
  const unameS = lastLine(await sshExec(sshHost, extraSSHOpts, 'uname -s')).toLowerCase();
  const unameM = lastLine(await sshExec(sshHost, extraSSHOpts, 'uname -m'));
  // parseRemotePlatformArch already restricts `platform` to 'linux' | 'darwin', throwing
  // "Unsupported ..." otherwise.
  const { platform, arch } = parseRemotePlatformArch(unameS, unameM) as RemotePlatform;

  if (arch !== 'x64' && arch !== 'arm64') {
    // Unreachable given parseRemotePlatformArch's return type; cast to satisfy TypeScript.
    throw new Error(`Unsupported remote architecture: ${arch as string}`);
  }
  return { platform, arch };
}
