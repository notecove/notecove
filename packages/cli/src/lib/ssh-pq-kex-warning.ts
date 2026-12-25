import { execFile } from 'node:child_process';

const MIN_PQ_KEX_MAJOR = 9;
const MIN_PQ_KEX_MINOR = 9;

export interface OpenSshVersion {
  major: number;
  minor: number;
}

export type SshVersionExec = (
  command: string,
  args: string[]
) => Promise<{ stdout: string; stderr: string }>;

/**
 * Parses an OpenSSH version string such as `ssh -V`'s stderr output
 * (`OpenSSH_9.9p1, OpenSSL 3.2.1 30 Jan 2024`). Returns null for anything that doesn't
 * look like OpenSSH (e.g. a non-OpenSSH ssh client) — there's nothing to warn about then.
 */
export function parseOpenSshVersion(versionOutput: string): OpenSshVersion | null {
  const match = versionOutput.match(/OpenSSH_(\d+)\.(\d+)/);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]) };
}

/** True if `version` predates OpenSSH 9.9, the release that added the NIST-standardized
 * `mlkem768x25519-sha256` post-quantum key exchange. See
 * ADR/architecture/headless-disconnected-mode.md, "Post-Quantum Key Exchange (SSH
 * Transport)". */
export function isBelowPqKexVersion(version: OpenSshVersion): boolean {
  if (version.major !== MIN_PQ_KEX_MAJOR) return version.major < MIN_PQ_KEX_MAJOR;
  return version.minor < MIN_PQ_KEX_MINOR;
}

function execSshVersion(
  command: string,
  args: string[]
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(command, args, (err, stdout, stderr) => {
      if (err && !stdout && !stderr) {
        reject(err instanceof Error ? err : new Error('ssh -V failed'));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

/**
 * One-time, non-fatal advisory check of the local `ssh` binary's version. Returns a
 * one-line warning if it predates OpenSSH 9.9, or `undefined` if it's current enough,
 * unparseable, or the check itself failed (e.g. `ssh` isn't on PATH) — this check must
 * never be what blocks or crashes a command; an actual connection attempt will surface
 * a missing/broken `ssh` on its own.
 */
export async function checkSshPqKexWarning(
  sshCommand = 'ssh',
  exec: SshVersionExec = execSshVersion
): Promise<string | undefined> {
  let output: string;
  try {
    const result = await exec(sshCommand, ['-V']);
    // OpenSSH prints its version banner to stderr, not stdout.
    output = `${result.stdout}${result.stderr}`;
  } catch {
    return undefined;
  }
  const version = parseOpenSshVersion(output);
  if (!version || !isBelowPqKexVersion(version)) return undefined;
  return (
    `notecove: local ssh (OpenSSH ${version.major}.${version.minor}) predates OpenSSH 9.9, which added ` +
    `the NIST-standardized post-quantum key exchange mlkem768x25519-sha256. Your connection may fall ` +
    `back to the non-standard hybrid sntrup761x25519-sha512 (OpenSSH 9.0+) or, on an even older ssh, ` +
    `classical key exchange with no post-quantum protection. Consider upgrading OpenSSH.`
  );
}

/**
 * Runs `checkSshPqKexWarning` and, if it returns a warning, prints it to stderr once.
 * Intended to be called a single time at the startup of `notecove link --ssh` and
 * `notecove serve --ssh` — never per-connection or per-retry.
 */
export async function warnIfSshPredatesPqKex(sshCommand = 'ssh'): Promise<void> {
  const warning = await checkSshPqKexWarning(sshCommand);
  if (warning) process.stderr.write(`${warning}\n`);
}
