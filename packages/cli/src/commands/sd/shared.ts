import chalk from 'chalk';
import type { APIClient } from '../../client/api-client.js';

/** Find a storage directory by id, or by name (case-insensitive) when no id matches. */
export async function resolveSd(
  client: Pick<APIClient, 'listStorageDirs'>,
  ref: string
): Promise<{ id: string; name: string; path: string }> {
  const all = await client.listStorageDirs();
  const byId = all.find((s) => s.id === ref);
  if (byId) return byId;
  const wanted = ref.trim().toLowerCase();
  const byName = all.filter((s) => s.name.trim().toLowerCase() === wanted);
  if (byName.length === 1 && byName[0]) return byName[0];
  if (byName.length > 1) {
    throw new Error(`More than one storage directory is named "${ref}"; use its ID`);
  }
  throw new Error(`No storage directory with ID or name "${ref}"`);
}

/** True when a person can be prompted (stdin and stderr are TTYs). */
export function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stderr.isTTY);
}

/** Print an error and exit non-zero. */
export function fail(what: string, err: unknown): never {
  console.error(chalk.red(`${what}:`), err instanceof Error ? err.message : String(err));
  process.exit(1);
}

/**
 * Run `work` (a long encrypt/decrypt request) while polling the server for how many files it has
 * copied, reporting on stderr so stdout stays clean for the recovery key. On a TTY one line is
 * rewritten in place; otherwise a line is written whenever the count changes. Polling failures
 * are ignored: progress is a courtesy.
 */
export async function withConversionProgress<T>(
  client: Pick<APIClient, 'getConversionProgress'>,
  sdId: string,
  label: string,
  work: () => Promise<T>,
  options: { tty?: boolean; intervalMs?: number } = {}
): Promise<T> {
  const tty = options.tty ?? Boolean(process.stderr.isTTY);
  let last = -1;
  let printed = false;
  let polling = false;
  const poll = async (): Promise<void> => {
    if (polling) return;
    polling = true;
    try {
      const p = await client.getConversionProgress(sdId);
      if (p.active && p.filesCopied !== last) {
        last = p.filesCopied;
        const line = `${label}: ${p.filesCopied} ${p.filesCopied === 1 ? 'file' : 'files'} copied`;
        process.stderr.write(tty ? `\r${line}` : `${line}\n`);
        printed = true;
      }
    } catch {
      // progress is best-effort
    } finally {
      polling = false;
    }
  };
  const timer = setInterval(() => void poll(), options.intervalMs ?? 1000);
  try {
    return await work();
  } finally {
    clearInterval(timer);
    if (tty && printed) process.stderr.write('\n');
  }
}
