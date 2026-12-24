/**
 * Shells out to `notecove-admin crdt-health --json` (gh#111 Phase 5) for this side's own
 * CRDT health report, to include in a confirmed-mismatch diagnostic bundle. `notecove-admin`
 * is a separate diagnostic-only package (see `packages/admin-cli`) invoked as an external
 * process -- matching this package's existing convention of treating a sibling CLI/binary
 * as an external process (see `verify-bundle.ts`'s `tar` invocation) -- and it may not be
 * installed or on PATH on a given host; that's never fatal to the diagnostic bundle itself,
 * so a failure here is captured as a descriptive JSON string result rather than thrown.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface CrdtHealthOptions {
  /** Executable name/path; override in tests, or if notecove-admin isn't bare-PATH-resolvable. */
  binary?: string;
  /** Set when the SD is encrypted: passed via NOTECOVE_SD_PASSPHRASE + --passphrase-stdin. */
  passphrase?: string;
}

/**
 * Returns `notecove-admin crdt-health --json <root>`'s stdout verbatim on success. The
 * command itself exits non-zero whenever it finds any ERROR-severity finding (the normal,
 * expected case for a confirmed verify mismatch) -- its JSON report on stdout is still what
 * we want, so that alone is not treated as a failure here. Only a genuine invocation failure
 * (binary missing, etc.) falls through to the `{ "error": ... }` JSON string fallback, so
 * the diagnostic bundle always gets a well-formed JSON string either way.
 */
export async function runCrdtHealth(
  root: string,
  options: CrdtHealthOptions = {}
): Promise<string> {
  const binary = options.binary ?? 'notecove-admin';
  const args = ['crdt-health', root, '--json'];
  const env = { ...process.env };
  if (options.passphrase !== undefined) {
    args.push('--passphrase-stdin');
    env.NOTECOVE_SD_PASSPHRASE = options.passphrase;
  }

  try {
    const { stdout } = await execFileAsync(binary, args, { env });
    return stdout;
  } catch (err) {
    const stdout = (err as { stdout?: string }).stdout;
    if (typeof stdout === 'string' && stdout.trim().length > 0) {
      return stdout;
    }
    const message = err instanceof Error ? err.message : String(err);
    return JSON.stringify({ error: `notecove-admin crdt-health failed: ${message}` });
  }
}
