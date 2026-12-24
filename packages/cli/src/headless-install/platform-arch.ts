/**
 * Canonical `{platform}-{arch}` key for a headless release target — the single
 * serialization used for cache directory names, manifest keys, and tarball filenames.
 * Introduced because `download-release.ts`, `build-release.ts`, and
 * `upload-headless-release.sh` each independently built (or, worse, reverse-parsed) this
 * same string.
 */
import type { RemotePlatform } from './detect-remote-platform.js';

export function platformArchKey(target: RemotePlatform): string {
  return `${target.platform}-${target.arch}`;
}
