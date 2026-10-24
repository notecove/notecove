/**
 * `notecove link --ssh` — bidirectional sync of one local storage directory with the
 * same SD on one or more remote hosts, each over its own ssh-spawned `notecove
 * sync-agent` process.
 *
 * Wires together the pieces built across Phase C: `setupSyncAgent` opens the local SD
 * and its watermark/identity db exactly as `notecove sync-agent` does, `RemoteLinkSession`
 * drives each remote's connection lifecycle (handshake, poll, heartbeat, reconnect), and
 * `connectSshFrameTransport` is the `connect` function it calls on start and after every
 * disconnect. Every inbound frame is handed to that remote's own `SyncAgentBridge`, and
 * whatever reply frames it produces are pushed back out via that remote's `session.send()`
 * — this file owns none of that protocol logic itself, only the plumbing between them.
 * On every poll tick, a synthetic `sync-request` is ALSO fed into that same bridge
 * directly (`RemoteLinkSession`'s `onPoll`), so our own new data gets offered to the
 * remote too — the remote's `sync-agent` is purely reactive and never sends a
 * `sync-request` back on its own, so without this, local's new data would never be
 * pushed to any remote.
 *
 * Multi-remote: `--ssh` is repeatable. Each occurrence gets its own `SyncAgentBridge`
 * (via `setup.createBridge()`) and its own `RemoteLinkSession` + SSH transport, so one
 * remote's connect failure, backoff, or malformed traffic can never affect another's —
 * `SyncAgentBridge` tracks a single peer's handshake state internally, so sharing one
 * bridge across remotes would let one remote's handshake stomp on another's. The local
 * SD/watermark/sent-offset state from a single `setupSyncAgent()` call is shared across
 * all of them, since `link_watermarks`/`link_sent_offsets` are keyed by
 * `(peer_instance_id, sd_id)` and already partition safely per remote.
 *
 * Before starting each remote's session, `ensureRemoteCliReady` fails fast for that host
 * (with a "run notecove install-cli first" message) if it has no usable notecove/Node.js,
 * unless `--remote-notecove-command` was given explicitly to bypass the check. A host
 * that fails this check is skipped (not started) rather than aborting every other remote.
 */

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import Database from 'better-sqlite3';
import { Command } from 'commander';
import type { Frame } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../sync/node-fs-adapter.js';
import { createProcessSdKeyResolutionIo } from '../sync/process-sd-key-resolution-io.js';
import { processExec } from '../sync/process-exec.js';
import { detectKeystoreProvider } from '../sync/keystore-providers.js';
import { setupSyncAgent } from '../sync/sync-agent-setup.js';
import { buildLinkStatusReport } from '../sync/link-status.js';
import { createSyncLinkLogger, type SyncLinkEvent } from '../sync/sync-link-event.js';
import { RemoteLinkSession, type RemoteLinkState } from '../sync/remote-link-session.js';
import { connectSshFrameTransport } from '../sync/ssh-frame-transport.js';
import { asSyncFrameHeader } from '../sync/sync-protocol.js';
import { ensureRemoteCliReady } from '../lib/remote-cli-provision.js';
import { parseSSHOpts } from './serve.js';

interface LinkCliOptions {
  ssh: string[];
  root: string;
  sdId: string;
  remoteRoot: string[];
  remoteSdId: string[];
  dbPath?: string;
  remoteDbPath: string[];
  sshCommand?: string;
  sshOpts?: string;
  remoteNotecoveCommand?: string;
  passphraseStdin?: boolean;
  recoveryKeyStdin?: boolean;
  status?: boolean;
}

export interface RemoteLinkTarget {
  sshHost: string;
  remoteRoot: string;
  remoteSdId: string;
  remoteDbPath: string | undefined;
}

