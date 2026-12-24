/**
 * Normalizes `uname -s`/`uname -m` output into the `{ platform, arch }` shape used
 * across the remote-CLI/headless-release tooling.
 *
 * A standalone leaf module (no imports) so both `remote-cli-provision.ts` and
 * `headless-install/detect-remote-platform.ts` can depend on it without creating a
 * circular import between the two — `detect-remote-platform.ts` already imports
 * `sshExec`/`lastLine` from `remote-cli-provision.ts`, so the reverse import would
 * cycle. (This logic used to live in `remote-cli-provision.ts` as `nodeBootstrapTarget`,
 * back when it only served Node-runtime-bootstrap target resolution; it's unrelated to
 * that now that there's no remote Node dependency at all.)
 */
export function parseRemotePlatformArch(
  platformRaw: string,
  archRaw: string
): { platform: 'linux' | 'darwin'; arch: 'x64' | 'arm64' } {
  if (platformRaw !== 'linux' && platformRaw !== 'darwin') {
    throw new Error(`Unsupported remote platform: ${platformRaw}`);
  }
  const arch = archRaw === 'x86_64' ? 'x64' : archRaw === 'aarch64' ? 'arm64' : archRaw;
  if (arch !== 'x64' && arch !== 'arm64') {
    throw new Error(`Unsupported remote architecture: ${arch}`);
  }
  return { platform: platformRaw, arch };
}
