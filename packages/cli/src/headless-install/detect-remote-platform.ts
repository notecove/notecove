/**
 * Detects a remote host's platform/arch over SSH, reusing the same `uname -s`/`uname
 * -m` probe and normalization already used for Node bootstrap target resolution in
 * `remote-cli-provision.ts` — not reimplemented here.
 */
import { lastLine, nodeBootstrapTarget, sshExec } from '../lib/remote-cli-provision.js';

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
  // nodeBootstrapTarget already restricts `platform` to 'linux' | 'darwin', throwing
  // "Unsupported ..." otherwise.
  const { platform, arch } = nodeBootstrapTarget(unameS, unameM) as RemotePlatform;

  if (arch !== 'x64' && arch !== 'arm64') {
    // Unreachable given nodeBootstrapTarget's return type; cast to satisfy TypeScript.
    throw new Error(`Unsupported remote architecture: ${arch as string}`);
  }
  return { platform, arch };
}