function collect(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

function defaultDbPath(sdId: string): string {
  return path.join(os.homedir(), '.notecove', 'link', `${sdId}.sqlite`);
}

/**
 * Validates and pairs up the repeatable `--ssh`/`--remote-root`/`--remote-sd-id`/
 * `--remote-db-path` flags into one target per `--ssh` occurrence, positionally (the
 * Nth value of each repeated flag belongs to the Nth `--ssh`). `--remote-sd-id`/
 * `--remote-db-path` may be omitted entirely (defaulting per-remote), but if given at
 * all must be given once per `--ssh`.
 */
export function buildRemoteTargets(options: {
  ssh: string[];
  remoteRoot: string[];
  remoteSdId: string[];
  remoteDbPath: string[];
  localSdId: string;
}): RemoteLinkTarget[] {
  if (options.ssh.length === 0) {
    throw new Error('link: at least one --ssh <host> is required');
  }
  if (options.remoteRoot.length !== options.ssh.length) {
    throw new Error(
      `link: --remote-root given ${options.remoteRoot.length} time(s) but --ssh given ${options.ssh.length} time(s); provide exactly one --remote-root per --ssh`
    );
  }
  if (options.remoteSdId.length !== 0 && options.remoteSdId.length !== options.ssh.length) {
    throw new Error(
      `link: --remote-sd-id given ${options.remoteSdId.length} time(s) but --ssh given ${options.ssh.length} time(s); omit --remote-sd-id entirely or provide exactly one per --ssh`
    );
  }
  if (options.remoteDbPath.length !== 0 && options.remoteDbPath.length !== options.ssh.length) {
    throw new Error(
      `link: --remote-db-path given ${options.remoteDbPath.length} time(s) but --ssh given ${options.ssh.length} time(s); omit --remote-db-path entirely or provide exactly one per --ssh`
    );
  }

  return options.ssh.map((sshHost, i) => ({
    sshHost,
    remoteRoot: options.remoteRoot[i],
    remoteSdId: options.remoteSdId[i] ?? options.localSdId,
    remoteDbPath: options.remoteDbPath[i],
  }));
}

/**
 * Builds a `RemoteLinkSession` for one remote target, wiring its inbound frames to the
 * given bridge and the bridge's reply frames back out through the session.
 */
export function createRemoteLinkSession(
  target: RemoteLinkTarget,
  deps: {
    bridge: { handleFrame(frame: Frame): Promise<Frame[]> };
    connect: () => Promise<import('../sync/transport.js').Transport>;
    localInstanceId: string;
    localSdId: string;
    onStateChange?: (host: string, state: RemoteLinkState) => void;
    /** Structured heartbeat/reconnect events for this remote (C9 observability) — handshake/
     *  sync-batch/ack events are tagged and emitted at bridge-construction time instead (see
     *  `runLink`'s `createBridge(onEvent)` call), since this function never sees the bridge's
     *  own `onEvent` hook. */
    onEvent?: (host: string, event: SyncLinkEvent) => void;
  }
): RemoteLinkSession {
  // Shared by onMessage (frames that actually arrived from the remote) and onPoll (a
  // synthetic sync-request fed into our OWN bridge so it offers our own new data — see
  // RemoteLinkSession's doc comment on `onPoll`): whatever frames the bridge produces in
  // response go back out to the remote the same way either way.
  const forwardReplies = (replies: Frame[]): void => {
    for (const reply of replies) {
      // SyncAgentBridge.handleHandshake replies to ANY inbound handshake
      // unconditionally. The initial handshake is already sent directly at connect
      // time (localHandshake, below), so a handshake-type reply here is always a reply
      // TO that announcement — the bridge still needs to process it (to learn the
      // peer's instanceId/watermarks), but forwarding what it replies with would feed
      // straight back into the remote's own always-replies handshake handling and
      // ping-pong forever.
      if (asSyncFrameHeader(reply.header).type === 'handshake') continue;
      void session.send(reply).catch(() => undefined);
    }
  };

  const session = new RemoteLinkSession({
    connect: deps.connect,
    localHandshake: {
      header: {
        type: 'handshake',
        instanceId: deps.localInstanceId,
        sdIds: [deps.localSdId],
        watermarks: {},
      },
      payload: new Uint8Array(0),
    },
    sdIds: [deps.localSdId],
    onMessage: (message) => {
      void deps.bridge
        .handleFrame(message)
        .then(forwardReplies)
        .catch((err: unknown) => {
          process.stderr.write(
            `link[${target.sshHost}]: error handling frame: ${err instanceof Error ? err.message : String(err)}\n`
          );
        });
    },
    onPoll: (sdId) => {
      void deps.bridge
        .handleFrame({ header: { type: 'sync-request', sdId }, payload: new Uint8Array(0) })
        .then(forwardReplies)
        .catch((err: unknown) => {
          process.stderr.write(
            `link[${target.sshHost}]: error assembling outbound batch: ${err instanceof Error ? err.message : String(err)}\n`
          );
        });
    },
    onStateChange: (state) => {
      deps.onStateChange?.(target.sshHost, state);
      deps.onEvent?.(target.sshHost, {
        type: 'reconnect',
        state,
        attempt: session.getReconnectAttempt(),
      });
    },
    onHeartbeatSent: () => {
      deps.onEvent?.(target.sshHost, { type: 'heartbeat', direction: 'ping-sent' });
    },
  });
  return session;
}

export const linkCommand = new Command('link')
  .description(
    'Bidirectional sync of a storage directory with the same SD on one or more remote hosts, over ssh'
  )
  .option(
    '--ssh <host>',
    'ssh destination (e.g. user@host) running `notecove sync-agent`; repeatable for multiple remotes; required unless --status',
    collect,
    []
  )
  .requiredOption('--root <path>', 'Path to the local storage directory')
  .requiredOption('--sd-id <id>', "This storage directory's id")
  .option(
    '--remote-root <path>',
    'Path to the storage directory on the remote host; one per --ssh, in order; required unless --status',
    collect,
    []
  )
  .option(
    '--remote-sd-id <id>',
    'The SD id on a remote, if different from --sd-id; one per --ssh, in order',
    collect,
    []
  )
  .option(
    '--db-path <path>',
    'Local sqlite file for watermark/identity state (default: ~/.notecove/link/<sd-id>.sqlite)'
  )
  .option(
    '--remote-db-path <path>',
    "A remote sync-agent's --db-path, if its default location isn't writable there; one per --ssh, in order",
    collect,
    []
  )
  .option('--ssh-command <cmd>', "Override the local ssh binary/command (default: 'ssh')")
  .option('--ssh-opts <opts>', 'Extra SSH options (e.g. "-i ~/.ssh/mykey -p 2222")')
  .option(
    '--remote-notecove-command <cmd>',
    "Override the remote notecove binary/command (default: 'notecove'); applies to all remotes"
  )
  .option(
    '--passphrase-stdin',
    'Read the local SD passphrase from stdin (one line) before starting'
  )
  .option(
    '--recovery-key-stdin',
    'Read the local SD recovery key from stdin (one line) before starting'
  )
  .option(
    '--status',
    "Print this SD's key state and per-destination watermarks as JSON, then exit — never starts a session or connects to any remote"
  )
  .action(async (options: LinkCliOptions) => {
    await runLink(options);
  });

/**
 * `notecove link --status`: a read-only diagnostic snapshot (key state + per-destination
 * watermarks) for one SD, printed as JSON to stdout. Never connects to a remote and never
 * blocks on an interactive secret prompt (see `buildLinkStatusReport`'s non-interactive
 * key probe) — it's meant to be safe to run alongside an already-running `link` session.
 */
async function printLinkStatus(
  options: LinkCliOptions,
  dbPath: string,
  disk: NodeFileSystemAdapter,
  io: ReturnType<typeof createProcessSdKeyResolutionIo>,
  keystore: ReturnType<typeof detectKeystoreProvider>
): Promise<void> {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  try {
    const report = await buildLinkStatusReport({
      disk,
      root: options.root,
      sdId: options.sdId,
      db,
      secretOptions: {
        passphraseStdin: options.passphraseStdin,
        recoveryKeyStdin: options.recoveryKeyStdin,
      },
      io,
      keystore,
    });
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } finally {
    db.close();
  }
}

async function runLink(options: LinkCliOptions): Promise<void> {
  const dbPath = options.dbPath ?? defaultDbPath(options.sdId);
  const disk = new NodeFileSystemAdapter();
  const io = createProcessSdKeyResolutionIo();
  const keystore = detectKeystoreProvider(processExec);

  if (options.status) {
    await printLinkStatus(options, dbPath, disk, io, keystore);
    return;
  }

  let targets: RemoteLinkTarget[];
  try {
    targets = buildRemoteTargets({
      ssh: options.ssh,
      remoteRoot: options.remoteRoot,
      remoteSdId: options.remoteSdId,
      remoteDbPath: options.remoteDbPath,
      localSdId: options.sdId,
    });
  } catch (err) {
    process.stderr.write(`link: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }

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
  const { instanceId, db, createBridge } = setup;
  const logger = createSyncLinkLogger();
  const logEvent = (host: string, event: SyncLinkEvent): void => logger.log({ host, ...event });

  const sshArgs = parseSSHOpts(options.sshOpts);

  const sessions: RemoteLinkSession[] = [];
  await Promise.all(
    targets.map(async (target) => {
      let remoteNotecoveCommand = options.remoteNotecoveCommand;
      if (!remoteNotecoveCommand) {
        try {
          const ready = await ensureRemoteCliReady(target.sshHost, sshArgs);
          remoteNotecoveCommand = ready.cliPath;
        } catch (err) {
          process.stderr.write(
            `link[${target.sshHost}]: ${err instanceof Error ? err.message : String(err)}\n`
          );
          return;
        }
      }

      const session = createRemoteLinkSession(target, {
        bridge: createBridge((event) => logEvent(target.sshHost, event)),
        connect: () =>
          connectSshFrameTransport({
            host: target.sshHost,
            remoteRoot: target.remoteRoot,
            sdId: target.remoteSdId,
            remoteDbPath: target.remoteDbPath,
            sshArgs,
            sshCommand: options.sshCommand,
            remoteNotecoveCommand,
          }),
        localInstanceId: instanceId,
        localSdId: options.sdId,
        onEvent: logEvent,
      });
      sessions.push(session);
    })
  );

  if (sessions.length === 0) {
    process.stderr.write('link: no remotes could be started\n');
    db.close();
    process.exit(1);
  }

  for (const session of sessions) session.start();

  await new Promise<void>((resolve) => {
    const shutdown = (): void => {
      void Promise.all(sessions.map((session) => session.stop())).then(() => resolve());
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });

  db.close();
}
