/**
 * Headless daemon CLI entry point (GH #33).
 *
 * The real executable `bootstrap.ts` dynamically imports under `ELECTRON_RUN_AS_NODE=1` (see
 * `isHeadlessDaemon` in headless.ts) instead of `index.ts`'s GUI path. Parses argv into
 * `bootstrapHeadlessDaemon`'s options, resolves a persisted instanceId and the app version, starts
 * the daemon, and keeps the process alive until SIGINT/SIGTERM triggers a graceful shutdown.
 */

import { readFile, writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { formatHeadlessCliAuthInstructions } from '@notecove/shared/constants/paths';
import { bootstrapHeadlessDaemon } from './daemon-main';

export interface DaemonArgs {
  dataDir: string;
  instanceId: string | null;
  profileName: string | null;
}

/** Parses the headless daemon's argv (everything after the entry-script path). */
export function parseDaemonArgs(argv: string[]): DaemonArgs {
  let dataDir: string | null = null;
  let instanceId: string | null = null;
  let profileName: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--data-dir') dataDir = argv[++i] ?? null;
    else if (arg === '--instance-id') instanceId = argv[++i] ?? null;
    else if (arg === '--profile') profileName = argv[++i] ?? null;
  }

  if (!dataDir) {
    throw new Error('[Headless] --data-dir <path> is required');
  }

  return { dataDir, instanceId, profileName };
}

/** Loads the instanceId persisted at `<dataDir>/instance-id`, generating one on first run. */
async function loadOrCreateInstanceId(dataDir: string): Promise<string> {
  const path = join(dataDir, 'instance-id');
  try {
    const existing = (await readFile(path, 'utf-8')).trim();
    if (existing) return existing;
  } catch {
    // Not created yet.
  }
  const generated = randomBytes(16).toString('hex');
  await mkdir(dataDir, { recursive: true });
  await writeFile(path, generated, { mode: 0o600 });
  return generated;
}

const DESKTOP_PACKAGE_NAME = '@notecove/desktop';
const MAX_PACKAGE_JSON_SEARCH_DEPTH = 6;

/**
 * Walks up from `startDir` looking for the desktop package's own package.json. A fixed relative
 * offset doesn't work here: electron-vite bundles this file into dist-electron/main/chunks/ (three
 * levels below the package root) in production, but ts-jest/tsx run it unbundled from src/main/
 * (two levels below) in dev and tests.
 */
export async function loadVersion(startDir: string = __dirname): Promise<string> {
  let dir = startDir;
  for (let i = 0; i < MAX_PACKAGE_JSON_SEARCH_DEPTH; i++) {
    const pkgPath = join(dir, 'package.json');
    try {
      const pkg = JSON.parse(await readFile(pkgPath, 'utf-8')) as {
        name?: string;
        version?: string;
      };
      if (pkg.name === DESKTOP_PACKAGE_NAME && pkg.version) {
        return pkg.version;
      }
    } catch {
      // Not found at this level, or not readable/parseable — keep walking up.
    }
    const parent = join(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(
    `[Headless] Could not locate ${DESKTOP_PACKAGE_NAME}'s package.json walking up from ${startDir}`
  );
}

/**
 * The subset of `HeadlessDaemonHandle` this banner displays. Deliberately narrower than the
 * full handle — which also carries the live `authToken` secret — so this function's reachable
 * surface can never include it, even accidentally.
 */
export interface ReadyMessageInfo {
  profileId: string;
  profileName: string;
  socketPath: string;
  /** Must match wherever the daemon actually wrote the token file (see `authTokenPath`
   *  on `HeadlessDaemonHandle`) — never recompute this independently. */
  authTokenPath: string;
}

/**
 * Builds the daemon's ready banner. Never includes the raw auth token itself — only the path
 * to the token file on disk, so the CLI operator authorizes by pointing `--token-file` at it
 * rather than copy-pasting a secret out of a log line.
 */
export function formatReadyMessage(info: ReadyMessageInfo): string {
  return [
    `[Headless] Daemon ready: profile=${info.profileName} socket=${info.socketPath}`,
    ...formatHeadlessCliAuthInstructions(info.profileId, info.authTokenPath).map(
      (line) => `[Headless] ${line}`
    ),
  ].join('\n');
}

export async function main(): Promise<void> {
  const args = parseDaemonArgs(process.argv.slice(2));
  const instanceId = args.instanceId ?? (await loadOrCreateInstanceId(args.dataDir));
  const version = await loadVersion();

  const handle = await bootstrapHeadlessDaemon({
    dataDir: args.dataDir,
    version,
    instanceId,
    ...(args.profileName ? { profileName: args.profileName } : {}),
    isTTY: process.stdin.isTTY === true,
  });

  console.error(
    formatReadyMessage({
      profileId: handle.profileId,
      profileName: handle.profileName,
      socketPath: handle.socketPath,
      authTokenPath: handle.authTokenPath,
    })
  );

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.error(`[Headless] Received ${signal}, shutting down...`);
    handle
      .shutdown()
      .then(() => process.exit(0))
      .catch((err: unknown) => {
        console.error('[Headless] Error during shutdown:', err);
        process.exit(1);
      });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
