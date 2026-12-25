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
import {
  createProcessSdKeyResolutionIo,
  processExec,
  detectKeystoreProvider,
  type SdKeyResolutionIo,
  type KeystoreProvider,
  type SdSecretOptions,
} from '@notecove/shared';
import { parseDuration } from '../utils/duration.js';
import { NodeFileSystemAdapter } from '../sync/node-fs-adapter.js';
import { setupSyncAgent } from '../sync/sync-agent-setup.js';
import { buildLinkStatusReport } from '../sync/link-status.js';
import {
  makeDiagnosticResponder,
  type SdDiagnosticSnapshot,
} from '../sync/diagnostic-responder.js';
import { DiagnosticRequestCorrelator } from '../sync/diagnostic-request-correlator.js';
import { handleConfirmedMismatch } from '../sync/diagnostic-bundle-trigger.js';
import { sendDesktopNotification } from '../sync/desktop-notifier.js';
import { readPhysicalFile } from '../sync/sd-direct-access.js';
import { createSyncLinkLogger, type SyncLinkEvent } from '../sync/sync-link-event.js';
import { RemoteLinkSession, type RemoteLinkState } from '../sync/remote-link-session.js';
import { connectSshFrameTransport } from '../sync/ssh-frame-transport.js';
import {
  asSyncFrameHeader,
  SUPPORTED_CAPABILITIES,
  type VerifyResponseHeader,
  type DiagnosticResponseHeader,
} from '../sync/sync-protocol.js';
import { buildSdManifest, type ManifestDiff, type SdManifest } from '../sync/sd-manifest.js';
import { VerifyMonitor } from '../sync/verify-monitor.js';
import { ensureRemoteCliReady } from '../lib/remote-cli-provision.js';
import { LinkWatermarkRepository } from '../sync/link-watermark-repository.js';
import { LinkSentOffsetRepository } from '../sync/link-sent-offset-repository.js';
import { getOrCreateInstanceId } from '../sync/sync-agent-identity.js';
import { SyncAgentBridge } from '../sync/sync-agent-bridge.js';
import {
  LocalFsTransport,
  openLocalFsSdPair,
  defaultCheckAlive,
} from '../sync/local-fs-transport.js';
import type { Transport } from '../sync/transport.js';
import { watchActivityLog } from '../sync/activity-log-watcher.js';
import {
  loadLinkConfigFile,
  type LinkConfigSdEntry,
  type LinkConfigFile,
} from '../sync/link-config.js';
import { parseSSHOpts } from './serve.js';
import { warnIfSshPredatesPqKex } from '../lib/ssh-pq-kex-warning.js';

interface LinkCliOptions {
  ssh: string[];
  root?: string;
  sdId?: string;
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
  config?: string;
  verifyInterval?: string;
  verifyHash?: boolean;
  verifyBundleDir?: string;
  verifyNotify?: boolean;
}

/**
 * gh#112: `--verify-notify` is only meaningful alongside `--verify-interval` (there's
 * nothing to notify about without periodic verification running) — fail fast rather than
 * silently accepting a flag that would never do anything, mirroring `buildRemoteTargets`/
 * `buildLocalTargets`'s existing pattern of small, pure, directly-testable CLI validators
 * that `runLink` wraps in its usual stderr+exit(1) convention.
 */
