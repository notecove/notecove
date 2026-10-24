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
 *
 * Phase E (file-watch-triggered proactive push): `runLink` also watches our own local
 * SD's activity log directly (`watchActivityLog`) and calls `triggerPoll(sdId)` on every
 * session the moment it sees a change, instead of waiting for that session's own
 * (now backstop-only) poll tick. One watcher is shared across all sessions since they
 * all serve the same local `sdId`.
 */

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { Command } from 'commander';
import type { Frame, FileSystemAdapter } from '@notecove/shared';
import type { UnlockSecret } from '@notecove/shared/crypto/sd-key-material';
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
import { LinkWatermarkRepository } from '../sync/link-watermark-repository.js';
import { LinkSentOffsetRepository } from '../sync/link-sent-offset-repository.js';
import { getOrCreateInstanceId } from '../sync/sync-agent-identity.js';
import { SyncAgentBridge } from '../sync/sync-agent-bridge.js';
import { LocalFsTransport, openLocalFsSdPair } from '../sync/local-fs-transport.js';
import type { Transport } from '../sync/transport.js';
import { watchActivityLog } from '../sync/activity-log-watcher.js';
import { parseSSHOpts } from './serve.js';

interface LinkCliOptions {
  ssh: string[];
  root: string;
  sdId: string;
  remoteRoot: string[];
  remoteSdId: string[];
  dbPath?: string;
  remoteDbPath: string[];
  local: string[];
  localDbPath: string[];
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

export interface LocalLinkTarget {
  localPath: string;
  localDbPath: string | undefined;
}

function collect(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

function defaultDbPath(sdId: string): string {
  return path.join(os.homedir(), '.notecove', 'link', `${sdId}.sqlite`);
}

/**
 * Default identity/watermark db for a `--local <path>` target's own bridge. Unlike a
 * remote host (which owns its own `~/.notecove/link/<sd-id>.sqlite` default), a local
 * path has no separate process to own a default location, and the same `sdId` may
 * appear in multiple `--local` targets at once — so the path itself is folded into the
 * filename to keep targets from colliding on the same default db.
 */
function defaultLocalDbPath(sdId: string, localPath: string): string {
  const slug = createHash('sha256').update(localPath).digest('hex').slice(0, 16);
  return path.join(os.homedir(), '.notecove', 'link', `${sdId}-local-${slug}.sqlite`);
}

/**
 * Validates and pairs up the repeatable `--local`/`--local-db-path` flags into one
 * target per `--local` occurrence, positionally — mirrors `buildRemoteTargets`, minus
 * `--remote-sd-id`: a `--local` target is, by construction, a second physical copy of
 * the SAME SD (see `openLocalFsSdPair`'s doc comment), so there is no separate sdId to
 * configure.
 */
export function buildLocalTargets(options: {
  local: string[];
  localDbPath: string[];
}): LocalLinkTarget[] {
  if (options.localDbPath.length !== 0 && options.localDbPath.length !== options.local.length) {
    throw new Error(
      `link: --local-db-path given ${options.localDbPath.length} time(s) but --local given ${options.local.length} time(s); omit --local-db-path entirely or provide exactly one per --local`
    );
  }

  return options.local.map((localPath, i) => ({
    localPath,
    localDbPath: options.localDbPath[i],
  }));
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
    connect: () => Promise<Transport>;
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

/**
 * Builds the pair of bridges for one `--local <path>` target: `bridgeA` (our own root,
 * sharing `instanceId`/watermarks/sent-offsets with the rest of `notecove link`, exactly
 * like a `--ssh` target's `setup.createBridge()`) and `bridgeB` (the local path's OWN
 * identity, backed by its own dedicated sqlite db — mirroring how a real remote
 * `notecove sync-agent` process would persist its own identity, since there is no
 * separate process here to own one). `openLocalFsSdPair` resolves the already-unlocked
 * `secret` once more (cheap key-derivation reuse, not a re-prompt) so both sides share
 * one content key without decrypting through two independent registries.
 */
export async function setupLocalLinkTarget(
  target: LocalLinkTarget,
  deps: {
    disk: FileSystemAdapter;
    root: string;
    sdId: string;
    secret: UnlockSecret | null;
    localInstanceId: string;
    localDb: InstanceType<typeof Database>;
    onEvent: (host: string, event: SyncLinkEvent) => void;
  }
): Promise<{
  bridgeA: SyncAgentBridge;
  bridgeB: SyncAgentBridge;
  dbB: InstanceType<typeof Database>;
}> {
  const dbPath = target.localDbPath ?? defaultLocalDbPath(deps.sdId, target.localPath);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const dbB = new Database(dbPath);
  const instanceIdB = getOrCreateInstanceId(dbB);

  const { fsA, fsB } = await openLocalFsSdPair(deps.disk, deps.root, target.localPath, deps.secret);

  const bridgeA = new SyncAgentBridge({
    instanceId: deps.localInstanceId,
    sds: new Map([[deps.sdId, { root: deps.root, physicalFs: deps.disk, logicalFs: fsA }]]),
    watermarks: new LinkWatermarkRepository(deps.localDb),
    sentOffsets: new LinkSentOffsetRepository(deps.localDb),
    onEvent: (event) => deps.onEvent(target.localPath, event),
  });

  const bridgeB = new SyncAgentBridge({
    instanceId: instanceIdB,
    sds: new Map([[deps.sdId, { root: target.localPath, physicalFs: deps.disk, logicalFs: fsB }]]),
    watermarks: new LinkWatermarkRepository(dbB),
    sentOffsets: new LinkSentOffsetRepository(dbB),
  });

  return { bridgeA, bridgeB, dbB };
}

/**
 * Builds a `RemoteLinkSession` for one `--local <path>` target. Reuses
 * `createRemoteLinkSession` as-is (it only ever reads `target.sshHost` as a display
 * label, never actually sshes) with the local path standing in for that label.
 *
 * Unlike `connectSshFrameTransport`, `LocalFsTransport.createPair` has no real connect
 * step to retry — `connect()` instead creates a brand-new pair on every call (initial
 * start AND every reconnect, since `RemoteLinkSession.attemptConnect()` calls it fresh
 * each time: a `LocalFsTransport` pair is single-use once either side closes) and
 * re-wires the far side's reactive pump onto the new pair. `bridgeB`'s identity/db
 * persists across reconnects exactly like a real remote `sync-agent`'s would — only the
 * transport is rebuilt.
 */
export function createLocalLinkSession(
  target: LocalLinkTarget,
  deps: {
    bridgeA: { handleFrame(frame: Frame): Promise<Frame[]> };
    bridgeB: { handleFrame(frame: Frame): Promise<Frame[]> };
    root: string;
    localInstanceId: string;
    localSdId: string;
    onStateChange?: (host: string, state: RemoteLinkState) => void;
    onEvent?: (host: string, event: SyncLinkEvent) => void;
  }
): RemoteLinkSession {
  const label = target.localPath;

  const connect = (): Promise<Transport> => {
    const { a: transportA, b: transportB } = LocalFsTransport.createPair(
      { root: deps.root },
      { root: target.localPath }
    );
    // Mirrors `pumpFrames`'s reactive-stdio role for a real remote `sync-agent`
    // process: this local path has no separate process of its own, so this is its
    // in-process equivalent — react to inbound frames, never initiate. Side A's own
    // `RemoteLinkSession` sends a real wire-level `sync-request` to this side on every
    // poll tick (see its `pollTimer`), which is what pulls bridgeB's own new data back to
    // A. Since Phase E's fs-watch-triggered `triggerPoll` (wired in `runLink`) made that
    // poll a backstop rather than the primary trigger, this path now has backstop-only
    // latency for data written directly into `target.localPath` by anything other than
    // this same `notecove link` process round-tripping through A — a known gap (bridgeB
    // has no fs-watch of its own here, unlike a real `notecove sync-agent`'s
    // `attachProactivePush`) rather than something this comment should paper over.
    transportB.onMessage((message) => {
      void deps.bridgeB
        .handleFrame(message)
        .then((replies) => {
          for (const reply of replies) {
            void transportB.send(reply).catch(() => undefined);
          }
        })
        .catch((err: unknown) => {
          process.stderr.write(
            `link[${label}]: local far side error handling frame: ${err instanceof Error ? err.message : String(err)}\n`
          );
        });
    });
    return Promise.resolve(transportA);
  };

  return createRemoteLinkSession(
    {
      sshHost: label,
      remoteRoot: target.localPath,
      remoteSdId: deps.localSdId,
      remoteDbPath: undefined,
    },
    {
      bridge: deps.bridgeA,
      connect,
      localInstanceId: deps.localInstanceId,
      localSdId: deps.localSdId,
      onStateChange: deps.onStateChange,
      onEvent: deps.onEvent,
    }
  );
}

export const linkCommand = new Command('link')
  .description(
    'Bidirectional sync of a storage directory with the same SD on one or more remote hosts, over ssh'
  )
  .option(
    '--ssh <host>',
    'ssh destination (e.g. user@host) running `notecove sync-agent`; repeatable for multiple remotes; at least one --ssh or --local is required unless --status',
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
  .option(
    '--local <path>',
    'Path to a second local copy of the same storage directory to sync with (no network/ssh, same machine); repeatable; alternative/additional to --ssh',
    collect,
    []
  )
  .option(
    '--local-db-path <path>',
    "A --local target's own identity/watermark sqlite file (default: ~/.notecove/link/<sd-id>-local-<hash>.sqlite); one per --local, in order",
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
  let localTargets: LocalLinkTarget[];
  try {
    targets = buildRemoteTargets({
      ssh: options.ssh,
      remoteRoot: options.remoteRoot,
      remoteSdId: options.remoteSdId,
      remoteDbPath: options.remoteDbPath,
      localSdId: options.sdId,
    });
    localTargets = buildLocalTargets({
      local: options.local,
      localDbPath: options.localDbPath,
    });
  } catch (err) {
    process.stderr.write(`link: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }

  if (targets.length === 0 && localTargets.length === 0) {
    process.stderr.write('link: at least one --ssh <host> or --local <path> is required\n');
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
  const { instanceId, db, createBridge, secret } = setup;
  const logger = createSyncLinkLogger();
  const logEvent = (host: string, event: SyncLinkEvent): void => logger.log({ host, ...event });

  const sshArgs = parseSSHOpts(options.sshOpts);

  const sessions: RemoteLinkSession[] = [];
  const localDbs: InstanceType<typeof Database>[] = [];

  await Promise.all(
    localTargets.map(async (target) => {
      let localSetup;
      try {
        localSetup = await setupLocalLinkTarget(target, {
          disk,
          root: options.root,
          sdId: options.sdId,
          secret,
          localInstanceId: instanceId,
          localDb: db,
          onEvent: logEvent,
        });
      } catch (err) {
        process.stderr.write(
          `link[${target.localPath}]: ${err instanceof Error ? err.message : String(err)}\n`
        );
        return;
      }
      localDbs.push(localSetup.dbB);

      const session = createLocalLinkSession(target, {
        bridgeA: localSetup.bridgeA,
        bridgeB: localSetup.bridgeB,
        root: options.root,
        localInstanceId: instanceId,
        localSdId: options.sdId,
        onEvent: logEvent,
      });
      sessions.push(session);
    })
  );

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
    process.stderr.write('link: no targets could be started\n');
    db.close();
    for (const localDb of localDbs) localDb.close();
    process.exit(1);
  }

  for (const session of sessions) session.start();

  // Phase E: an fs-watch event on our own local SD immediately triggers every target's
  // poll instead of waiting for its (now backstop-only) pollIntervalMs — one shared
  // watcher on `options.root`, fanned out to every session, since they all serve the
  // same local sdId.
  const activityWatcher = watchActivityLog(path.join(options.root, 'activity'), () => {
    for (const session of sessions) session.triggerPoll(options.sdId);
  });

  await new Promise<void>((resolve) => {
    const shutdown = (): void => {
      activityWatcher.close();
      void Promise.all(sessions.map((session) => session.stop())).then(() => resolve());
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });

  db.close();
  for (const localDb of localDbs) localDb.close();
}
