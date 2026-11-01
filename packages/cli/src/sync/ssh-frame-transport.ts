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
   * `ensureRemoteCliReady`'s cached/probed `RemoteInstallCache.nodePath`). When given, the
   * remote command invokes it explicitly instead of relying on the remote shell's own
   * shebang/PATH resolution, which may silently differ from the Node install that was
   * actually probed (and, if none existed, privately bootstrapped) on the remote.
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
    ...(options.remoteNodePath ? [options.remoteNodePath] : []),
    options.remoteNotecoveCommand ?? 'notecove',
    'sync-agent',
    '--root',
    options.remoteRoot,
    '--sd-id',
    options.sdId,
  ];
  if (options.remoteDbPath) remoteArgs.push('--db-path', options.remoteDbPath);
  if (options.remoteSecretFlag) remoteArgs.push(options.remoteSecretFlag);
  return remoteArgs.map(shellQuote).join(' ');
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
