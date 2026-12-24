/**
 * Guards a wire-supplied SD-relative path (gh#111 code review, Security Critical/High
 * findings) before it is ever joined onto a local root and used for a filesystem
 * read/write/mkdir. Every path on the wire protocol (`sync-protocol.ts`) is *documented*
 * as SD-relative, but nothing previously enforced that a peer's `sync-batch.files[].path`,
 * `sync-batch.dirs[]`, `diagnostic-request.paths[]`, or a manifest path later fed to
 * `writeVerifyBundle` actually was — a `..`-laden or absolute path from a malicious or
 * compromised peer could escape the SD root entirely (arbitrary file read/write/mkdir on
 * the receiving side).
 */

const WINDOWS_DRIVE_PATTERN = /^[A-Za-z]:/;

export class UnsafePathError extends Error {
  constructor(path: string) {
    super(`Path escapes SD root: "${path}"`);
  }
}

/**
 * Throws {@link UnsafePathError} unless `path` is a relative path with no `..` segment —
 * i.e. one that, joined onto any root, can only resolve to somewhere under that root.
 * Rejects a leading `/` or `\`, a Windows drive prefix (`C:`), and any `..` segment
 * (split on either separator, so a peer can't dodge the check with backslashes on a
 * platform that treats `/` as the primary separator). Does NOT normalize or rewrite the
 * path — callers still join it themselves; this only decides whether that join is safe.
 */
export function assertSafeSdRelativePath(path: string): void {
  if (path.startsWith('/') || path.startsWith('\\') || WINDOWS_DRIVE_PATTERN.test(path)) {
    throw new UnsafePathError(path);
  }
  for (const segment of path.split(/[/\\]/)) {
    if (segment === '..') {
      throw new UnsafePathError(path);
    }
  }
}
