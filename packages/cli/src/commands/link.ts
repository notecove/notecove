/**
 * `notecove link --ssh` — bidirectional sync of one local storage directory with the
 * same SD on a remote host, over an ssh-spawned `notecove sync-agent` process.
 *
 * Wires together the pieces built across Phase C: `setupSyncAgent` opens the local SD
 * and its watermark/identity db exactly as `notecove sync-agent` does, `RemoteLinkSession`
 * drives the connection lifecycle (handshake, poll, heartbeat, reconnect), and
 * `connectSshFrameTransport` is the `connect` function it calls on start and after every
 * disconnect. Every inbound frame is handed to the local `SyncAgentBridge`, and whatever
 * reply frames it produces are pushed back out via `session.send()` — this file owns none
 * of that protocol logic itself, only the plumbing between the two.
 *
 * Before starting the session, `ensureRemoteCliReady` fails fast (with a "run notecove
 * install-cli first" message) if the remote host has no usable notecove/Node.js, unless
 * `--remote-notecove-command` was given explicitly to bypass the check.
 */

import os from 'node:os';
import path from 'node:path';
import { Command } from 'commander';
import { NodeFileSystemAdapter } from '../sync/node-fs-adapter.js';
import { createProcessSdKeyResolutionIo } from '../sync/process-sd-key-resolution-io.js';
import { processExec } from '../sync/process-exec.js';
import { detectKeystoreProvider } from '../sync/keystore-providers.js';
import { setupSyncAgent } from '../sync/sync-agent-setup.js';
import { RemoteLinkSession } from '../sync/remote-link-session.js';
import { connectSshFrameTransport } from '../sync/ssh-frame-transport.js';
import { ensureRemoteCliReady } from '../lib/remote-cli-provision.js';
import { parseSSHOpts } from './serve.js';

interface LinkCliOptions {
  ssh: string;
  root: string;
  sdId: string;
  remoteRoot: string;
  remoteSdId?: string;
  dbPath?: string;
  remoteDbPath?: string;
  sshCommand?: string;
  sshOpts?: string;
  remoteNotecoveCommand?: string;
  passphraseStdin?: boolean;
  recoveryKeyStdin?: boolean;
}

function defaultDbPath(sdId: string): string {
  return path.join(os.homedir(), '.notecove', 'link', `${sdId}.sqlite`);
}

export const linkCommand = new Command('link')
  .description(
    'Bidirectional sync of a storage directory with the same SD on a remote host, over ssh'
  )
  .requiredOption('--ssh <host>', 'ssh destination (e.g. user@host) running `notecove sync-agent`')
  .requiredOption('--root <path>', 'Path to the local storage directory')
  .requiredOption('--sd-id <id>', "This storage directory's id")
  .requiredOption('--remote-root <path>', 'Path to the storage directory on the remote host')
  .option('--remote-sd-id <id>', 'The SD id on the remote side, if different from --sd-id')
  .option(
    '--db-path <path>',
    'Local sqlite file for watermark/identity state (default: ~/.notecove/link/<sd-id>.sqlite)'
  )
  .option(
    '--remote-db-path <path>',
    "The remote sync-agent's --db-path, if its default location isn't writable there"
  )
  .option('--ssh-command <cmd>', "Override the local ssh binary/command (default: 'ssh')")
  .option('--ssh-opts <opts>', 'Extra SSH options (e.g. "-i ~/.ssh/mykey -p 2222")')
  .option(
    '--remote-notecove-command <cmd>',
    "Override the remote notecove binary/command (default: 'notecove')"
  )
  .option(
    '--passphrase-stdin',
    'Read the local SD passphrase from stdin (one line) before starting'
  )
  .option(
    '--recovery-key-stdin',
    'Read the local SD recovery key from stdin (one line) before starting'
  )
  .action(async (options: LinkCliOptions) => {
    await runLink(options);
  });

async function runLink(options: LinkCliOptions): Promise<void> {
  const dbPath = options.dbPath ?? defaultDbPath(options.sdId);
  const disk = new NodeFileSystemAdapter();
  const io = createProcessSdKeyResolutionIo();
  const keystore = detectKeystoreProvider(processExec);

  let setup;
  try {
    setup = await setupSyncAgent({
      root: options.root,
      sdId: options.sdId,
      dbPath,
      secretOptions: {
        passphraseStdin: options.passphraseStdin,
        recoveryKeyStdin: options.recoveryKeyStdin,
      },
      io,
      keystore,
      disk,
    });
  } catch (err) {
    process.stderr.write(`link: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
  const { bridge, instanceId, db } = setup;

  const remoteSdId = options.remoteSdId ?? options.sdId;
  const sshArgs = parseSSHOpts(options.sshOpts);

  let remoteNotecoveCommand = options.remoteNotecoveCommand;
  if (!remoteNotecoveCommand) {
    try {
      const ready = await ensureRemoteCliReady(options.ssh, sshArgs);
      remoteNotecoveCommand = ready.cliPath;
    } catch (err) {
      process.stderr.write(`link: ${err instanceof Error ? err.message : String(err)}\n`);
      db.close();
      process.exit(1);
    }
  }

  const session = new RemoteLinkSession({
    connect: () =>
      connectSshFrameTransport({
        host: options.ssh,
        remoteRoot: options.remoteRoot,
        sdId: remoteSdId,
        remoteDbPath: options.remoteDbPath,
        sshArgs,
        sshCommand: options.sshCommand,
        remoteNotecoveCommand,
      }),
    localHandshake: {
      header: { type: 'handshake', instanceId, sdIds: [options.sdId], watermarks: {} },
      payload: new Uint8Array(0),
    },
    sdIds: [options.sdId],
    onMessage: (message) => {
      void bridge.handleFrame(message).then((replies) => {
        for (const reply of replies) {
          void session.send(reply).catch(() => undefined);
        }
      });
    },
    onStateChange: (state) => {
      process.stderr.write(`link: ${state}\n`);
    },
  });

  session.start();

  await new Promise<void>((resolve) => {
    const shutdown = (): void => {
      void session.stop().then(resolve);
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });

  db.close();
}
