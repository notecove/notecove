/**
 * The `ssh-frame` `Transport`: spawns `ssh <host> notecove sync-agent ...` and wraps
 * the resulting child process in a {@link ProcessFrameTransport}, which speaks the
 * frame protocol over its stdio exactly as it would over a direct pipe.
 *
 * The remote command is built as a single, properly shell-quoted string (not passed
 * as separate `ssh` argv elements) because OpenSSH concatenates every argument after
 * the destination with a plain space and hands the result to the remote shell for
 * re-parsing — passing unquoted separate arguments would silently break on any
 * `--root` path containing a space or shell metacharacter.
 *
 * Encrypted remote SDs: the preferred, unattended-deployment path is the remote
 * having `NOTECOVE_SD_PASSPHRASE` set in its own environment (see
 * `process-sd-key-resolution-io.ts`), needing nothing from this transport. The
 * `remoteSecretStdinLine`/`remoteSecretFlag` options exist for the
 * `--passphrase-stdin`/`--recovery-key-stdin` path instead: that secret line is
 * written to the child's stdin immediately, before any frame traffic, satisfying
 * `sync-agent`'s stdin-ordering contract (one line consumed before frame decoding
 * begins).
 */

import { spawn } from 'node:child_process';
import { ProcessFrameTransport, type ChildProcessLike } from './process-frame-transport.js';
import type { Transport } from './transport';

export interface SshFrameTransportOptions {
  host: string;
  remoteRoot: string;
  sdId: string;
  remoteDbPath?: string;
  /** Extra args for the local `ssh` binary itself, e.g. `['-p', '2222', '-i', keyfile]`. */
  sshArgs?: string[];
  /** Overrides the local ssh binary/command. Defaults to `'ssh'`. */
  sshCommand?: string;
  /** Overrides the remote `notecove` binary/command. Defaults to `'notecove'`. */
  remoteNotecoveCommand?: string;
  /**
   * Absolute path to a specific, verified Node binary on the remote (from
   * `ensureRemoteCliReady`'s cached/probed `RemoteInstallCache.nodePath`). When given, it's
   * exported as NOTECOVE_NODE_BIN so the remote wrapper's own _nc_find_node() picks it up
   * instead of re-probing PATH/nvm/fnm, which may silently differ from the Node install that
   * was actually probed (and, if none existed, privately bootstrapped) on the remote. It is
   * NOT invoked directly (`<remoteNodePath> notecove ...`) — the wrapper is a bash script,
   * not something `node` can load as JS.
   */
  remoteNodePath?: string;
  remoteSecretFlag?: '--passphrase-stdin' | '--recovery-key-stdin';
  /** Written as a single stdin line immediately after spawning; see the module doc comment. */
  remoteSecretStdinLine?: string;
  /** Injectable for tests; defaults to `node:child_process`'s real `spawn`. */
  spawnFn?: (command: string, args: string[]) => ChildProcessLike;
}

function shellQuote(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

function buildRemoteCommand(options: SshFrameTransportOptions): string {
  const remoteArgs = [
    options.remoteNotecoveCommand ?? 'notecove',
    'sync-agent',
    '--root',
    options.remoteRoot,
    '--sd-id',
    options.sdId,
  ];
  if (options.remoteDbPath) remoteArgs.push('--db-path', options.remoteDbPath);
  if (options.remoteSecretFlag) remoteArgs.push(options.remoteSecretFlag);
  const quoted = remoteArgs.map(shellQuote).join(' ');

  if (!options.remoteNodePath) return quoted;

  // The remote `notecove` command is a bash wrapper (see scripts/bundle.mjs), not a
  // Node-loadable script, so it can't be invoked as `<remoteNodePath> notecove ...` —
  // that fails instantly with a shell-syntax error since `node` tries to parse bash as
  // JS. Pin the wrapper's own _nc_find_node() resolution via NOTECOVE_NODE_BIN instead,
  // which it checks before falling back to a PATH/nvm/fnm probe that a non-login SSH
  // session might resolve differently (or not at all) from what was actually verified.
  return `env ${shellQuote(`NOTECOVE_NODE_BIN=${options.remoteNodePath}`)} ${quoted}`;
}

export function buildSshArgs(options: SshFrameTransportOptions): string[] {
  return [...(options.sshArgs ?? []), options.host, buildRemoteCommand(options)];
}

export function connectSshFrameTransport(options: SshFrameTransportOptions): Promise<Transport> {
  const sshCommand = options.sshCommand ?? 'ssh';
  const spawnFn = options.spawnFn ?? ((command, args) => spawn(command, args, { stdio: 'pipe' }));

  const proc = spawnFn(sshCommand, buildSshArgs(options));

  if (options.remoteSecretStdinLine !== undefined) {
    proc.stdin.write(`${options.remoteSecretStdinLine}\n`);
  }

  return Promise.resolve(new ProcessFrameTransport(proc));
}