export function validateVerifyNotifyOption(options: {
  verifyNotify?: boolean;
  verifyIntervalMs?: number;
}): void {
  if (options.verifyNotify && options.verifyIntervalMs === undefined) {
    throw new Error('link: --verify-notify requires --verify-interval to be given');
  }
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
 * Wraps a `logEvent(host, event)` callback so the first `ack`/`received` event seen for a
 * given host — confirming that target has fully processed everything we've offered it so
 * far, i.e. it's caught up — also announces "initial sync complete" for that host: once
 * as a new `SyncLinkEvent` (through `logEvent` itself, so it reaches the structured
 * logger too) and once as a plain, obvious line via `writeLine` (default
 * `process.stderr.write`), consistent with this file's existing free-text
 * `link[${host}]: ...` convention.
 *
 * Tracked once per (sdId, host) pair for the process's lifetime, not per connection/
 * reconnect — a transient disconnect/reconnect isn't a new initial sync and shouldn't
 * re-announce it. Keyed by the ack event's own `sdId` rather than just `host`, so this
 * stays correct even under `--config`, where a single process can run several SD entries
 * (each with its own `logEvent`, but a host string could in principle repeat across them).
 */
export function announceInitialSyncOnFirstAck(
  logEvent: (host: string, event: SyncLinkEvent) => void,
  writeLine: (line: string) => void = (line) => process.stderr.write(line)
): (host: string, event: SyncLinkEvent) => void {
  const announced = new Set<string>();
  return (host, event) => {
    logEvent(host, event);
    if (event.type !== 'ack' || event.direction !== 'received') {
      return;
    }
    const key = `${event.sdId}:${host}`;
    if (announced.has(key)) {
      return;
    }
    announced.add(key);
    logEvent(host, { type: 'initial-sync-complete', sdId: event.sdId });
    writeLine(`link[${host}]: initial sync complete — ${event.sdId} is ready to attach to\n`);
  };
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
    /** gh#111 Phase 4: opt-in `--verify-interval` quiescence checking. `disk`/`root` must
     *  be given together with `verifyIntervalMs` — they're how this side's own manifest
     *  gets built for the diff. Omit `verifyIntervalMs` to disable the feature entirely
     *  (the default). */
    disk?: FileSystemAdapter;
    root?: string;
    verifyIntervalMs?: number;
    verifyHash?: boolean;
    /** gh#111 Phase 5: directory to write a diagnostic bundle into on a CONFIRMED verify
     *  mismatch. Requires `localDiagnostics` (and, like `verifyIntervalMs`, `disk`/`root`)
     *  — omit to disable bundle export entirely (the default). */
    verifyBundleDir?: string;
    /** gh#112: fires a desktop notification on a CONFIRMED verify mismatch, alongside (and
     *  independent of) bundle export — omit to disable (the default). */
    verifyNotify?: boolean;
    /** This side's own watermarks + crdt-health for the bundle, e.g.
     *  `makeDiagnosticResponder({...})`. */
    localDiagnostics?: (sdId: string) => Promise<SdDiagnosticSnapshot>;
    /** Test-only seam: overrides `VerifyMonitor`'s post-mismatch recheck delay so a test
     *  can drive a full verify→recheck→confirm cycle with real timers instead of fake
     *  ones. Not exposed via any CLI flag. */
    recheckDelayMs?: number;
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

  // Populated just below, after `session` exists (its `sendVerifyRequest` closes over
  // `session.triggerVerify`) — referenced here only inside callbacks that fire later, never
  // during `new RemoteLinkSession(...)` itself, so the forward reference is safe (same
  // pattern `forwardReplies`/`session` already use).
  let verifyMonitor: VerifyMonitor | null = null;

  // gh#111 Phase 5: correlates this side's own `diagnostic-request`/`diagnostic-response`
  // round trip, independent of (and alongside) the verify-response interception above.
  const diagnosticCorrelator = new DiagnosticRequestCorrelator(
    (frame) => void session.send(frame).catch(() => undefined),
    deps.localSdId
  );

  const emitVerifyEvent = (
    classification: 'transient' | 'confirmed',
    diff: { added: string[]; removed: string[]; changed: string[] }
  ): void => {
    deps.onEvent?.(target.sshHost, {
      type: 'verify',
      sdId: deps.localSdId,
      classification,
      added: diff.added.length,
      removed: diff.removed.length,
      changed: diff.changed.length,
    });
  };

  const session = new RemoteLinkSession({
    connect: deps.connect,
    localHandshake: {
      header: {
        type: 'handshake',
        instanceId: deps.localInstanceId,
        sdIds: [deps.localSdId],
        watermarks: {},
        capabilities: [...SUPPORTED_CAPABILITIES],
      },
      payload: new Uint8Array(0),
    },
    sdIds: [deps.localSdId],
    onMessage: (message) => {
      // gh#111 Phase 4: a verify-response answers this monitor's own request/recheck
      // directly — it was never meant for `deps.bridge` (Phase 3's handler for this
      // frame type is a no-op), so it's intercepted here instead of forwarded.
      if (asSyncFrameHeader(message.header).type === 'verify-response') {
        const header = message.header as VerifyResponseHeader;
        void verifyMonitor
          ?.handleResponse({ files: header.files, dirs: header.dirs })
          .catch((err: unknown) => {
            process.stderr.write(
              `link[${target.sshHost}]: error handling verify-response: ${err instanceof Error ? err.message : String(err)}\n`
            );
          });
        return;
      }
      // gh#111 Phase 5: a diagnostic-response answers `diagnosticCorrelator`'s own
      // request directly — like verify-response, Phase 3's bridge handler for this
      // frame type is a no-op, so it's intercepted here instead of forwarded.
      if (asSyncFrameHeader(message.header).type === 'diagnostic-response') {
        diagnosticCorrelator.handleResponse(
          message.header as DiagnosticResponseHeader,
          message.payload
        );
        return;
      }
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
    onVerifyTick: () => {
      verifyMonitor?.noteSent();
    },
    verifyIntervalMs: deps.verifyIntervalMs,
    verifyHash: deps.verifyHash,
    onStateChange: (state) => {
      // gh#111 code review (Concurrency finding): a dropped connection must not leave
      // the OLD connection's in-flight verify/diagnostic state bleeding into the next
      // one -- `session.start()`'s reconnect logic sends a fresh handshake/poll cycle
      // regardless, but without this, a stale `firstMismatch`/`recheckTimer` or a
      // diagnostic-request promise left pending from before the drop could still fire
      // against (or never resolve for) the new connection.
      if (state === 'reconnecting' || state === 'stopped') {
        verifyMonitor?.stop();
        diagnosticCorrelator.cancel('connection closed');
      }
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

  if (deps.verifyIntervalMs !== undefined) {
    if (!deps.disk || !deps.root) {
      throw new Error('link: verifyIntervalMs requires disk and root to be provided');
    }
    const disk = deps.disk;
    const root = deps.root;

    let onConfirmedBundleExport:
      ((diff: ManifestDiff, local: SdManifest, remote: SdManifest) => void) | null = null;
    if (deps.verifyBundleDir !== undefined) {
      if (!deps.localDiagnostics) {
        throw new Error('link: verifyBundleDir requires localDiagnostics to be provided');
      }
      const verifyBundleDir = deps.verifyBundleDir;
      const localDiagnostics = deps.localDiagnostics;
      onConfirmedBundleExport = handleConfirmedMismatch({
        sdId: deps.localSdId,
        verifyBundleDir,
        localDiagnostics,
        sendDiagnosticRequest: (paths) => diagnosticCorrelator.request(paths),
        readLocalFile: (p) => readPhysicalFile(disk, disk.joinPath(root, p)),
        onError: (err: unknown) => {
          process.stderr.write(
            `link[${target.sshHost}]: error exporting diagnostic bundle: ${err instanceof Error ? err.message : String(err)}\n`
          );
        },
      });
    }

    let onConfirmedNotify: ((diff: ManifestDiff) => void) | null = null;
    if (deps.verifyNotify) {
      const sdId = deps.localSdId;
      onConfirmedNotify = (diff) => {
        void sendDesktopNotification({
          title: `notecove link: verify mismatch (${sdId})`,
          message: `${diff.added.length} added, ${diff.removed.length} removed, ${diff.changed.length} changed`,
        }).catch((err: unknown) => {
          process.stderr.write(
            `link[${target.sshHost}]: error sending desktop notification: ${err instanceof Error ? err.message : String(err)}\n`
          );
        });
      };
    }

    verifyMonitor = new VerifyMonitor({
      sdId: deps.localSdId,
      sendVerifyRequest: (sdId) => session.triggerVerify(sdId),
      buildLocalManifest: () => buildSdManifest(disk, root, { hash: deps.verifyHash }),
      onTransient: (diff) => emitVerifyEvent('transient', diff),
      onConfirmed: (diff, local, remote) => {
        emitVerifyEvent('confirmed', diff);
        onConfirmedBundleExport?.(diff, local, remote);
        onConfirmedNotify?.(diff);
      },
      recheckDelayMs: deps.recheckDelayMs,
    });
  }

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
    /** gh#111 Phase 5: lets `bridgeB` — the `--local` target's own simulated-remote
     *  identity — answer a `diagnostic-request` sent to it (mirrors `sync-agent.ts`'s
     *  own `onDiagnosticRequest` wiring for a real `--ssh` remote). No raw passphrase is
     *  available for this side's own independent key probe, so it always probes with
     *  `secretOptions: {}` — an accepted limitation, same as `sync-agent.ts` lacks
     *  nothing here since it already has its own real secret. Omit `io` to leave
     *  `bridgeB` unable to answer one (the default — matches today's behavior; existing
     *  callers/tests that don't exercise Phase 5 need not supply it). */
    io?: SdKeyResolutionIo;
    keystore?: KeystoreProvider | null;
  }
): Promise<{
  bridgeA: SyncAgentBridge;
  bridgeB: SyncAgentBridge;
  dbB: InstanceType<typeof Database>;
}> {
  const dbPath = target.localDbPath ?? defaultLocalDbPath(deps.sdId, target.localPath);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  // A dbB left over from an earlier successful sync carries this path's persisted
  // identity plus (in bridgeA's sentOffsets, keyed by that identity) a record of every
  // byte already confirmed delivered to it. If `target.localPath` was deleted and
  // recreated since then — e.g. a scratch/test target directory, or a real remote
  // whose storage was wiped and rebuilt from empty — that ledger survives even though
  // the content it describes does not: `assembleOutboundBatch` sees `stat.size <=
  // alreadySent` for every real file and silently offers nothing, leaving the target
  // looking "caught up" while actually missing everything. `SD_ID` is one of the first
  // things a real sync writes and is never deleted on its own, so its absence on an
  // already-used dbB is a reliable "wiped since last sync" signal — discard the stale
  // identity/ledger and let this path start fresh rather than trust it.
  if (fs.existsSync(dbPath) && !fs.existsSync(path.join(target.localPath, 'SD_ID'))) {
    fs.rmSync(dbPath);
  }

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
    onDiagnosticRequest: deps.io
      ? makeDiagnosticResponder({
          disk: deps.disk,
          root: target.localPath,
          db: dbB,
          secretOptions: {},
          io: deps.io,
          keystore: deps.keystore,
        })
      : undefined,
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
    /** gh#111 Phase 4: opt-in `--verify-interval` quiescence checking, threaded straight
     *  through to `createRemoteLinkSession` — see its own doc comment on these fields. */
    disk?: FileSystemAdapter;
    verifyIntervalMs?: number;
    verifyHash?: boolean;
    /** gh#111 Phase 5: opt-in diagnostic-bundle export on a CONFIRMED mismatch, threaded
     *  straight through to `createRemoteLinkSession` — see its own doc comment. */
    verifyBundleDir?: string;
    /** gh#112: opt-in desktop notification on a CONFIRMED mismatch, threaded straight
     *  through to `createRemoteLinkSession` — see its own doc comment. */
    verifyNotify?: boolean;
    localDiagnostics?: (sdId: string) => Promise<SdDiagnosticSnapshot>;
  }
): RemoteLinkSession {
  const label = target.localPath;

  const connect = async (): Promise<Transport> => {
    // `LocalFsTransport.createPair` is just two plain objects — pairing itself can
    // never fail, so a reconnect attempt against a still-missing `target.localPath`
    // would otherwise always "succeed" and flip this session straight back to
    // `'connected'`, masking the outage until the very next `send()` on either side
    // fails. Check the peer root's liveness up front instead, so a still-unreachable
    // target keeps this session in `'reconnecting'` (via the caller's backoff) rather
    // than bouncing through a falsely-`'connected'` state.
    //
    // This duplicates no one: `LocalFsTransport.send()`'s own liveness check (see its
    // doc comment's "Layering note") only ever stats the *sender's* root, which for an
    // A→B send is `deps.root` (A, the reliable side) — it can never see `target.localPath`
    // (B) going away. This call is what actually covers that direction.
    const alive = await defaultCheckAlive(target.localPath);
    if (!alive) {
      throw new Error(
        `local-fs destination unreadable: ${target.localPath} (unmounted or removed?)`
      );
    }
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
      // Checked *before* handing off to `bridgeB.handleFrame`, not just relying on
      // `transportB.send()`'s own check when replying: `applyFileChunk` (inside a
      // `sync-batch`'s handling) calls `fs.mkdir` on a missing parent directory, which
      // would otherwise silently *recreate* `target.localPath` from scratch on the next
      // retried write — resurrecting an empty directory in place of the real
      // unmounted/removed destination and masking the outage instead of surfacing it.
      // Same reason as `connect()`'s check above: `transportB.send()`'s own liveness
      // check (reached only when replying, not here) can't substitute for this one —
      // this path calls `bridgeB.handleFrame` directly, never through `transportB.send()`.
      void defaultCheckAlive(target.localPath)
        .then((alive) => {
          if (!alive) {
            throw new Error(
              `local-fs destination unreadable: ${target.localPath} (unmounted or removed?)`
            );
          }
          return deps.bridgeB.handleFrame(message);
        })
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
      disk: deps.disk,
      root: deps.root,
      verifyIntervalMs: deps.verifyIntervalMs,
      verifyHash: deps.verifyHash,
      verifyBundleDir: deps.verifyBundleDir,
      verifyNotify: deps.verifyNotify,
      localDiagnostics: deps.localDiagnostics,
    }
  );
}

function isLocalDestination(
  d: LinkConfigSdEntry['destinations'][number]
): d is Extract<LinkConfigSdEntry['destinations'][number], { type: 'local' }> {
  return d.type === 'local';
}

function isSshDestination(
  d: LinkConfigSdEntry['destinations'][number]
): d is Extract<LinkConfigSdEntry['destinations'][number], { type: 'ssh' }> {
  return d.type === 'ssh';
}

interface SetupSdLinkSessionsParams {
  root: string;
  sdId: string;
  dbPath: string;
  localTargets: LocalLinkTarget[];
  remoteTargets: RemoteLinkTarget[];
}

interface SetupSdLinkSessionsDeps {
  disk: FileSystemAdapter;
  io: SdKeyResolutionIo;
  keystore?: KeystoreProvider | null;
  secretOptions: SdSecretOptions;
  sshArgs: string[];
  sshCommand?: string;
  remoteNotecoveCommand?: string;
  onEvent: (host: string, event: SyncLinkEvent) => void;
  /** Prefixes every stderr line this helper writes, e.g. `link` or `link[sd-1]` --
   *  lets each caller keep its own existing error-message shape. */
  logPrefix: string;
  verifyIntervalMs?: number;
  verifyHash?: boolean;
  verifyBundleDir?: string;
  verifyNotify?: boolean;
}

interface SetupSdLinkSessionsResult {
  sessions: RemoteLinkSession[];
  /** The main db plus one per local target (gh#111: each local target gets its own `dbB`
   *  for its own far-side bridge) -- every db that must be closed if setup fails partway
   *  or no destination ends up usable. */
  dbs: InstanceType<typeof Database>[];
}

/** A partial result from setting up one group (local or remote) of a SD's destinations. */
interface SessionGroupSetupResult {
  sessions: RemoteLinkSession[];
  dbs: InstanceType<typeof Database>[];
}

/**
 * Sets up every local-target session for one SD (gh#111 code review, Structural finding
 * #7, split out of `setupSdLinkSessions`): opens each target's own far-side db/bridge
 * pair via `setupLocalLinkTarget` and wraps it in a `RemoteLinkSession`. Never throws:
 * one target's own setup failure is caught and logged (under
 * `deps.logPrefix[target.localPath]`) so it can't take down a sibling target.
 */
async function setupLocalSessions(
  localTargets: LocalLinkTarget[],
  ctx: {
    root: string;
    sdId: string;
    secret: UnlockSecret | null;
    localInstanceId: string;
    localDb: InstanceType<typeof Database>;
    localDiagnostics: (sdId: string) => Promise<SdDiagnosticSnapshot>;
    disk: FileSystemAdapter;
    io: SdKeyResolutionIo;
    keystore?: KeystoreProvider | null;
    onEvent: (host: string, event: SyncLinkEvent) => void;
    logPrefix: string;
    verifyIntervalMs?: number;
    verifyHash?: boolean;
    verifyBundleDir?: string;
    verifyNotify?: boolean;
  }
): Promise<SessionGroupSetupResult> {
  const sessions: RemoteLinkSession[] = [];
  const dbs: InstanceType<typeof Database>[] = [];

  await Promise.all(
    localTargets.map(async (target) => {
      let localSetup;
      try {
        localSetup = await setupLocalLinkTarget(target, {
          disk: ctx.disk,
          root: ctx.root,
          sdId: ctx.sdId,
          secret: ctx.secret,
          localInstanceId: ctx.localInstanceId,
          localDb: ctx.localDb,
          onEvent: ctx.onEvent,
          io: ctx.io,
          keystore: ctx.keystore,
        });
      } catch (err) {
        process.stderr.write(
          `${ctx.logPrefix}[${target.localPath}]: ${err instanceof Error ? err.message : String(err)}\n`
        );
        return;
      }
      dbs.push(localSetup.dbB);
      sessions.push(
        createLocalLinkSession(target, {
          bridgeA: localSetup.bridgeA,
          bridgeB: localSetup.bridgeB,
          root: ctx.root,
          localInstanceId: ctx.localInstanceId,
          localSdId: ctx.sdId,
          onEvent: ctx.onEvent,
          disk: ctx.disk,
          verifyIntervalMs: ctx.verifyIntervalMs,
          verifyHash: ctx.verifyHash,
          verifyBundleDir: ctx.verifyBundleDir,
          verifyNotify: ctx.verifyNotify,
          localDiagnostics: ctx.localDiagnostics,
        })
      );
    })
  );

  return { sessions, dbs };
}

/**
 * Sets up every remote-target session for one SD (gh#111 code review, Structural finding
 * #7, split out of `setupSdLinkSessions`): ensures each target's remote CLI is ready
 * (unless an explicit command was given to bypass that check), then wraps its SSH
 * transport in a `RemoteLinkSession`. Never throws: one target's own readiness/setup
 * failure is caught and logged (under `deps.logPrefix[target.sshHost]`) so it can't take
 * down a sibling target. Never opens a db of its own, so its `dbs` is always empty --
 * returned anyway so callers can merge both groups' results uniformly.
 */
async function setupRemoteSessions(
  remoteTargets: RemoteLinkTarget[],
  ctx: {
    root: string;
    localInstanceId: string;
    localSdId: string;
    localDiagnostics: (sdId: string) => Promise<SdDiagnosticSnapshot>;
    createBridge: (onEvent?: (event: SyncLinkEvent) => void) => SyncAgentBridge;
    disk: FileSystemAdapter;
    sshArgs: string[];
    sshCommand?: string;
    remoteNotecoveCommand?: string;
    onEvent: (host: string, event: SyncLinkEvent) => void;
    logPrefix: string;
    verifyIntervalMs?: number;
    verifyHash?: boolean;
    verifyBundleDir?: string;
    verifyNotify?: boolean;
  }
): Promise<SessionGroupSetupResult> {
  const sessions: RemoteLinkSession[] = [];

  await Promise.all(
    remoteTargets.map(async (target) => {
      let remoteNotecoveCommand = ctx.remoteNotecoveCommand;
      if (!remoteNotecoveCommand) {
        try {
          const ready = await ensureRemoteCliReady(target.sshHost, ctx.sshArgs);
          remoteNotecoveCommand = ready.cliPath;
        } catch (err) {
          process.stderr.write(
            `${ctx.logPrefix}[${target.sshHost}]: ${err instanceof Error ? err.message : String(err)}\n`
          );
          return;
        }
      }
      sessions.push(
        createRemoteLinkSession(target, {
          bridge: ctx.createBridge((event) => ctx.onEvent(target.sshHost, event)),
          connect: () =>
            connectSshFrameTransport({
              host: target.sshHost,
              remoteRoot: target.remoteRoot,
              sdId: target.remoteSdId,
              remoteDbPath: target.remoteDbPath,
              sshArgs: ctx.sshArgs,
              sshCommand: ctx.sshCommand,
              remoteNotecoveCommand,
            }),
          localInstanceId: ctx.localInstanceId,
          localSdId: ctx.localSdId,
          onEvent: ctx.onEvent,
          disk: ctx.disk,
          root: ctx.root,
          verifyIntervalMs: ctx.verifyIntervalMs,
          verifyHash: ctx.verifyHash,
          verifyBundleDir: ctx.verifyBundleDir,
          verifyNotify: ctx.verifyNotify,
          localDiagnostics: ctx.localDiagnostics,
        })
      );
    })
  );

  return { sessions, dbs: [] };
}

/**
 * Unlocks/opens `params.sdId`'s root, then builds one `RemoteLinkSession` per local and
 * remote destination -- the setup logic shared by `runConfigSdEntry` (one call per
 * `--config` entry) and `runLink` (one call for the single `--root`/`--sd-id` SD), which
 * previously duplicated this block almost verbatim (gh#111 code review: Divergent Change).
 * Never throws: an unlock/db-open failure, or any one destination's own setup failure, is
 * caught and logged right here (under `deps.logPrefix`) so it can never take down a
 * sibling destination -- returns `null` on total failure (including the zero-destinations
 * case) after closing every db it opened, leaving process-exit/isolation decisions to the
 * caller. Does NOT call `session.start()` -- callers differ on when they do that.
 *
 * Reduced to orchestration (gh#111 code review, Structural finding #7): open the db,
 * build the diagnostic-responder closure, delegate each destination group to its own
 * helper (`setupLocalSessions`/`setupRemoteSessions`), then merge and check for the
 * zero-sessions case.
 */
async function setupSdLinkSessions(
  params: SetupSdLinkSessionsParams,
  deps: SetupSdLinkSessionsDeps
): Promise<SetupSdLinkSessionsResult | null> {
  const { root, sdId, dbPath, localTargets, remoteTargets } = params;
  // gh#111 Phase 5: shared by `onDiagnosticRequest` (answers a peer's `diagnostic-request`
  // about this SD) and `localDiagnostics` (this side's own half of its own
  // confirmed-mismatch bundle export) -- both just want "this SD's own watermarks + crdt
  // health", nothing peer-specific. `dbBox.current` is only assigned once `setupSyncAgent`
  // returns below, but neither callback can actually fire before then (frame traffic, and
  // this SD's own `onConfirmed` hook, both only start after setup completes). A box object
  // (rather than a plain `let`) lets `diagnosticResponder` stay a single reusable `const`
  // closure instead of being redefined inline at every call site.
  const dbBox: { current?: InstanceType<typeof Database> } = {};
  const diagnosticResponder = (reqSdId: string) =>
    makeDiagnosticResponder({
      disk: deps.disk,
      root,
      db: dbBox.current!,
      secretOptions: deps.secretOptions,
      io: deps.io,
      keystore: deps.keystore,
    })(reqSdId);
  let setup;
  try {
    setup = await setupSyncAgent({
      root,
      sdId,
      dbPath,
      secretOptions: deps.secretOptions,
      io: deps.io,
      keystore: deps.keystore,
      disk: deps.disk,
      onDiagnosticRequest: diagnosticResponder,
    });
  } catch (err) {
    process.stderr.write(
      `${deps.logPrefix}: ${err instanceof Error ? err.message : String(err)}\n`
    );
    return null;
  }
  const { instanceId, db, createBridge, secret } = setup;
  dbBox.current = db;

  const [localResult, remoteResult] = await Promise.all([
    setupLocalSessions(localTargets, {
      root,
      sdId,
      secret,
      localInstanceId: instanceId,
      localDb: db,
      localDiagnostics: diagnosticResponder,
      disk: deps.disk,
      io: deps.io,
      keystore: deps.keystore,
      onEvent: deps.onEvent,
      logPrefix: deps.logPrefix,
      verifyIntervalMs: deps.verifyIntervalMs,
      verifyHash: deps.verifyHash,
      verifyBundleDir: deps.verifyBundleDir,
      verifyNotify: deps.verifyNotify,
    }),
    setupRemoteSessions(remoteTargets, {
      root,
      localInstanceId: instanceId,
      localSdId: sdId,
      localDiagnostics: diagnosticResponder,
      createBridge,
      disk: deps.disk,
      sshArgs: deps.sshArgs,
      sshCommand: deps.sshCommand,
      remoteNotecoveCommand: deps.remoteNotecoveCommand,
      onEvent: deps.onEvent,
      logPrefix: deps.logPrefix,
      verifyIntervalMs: deps.verifyIntervalMs,
      verifyHash: deps.verifyHash,
      verifyBundleDir: deps.verifyBundleDir,
      verifyNotify: deps.verifyNotify,
    }),
  ]);

  const sessions = [...localResult.sessions, ...remoteResult.sessions];
  const dbs = [db, ...localResult.dbs, ...remoteResult.dbs];

  if (sessions.length === 0) {
    process.stderr.write(`${deps.logPrefix}: no destinations could be started\n`);
    for (const d of dbs) d.close();
    return null;
  }

  return { sessions, dbs };
}

export interface RunConfigSdEntryDeps {
  disk: FileSystemAdapter;
  io: SdKeyResolutionIo;
  keystore?: KeystoreProvider | null;
  sshArgs: string[];
  sshCommand?: string;
  remoteNotecoveCommand?: string;
  onEvent: (sdId: string, host: string, event: SyncLinkEvent) => void;
  /** gh#111 Phase 4: opt-in `--verify-interval` quiescence checking, applied to every
   *  destination of this entry alike. Omit to disable (the default). */
  verifyIntervalMs?: number;
  verifyHash?: boolean;
  /** gh#111 Phase 5: opt-in diagnostic-bundle export on a CONFIRMED mismatch, applied to
   *  every destination of this entry alike. Omit to disable (the default). */
  verifyBundleDir?: string;
  /** gh#112: opt-in desktop notification on a CONFIRMED mismatch, applied to every
   *  destination of this entry alike. Omit to disable (the default). */
  verifyNotify?: boolean;
}

export interface ConfigSdEntryRunResult {
  sessions: RemoteLinkSession[];
  dbs: InstanceType<typeof Database>[];
  activityWatcher: ReturnType<typeof watchActivityLog>;
  /** This entry's SD id -- every session in `sessions` serves this same sdId, needed by
   *  the top-level SIGUSR1 manual-verify handler (gh#111 Phase 4), which otherwise has no
   *  way to know which sdId to pass to a given session's `triggerVerify`. */
  sdId: string;
}

/**
 * Runs one `--config` SD entry: unlocks/opens its own root, builds one session per
 * destination, and starts its own activity-log watcher — the per-entry equivalent of
 * `runLink`'s single-SD body (Phase I calls this once per `LinkConfigFile` entry instead
 * of once per process). Never throws: this entry's own unlock/db-open failure, or any one
 * destination's own setup failure, is caught and logged right here, so it can never take
 * down a sibling entry (per-SD isolation) OR a sibling destination within this same entry
 * (per-destination isolation) — mirroring `runLink`'s existing per-target try/catches.
 */
export async function runConfigSdEntry(
  entry: LinkConfigSdEntry,
  deps: RunConfigSdEntryDeps
): Promise<ConfigSdEntryRunResult | null> {
  const dbPath = entry.dbPath ?? defaultDbPath(entry.sdId);
  const secretOptions = { passphraseEnvVar: entry.secretEnvVar };

  const localTargets: LocalLinkTarget[] = entry.destinations
    .filter(isLocalDestination)
    .map((d) => ({ localPath: d.path, localDbPath: d.dbPath }));
  const remoteTargets: RemoteLinkTarget[] = entry.destinations
    .filter(isSshDestination)
    .map((d) => ({
      sshHost: d.host,
      remoteRoot: d.remoteRoot,
      remoteSdId: d.remoteSdId ?? entry.sdId,
      remoteDbPath: d.remoteDbPath,
    }));

  const setupResult = await setupSdLinkSessions(
    { root: entry.root, sdId: entry.sdId, dbPath, localTargets, remoteTargets },
    {
      disk: deps.disk,
      io: deps.io,
      keystore: deps.keystore,
      secretOptions,
      sshArgs: deps.sshArgs,
      sshCommand: deps.sshCommand,
      remoteNotecoveCommand: deps.remoteNotecoveCommand,
      onEvent: announceInitialSyncOnFirstAck((host: string, event: SyncLinkEvent): void =>
        deps.onEvent(entry.sdId, host, event)
      ),
      logPrefix: `link[${entry.sdId}]`,
      verifyIntervalMs: deps.verifyIntervalMs,
      verifyHash: deps.verifyHash,
      verifyBundleDir: deps.verifyBundleDir,
      verifyNotify: deps.verifyNotify,
    }
  );
  if (!setupResult) return null;
  const { sessions, dbs } = setupResult;

  const watchers = [
    watchActivityLog(path.join(entry.root, 'activity'), () => {
      for (const session of sessions) session.triggerPoll(entry.sdId);
    }),
    ...localTargets.map((target) =>
      watchActivityLog(path.join(target.localPath, 'activity'), () => {
        for (const session of sessions) session.triggerPoll(entry.sdId);
      })
    ),
  ];
  const activityWatcher = {
    close: () => {
      for (const watcher of watchers) watcher.close();
    },
  };

  return { sessions, dbs, activityWatcher, sdId: entry.sdId };
}

/**
 * `notecove link --config <file>`: runs `runConfigSdEntry` once per SD entry in the
 * config file, in parallel, then waits on every session from every entry under one
 * shared SIGINT/SIGTERM shutdown. One entry's failure (per `runConfigSdEntry`'s own
 * isolation) never stops the others from starting or running.
 */
async function runLinkFromConfig(
  config: LinkConfigFile,
  options: {
    sshCommand?: string;
    sshOpts?: string;
    remoteNotecoveCommand?: string;
    disk: FileSystemAdapter;
    io: SdKeyResolutionIo;
    keystore?: KeystoreProvider | null;
    verifyIntervalMs?: number;
    verifyHash?: boolean;
    verifyBundleDir?: string;
    verifyNotify?: boolean;
  }
): Promise<void> {
  const sshArgs = parseSSHOpts(options.sshOpts);
  const logger = createSyncLinkLogger();
  const logEvent = (sdId: string, host: string, event: SyncLinkEvent): void =>
    logger.log({ sdId, host, ...event });

  if (config.sds.some((entry) => entry.destinations.some((d) => d.type === 'ssh'))) {
    await warnIfSshPredatesPqKex(options.sshCommand);
  }

  const results = await Promise.all(
    config.sds.map((entry) =>
      runConfigSdEntry(entry, {
        disk: options.disk,
        io: options.io,
        keystore: options.keystore,
        sshArgs,
        sshCommand: options.sshCommand,
        remoteNotecoveCommand: options.remoteNotecoveCommand,
        onEvent: logEvent,
        verifyIntervalMs: options.verifyIntervalMs,
        verifyHash: options.verifyHash,
        verifyBundleDir: options.verifyBundleDir,
        verifyNotify: options.verifyNotify,
      }).catch((err: unknown) => {
        process.stderr.write(
          `link[${entry.sdId}]: unexpected error: ${err instanceof Error ? err.message : String(err)}\n`
        );
        return null;
      })
    )
  );

  const entryResults = results.filter((r): r is ConfigSdEntryRunResult => r !== null);
  const sessions = entryResults.flatMap((r) => r.sessions);
  const dbs = entryResults.flatMap((r) => r.dbs);
  const watchers = entryResults.map((r) => r.activityWatcher);

  if (sessions.length === 0) {
    process.stderr.write('link --config: no SD entries could be started\n');
    for (const w of watchers) w.close();
    for (const db of dbs) db.close();
    process.exit(1);
  }

  for (const session of sessions) session.start();

  // gh#111 Phase 4: SIGUSR1 forces an immediate verify pass against every configured
  // destination, bypassing `--verify-interval`'s wait -- a dev/debugging convenience.
  // Only registered when verification is actually enabled; `session.triggerVerify` would
  // otherwise be a silent no-op anyway (no verifyMonitor to answer the response), so there
  // is nothing useful for this signal to do without `--verify-interval`.
  if (options.verifyIntervalMs !== undefined) {
    process.on('SIGUSR1', () => {
      for (const result of entryResults) {
        for (const session of result.sessions) session.triggerVerify(result.sdId);
      }
    });
  }

  await new Promise<void>((resolve) => {
    const shutdown = (): void => {
      for (const w of watchers) w.close();
      void Promise.all(sessions.map((session) => session.stop())).then(() => resolve());
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });

  for (const db of dbs) db.close();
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
  .option('--root <path>', 'Path to the local storage directory; required unless --config is given')
  .option(
    '--sd-id <id>',
    "This storage directory's id; if omitted, read from the SD_ID file in --root"
  )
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
  .option(
    '--config <file>',
    'Path to a JSON config file listing multiple SDs, each with its own destination set (multi-SD support); mutually exclusive with --root/--sd-id/--ssh/--local'
  )
  .option(
    '--verify-interval <duration>',
    'gh#111: periodically pull a manifest from each destination and diff it against the local SD, independent of sync state (e.g. 1h, 30m, 60s); off by default. A mismatch is rechecked once before being logged as transient (resolved) or confirmed (Phase 5 diagnostic bundle hook)'
  )
  .option(
    '--verify-hash',
    'With --verify-interval, also compare a sha256 content hash per file (default: existence/size only) -- expensive on a large SD'
  )
  .option(
    '--verify-bundle-dir <path>',
    'gh#111 Phase 5: with --verify-interval, write a diagnostic .tar.gz bundle (manifests, watermarks, crdt-health, mismatched file bytes) into this directory on a CONFIRMED verify mismatch; off by default (no bundle is written)'
  )
  .option(
    '--verify-notify',
    'gh#112: with --verify-interval, fire a native desktop notification on a CONFIRMED verify mismatch; off by default'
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
  options: LinkCliOptions & { root: string; sdId: string },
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
  const disk = new NodeFileSystemAdapter();
  const io = createProcessSdKeyResolutionIo();
  const keystore = detectKeystoreProvider(processExec);

  let verifyIntervalMs: number | undefined;
  if (options.verifyInterval !== undefined) {
    try {
      verifyIntervalMs = parseDuration(options.verifyInterval);
    } catch (err) {
      process.stderr.write(`link: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    }
  }

  try {
    validateVerifyNotifyOption({ verifyNotify: options.verifyNotify, verifyIntervalMs });
  } catch (err) {
    process.stderr.write(`link: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }

  if (options.config) {
    if (options.root || options.sdId || options.ssh.length > 0 || options.local.length > 0) {
      process.stderr.write(
        'link: --config is mutually exclusive with --root/--sd-id/--ssh/--local\n'
      );
      process.exit(1);
    }
    let config: LinkConfigFile;
    try {
      config = loadLinkConfigFile(options.config);
    } catch (err) {
      process.stderr.write(`link: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    }

    if (options.status) {
      const reports = await Promise.all(
        config.sds.map(async (entry) => {
          const dbPath = entry.dbPath ?? defaultDbPath(entry.sdId);
          fs.mkdirSync(path.dirname(dbPath), { recursive: true });
          const db = new Database(dbPath);
          try {
            return await buildLinkStatusReport({
              disk,
              root: entry.root,
              sdId: entry.sdId,
              db,
              secretOptions: { passphraseEnvVar: entry.secretEnvVar },
              io,
              keystore,
            });
          } finally {
            db.close();
          }
        })
      );
      process.stdout.write(JSON.stringify({ sds: reports }, null, 2) + '\n');
      return;
    }

    await runLinkFromConfig(config, {
      sshCommand: options.sshCommand,
      sshOpts: options.sshOpts,
      remoteNotecoveCommand: options.remoteNotecoveCommand,
      disk,
      io,
      keystore,
      verifyIntervalMs,
      verifyHash: options.verifyHash,
      verifyBundleDir: options.verifyBundleDir,
      verifyNotify: options.verifyNotify,
    });
    return;
  }

  if (!options.root) {
    process.stderr.write('link: --root is required unless --config is given\n');
    process.exit(1);
  }
  // Resolve the sdId: prefer an explicit --sd-id, otherwise read it from the SD_ID file
  // that lives at the top of every storage directory.
  const resolvedSdId = resolveSdId(options.root, options.sdId);
  if (!resolvedSdId) {
    process.stderr.write('link: --sd-id is required (or an SD_ID file must exist in --root)\n');
    process.exit(1);
  }
  // Bound to local consts (rather than repeatedly reading `options.root`/`options.sdId`):
  // the guard above narrows a property access, but that narrowing doesn't carry into the
  // nested closures below (the `targets.map(async ...)` / `localTargets.map(async ...)`
  // callbacks), so a plain `const` capture is needed for TS to still see these as `string`
  // inside them.
  const root = options.root;
  const sdId = resolvedSdId;
  const dbPath = options.dbPath ?? defaultDbPath(sdId);

  if (options.status) {
    await printLinkStatus({ ...options, root, sdId }, dbPath, disk, io, keystore);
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
      localSdId: sdId,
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

  const secretOptions = {
    passphraseStdin: options.passphraseStdin,
    recoveryKeyStdin: options.recoveryKeyStdin,
  };
  const logger = createSyncLinkLogger();
  const sshArgs = parseSSHOpts(options.sshOpts);

  if (targets.length > 0) {
    await warnIfSshPredatesPqKex(options.sshCommand);
  }

  const setupResult = await setupSdLinkSessions(
    { root, sdId, dbPath, localTargets, remoteTargets: targets },
    {
      disk,
      io,
      keystore,
      secretOptions,
      sshArgs,
      sshCommand: options.sshCommand,
      remoteNotecoveCommand: options.remoteNotecoveCommand,
      onEvent: announceInitialSyncOnFirstAck((host: string, event: SyncLinkEvent): void =>
        logger.log({ host, ...event })
      ),
      logPrefix: 'link',
      verifyIntervalMs,
      verifyHash: options.verifyHash,
      verifyBundleDir: options.verifyBundleDir,
      verifyNotify: options.verifyNotify,
    }
  );
  if (!setupResult) process.exit(1);
  const { sessions, dbs } = setupResult;

  for (const session of sessions) session.start();

  // gh#111 Phase 4: SIGUSR1 forces an immediate verify pass against every configured
  // destination, bypassing `--verify-interval`'s wait -- a dev/debugging convenience.
  // Only registered when verification is actually enabled; see runLinkFromConfig's
  // identical guard for why it would otherwise be a no-op.
  if (verifyIntervalMs !== undefined) {
    process.on('SIGUSR1', () => {
      for (const session of sessions) session.triggerVerify(sdId);
    });
  }

  // Phase E: an fs-watch event on our own local SD immediately triggers every target's
  // poll instead of waiting for its (now backstop-only) pollIntervalMs — one shared
  // watcher on `root`, fanned out to every session, since they all serve the same local
  // sdId.
  const activityWatchers = [
    watchActivityLog(path.join(root, 'activity'), () => {
      for (const session of sessions) session.triggerPoll(sdId);
    }),
    ...localTargets.map((target) =>
      watchActivityLog(path.join(target.localPath, 'activity'), () => {
        for (const session of sessions) session.triggerPoll(sdId);
      })
    ),
  ];
  const closeActivityWatchers = (): void => {
    for (const watcher of activityWatchers) watcher.close();
  };

  await new Promise<void>((resolve) => {
    const shutdown = (): void => {
      closeActivityWatchers();
      void Promise.all(sessions.map((session) => session.stop())).then(() => resolve());
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  });

  for (const d of dbs) d.close();
}

/**
 * Resolve an SD id for a storage directory: use an explicit id when provided,
 * otherwise read it from the `SD_ID` file at the root of the storage directory.
 * Returns the trimmed id, or `undefined` when it cannot be determined.
 */
function resolveSdId(
  rootOrOptions: string | { root: string; sdId?: string },
  sdIdArg?: string
): string | undefined {
  let root: string;
  let sdId: string | undefined;
  if (typeof rootOrOptions === 'string') {
    root = rootOrOptions;
    sdId = sdIdArg;
  } else {
    root = rootOrOptions.root;
    sdId = rootOrOptions.sdId ?? sdIdArg;
  }
  if (sdId && sdId.trim().length > 0) return sdId.trim();
  try {
    const value = fs.readFileSync(path.join(root, 'SD_ID'), 'utf8').trim();
    return value.length > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}
