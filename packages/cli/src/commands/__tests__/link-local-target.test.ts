/**
 * D5: `notecove link --local <path>` orchestration (`createLocalLinkSession` +
 * `setupLocalLinkTarget`) driving the real `RemoteLinkSession` connect/poll/heartbeat/
 * reconnect machinery against a real `LocalFsTransport` pair between two on-disk SD
 * roots — the same orchestration layer C8's `link-multi-remote-convergence.test.ts`
 * exercises for `--ssh`, but for a same-machine local-fs target instead of an
 * `InMemoryTransport` standing in for an ssh-spawned remote.
 *
 * D1-D4 already covered `LocalFsTransport`/`SyncAgentBridge`'s own byte-level/sloppy-sync
 * behavior directly; what's new and untested here is specifically `link.ts`'s own
 * wiring: building a second bridge with its own identity db, pairing it with a fresh
 * `LocalFsTransport` on every `connect()` call, and driving it through
 * `createRemoteLinkSession`'s existing poll/heartbeat/reconnect cadence.
 */

import * as fsSync from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { NodeFileSystemAdapter } from '../../sync/node-fs-adapter';
import { setupLocalLinkTarget, createLocalLinkSession, type LocalLinkTarget } from '../link';
import { DEFAULT_POLL_INTERVAL_MS } from '../../sync/remote-link-session';

const SD_ID = 'shared-sd';
const textEncoder = new TextEncoder();

function mkTempSdRoot(label: string): string {
  return fsSync.mkdtempSync(path.join(os.tmpdir(), `nc-link-local-${label}-`));
}

// Each test's own unique directory for bridgeB's identity/watermark db — NOT a fixed
// path shared across runs (e.g. `path.join(rootB, '..', '<fixed-name>.sqlite')` resolves
// to the shared OS tmpdir, since rootB's own randomness is in its last path segment),
// which would leak sentOffsets/watermark state between otherwise-independent test runs.
function mkTempLocalDbPath(): string {
  return path.join(fsSync.mkdtempSync(path.join(os.tmpdir(), 'nc-link-local-db-')), 'db.sqlite');
}

function rmTempSdRoot(root: string): void {
  fsSync.rmSync(root, { recursive: true, force: true });
}

/**
 * A sync-batch/ack round trip over `LocalFsTransport` chains several real-fs-I/O hops
 * (each `send()`'s `checkAlive`, the batch write itself) on top of the fake timers, so a
 * fixed number of `advanceTimersByTimeAsync(0)` flushes is inherently guesswork. Loop
 * against the actual condition instead, bounded so a genuine stall still fails fast.
 */
/** True once `destPath` exists and is fully written (same size as `srcPath`) — a file
 * can exist but still be mid-write (e.g. truncated-then-appended) partway through a
 * sync-batch's application, so existence alone is not a safe wait condition. */
function fileFullyArrived(srcPath: string, destPath: string): boolean {
  if (!fsSync.existsSync(destPath)) return false;
  return fsSync.statSync(destPath).size === fsSync.statSync(srcPath).size;
}

// 200 was occasionally too tight for a full sync-batch/ack round trip's real-fs-I/O chain
// under full-CI parallel-test CPU contention (the condition never arrived, so the test's
// own assertion failed with a deterministic false rather than a timeout).
async function flushUntil(condition: () => boolean, maxIterations = 500): Promise<void> {
  // Check AFTER advancing, not before: `connect()` resolving synchronously can make
  // `condition` true before the handshake frame's real-fs-I/O delivery chain has even
  // started, so checking first would skip flushing it entirely.
  for (let i = 0; i < maxIterations; i++) {
    await jest.advanceTimersByTimeAsync(0);
    if (condition()) return;
  }
}

/**
 * Advancing fake timers by `totalMs` in one jump fires every timer due within that
 * whole window (heartbeat ticks, the poll tick, …) back-to-back without pausing between
 * them — but `LocalFsTransport.send()`'s `checkAlive` is a REAL `fsPromises.access()`
 * call, dispatched to libuv's threadpool rather than resolved as a plain microtask. A
 * single big `advanceTimersByTimeAsync` call doesn't reliably give the real event loop
 * enough turns to let an EARLIER tick's pending real I/O (e.g. a heartbeat pong that
 * would reset the dead-man timer) complete before the clock reaches a LATER tick (e.g.
 * the dead-man timeout itself) — so advance in small steps, with real flush iterations
 * between each, instead of one jump spanning multiple timer periods.
 */
async function advanceAndSettle(totalMs: number, stepMs = 500): Promise<void> {
  let remaining = totalMs;
  while (remaining > 0) {
    const step = Math.min(stepMs, remaining);
    await jest.advanceTimersByTimeAsync(step);
    remaining -= step;
    for (let i = 0; i < 10; i++) {
      await jest.advanceTimersByTimeAsync(0);
    }
  }
}

describe('D5: notecove link --local orchestration', () => {
  let rootA: string;
  let rootB: string;
  let db: InstanceType<typeof Database>;

  beforeEach(() => {
    rootA = mkTempSdRoot('a');
    rootB = mkTempSdRoot('b');
    db = new Database(':memory:');
  });

  afterEach(() => {
    db.close();
    rmTempSdRoot(rootA);
    rmTempSdRoot(rootB);
  });

  it('converges notes and attachments bidirectionally from a cold start, through the real session/transport wiring', async () => {
    fsSync.mkdirSync(path.join(rootA, 'activity'), { recursive: true });
    const pathOnA = 'activity/icloud_1700000000000.log';
    fsSync.writeFileSync(path.join(rootA, pathOnA), textEncoder.encode('note|note-a1|3\n'));

    const itemIdA = '0000000000000000000000a01';
    const attachmentIdA = 'atta0000000000000000000a1';
    const attachmentsDirA = path.join(
      rootA,
      'notes',
      itemIdA.charAt(0),
      itemIdA.charAt(1),
      itemIdA,
      'attachments'
    );
    fsSync.mkdirSync(attachmentsDirA, { recursive: true });
    const attachmentBytesA = new Uint8Array([0xff, 0xd8, 1, 2, 3]);
    fsSync.writeFileSync(path.join(attachmentsDirA, `${attachmentIdA}.bin`), attachmentBytesA);
    fsSync.appendFileSync(
      path.join(rootA, pathOnA),
      textEncoder.encode(`media-note|${itemIdA}|${attachmentIdA}\n`)
    );

    fsSync.mkdirSync(path.join(rootB, 'activity'), { recursive: true });
    const pathOnB = 'activity/gdrive_1700000000001.log';
    fsSync.writeFileSync(path.join(rootB, pathOnB), textEncoder.encode('note|note-b1|7\n'));

    const target: LocalLinkTarget = {
      localPath: rootB,
      localDbPath: mkTempLocalDbPath(),
    };
    const { bridgeA, bridgeB, dbB } = await setupLocalLinkTarget(target, {
      disk: new NodeFileSystemAdapter(),
      root: rootA,
      sdId: SD_ID,
      secret: null,
      localInstanceId: 'icloud-path',
      localDb: db,
      onEvent: () => undefined,
    });

    const session = createLocalLinkSession(target, {
      bridgeA,
      bridgeB,
      root: rootA,
      localInstanceId: 'icloud-path',
      localSdId: SD_ID,
    });

    jest.useFakeTimers();
    try {
      const attachmentPathOnA = path.join(
        rootA,
        'notes',
        itemIdA.charAt(0),
        itemIdA.charAt(1),
        itemIdA,
        'attachments',
        `${attachmentIdA}.bin`
      );
      const attachmentPathOnB = path.join(
        rootB,
        'notes',
        itemIdA.charAt(0),
        itemIdA.charAt(1),
        itemIdA,
        'attachments',
        `${attachmentIdA}.bin`
      );

      session.start();
      // A fixed iteration count here was flaky under full-suite parallel-test CPU
      // contention (real `checkAlive` I/O can take more than 10 microtask-flush turns
      // to resolve), the same class of flake `flushUntil`'s own maxIterations comment
      // above already describes — wait on the actual state instead of guessing a count.
      await flushUntil(() => session.getState() === 'connected');
      expect(session.getState()).toBe('connected');

      await advanceAndSettle(DEFAULT_POLL_INTERVAL_MS);
      // A full sync-batch/ack round trip chains several more real-fs-I/O hops (send's
      // checkAlive, the batch write itself, the ack's checkAlive) than the handshake
      // above, so wait on the actual outcome rather than guessing an iteration count.
      await flushUntil(
        () =>
          fileFullyArrived(path.join(rootA, pathOnA), path.join(rootB, pathOnA)) &&
          fileFullyArrived(attachmentPathOnA, attachmentPathOnB) &&
          fileFullyArrived(path.join(rootB, pathOnB), path.join(rootA, pathOnB))
      );

      expect(fsSync.existsSync(path.join(rootB, pathOnA))).toBe(true);
      expect(new Uint8Array(fsSync.readFileSync(path.join(rootB, pathOnA)))).toEqual(
        new Uint8Array(fsSync.readFileSync(path.join(rootA, pathOnA)))
      );
      expect(new Uint8Array(fsSync.readFileSync(attachmentPathOnB))).toEqual(
        new Uint8Array(fsSync.readFileSync(attachmentPathOnA))
      );

      expect(fsSync.existsSync(path.join(rootA, pathOnB))).toBe(true);
      expect(new Uint8Array(fsSync.readFileSync(path.join(rootA, pathOnB)))).toEqual(
        new Uint8Array(fsSync.readFileSync(path.join(rootB, pathOnB)))
      );
    } finally {
      await session.stop();
      // RemoteLinkSession.stop() closes the transport but doesn't await any
      // fire-and-forget heartbeat/poll send already in flight; LocalFsTransport.send()'s
      // checkAlive does real fs I/O (unlike InMemoryTransport's synchronous delivery), and
      // the far side's own reciprocal sync-request chains several more such hops, so loop
      // the flush to give all of it a chance to settle here instead of bleeding into real
      // time after Jest tears the environment down.
      for (let i = 0; i < 10; i++) {
        await jest.advanceTimersByTimeAsync(0);
      }
      dbB.close();
      jest.useRealTimers();
    }
  }, 15000);

  it('reconnects and still converges after the --local target path is briefly removed and recreated', async () => {
    fsSync.mkdirSync(path.join(rootA, 'activity'), { recursive: true });
    const pathOnA = 'activity/icloud_1700000000000.log';
    fsSync.writeFileSync(path.join(rootA, pathOnA), textEncoder.encode('note|note-a1|3\n'));
    fsSync.mkdirSync(path.join(rootB, 'activity'), { recursive: true });

    const target: LocalLinkTarget = {
      localPath: rootB,
      localDbPath: mkTempLocalDbPath(),
    };
    const { bridgeA, bridgeB, dbB } = await setupLocalLinkTarget(target, {
      disk: new NodeFileSystemAdapter(),
      root: rootA,
      sdId: SD_ID,
      secret: null,
      localInstanceId: 'icloud-path',
      localDb: db,
      onEvent: () => undefined,
    });

    const session = createLocalLinkSession(target, {
      bridgeA,
      bridgeB,
      root: rootA,
      localInstanceId: 'icloud-path',
      localSdId: SD_ID,
    });

    jest.useFakeTimers();
    try {
      session.start();
      // See the cold-start test above: `session.getState()` flips to 'connected'
      // before the handshake frame's real-fs-I/O delivery chain actually completes, so
      // just give it a fixed, unconditional flush rather than a condition to wait on.
      for (let i = 0; i < 10; i++) {
        await jest.advanceTimersByTimeAsync(0);
      }
      expect(session.getState()).toBe('connected');

      // Simulate the --local target becoming unreadable (e.g. an unmounted external/
      // cloud-synced drive): every send over the far-side transport checks this path's
      // own liveness (LocalFsTransport's doc comment), so replies (including heartbeat
      // pongs) stop reaching side A, and its dead-man timer eventually declares the
      // session disconnected and reconnects with backoff.
      rmTempSdRoot(rootB);

      await jest.advanceTimersByTimeAsync(30_000); // default heartbeatTimeoutMs
      for (let i = 0; i < 10; i++) {
        await jest.advanceTimersByTimeAsync(0);
      }
      expect(session.getState()).not.toBe('connected');

      // The path comes back before the next reconnect attempt fires.
      fsSync.mkdirSync(path.join(rootB, 'activity'), { recursive: true });

      await advanceAndSettle(60_000); // top of the backoff schedule
      await advanceAndSettle(DEFAULT_POLL_INTERVAL_MS); // a poll tick once reconnected
      await flushUntil(() =>
        fileFullyArrived(path.join(rootA, pathOnA), path.join(rootB, pathOnA))
      );

      expect(session.getState()).toBe('connected');
      expect(new Uint8Array(fsSync.readFileSync(path.join(rootB, pathOnA)))).toEqual(
        new Uint8Array(fsSync.readFileSync(path.join(rootA, pathOnA)))
      );
    } finally {
      await session.stop();
      for (let i = 0; i < 10; i++) {
        await jest.advanceTimersByTimeAsync(0);
      }
      dbB.close();
      jest.useRealTimers();
    }
  }, 15000);

  it('does not resurrect the removed --local target directory via a retried sync-batch write (regression)', async () => {
    fsSync.mkdirSync(path.join(rootA, 'activity'), { recursive: true });
    const pathOnA = 'activity/icloud_1700000000000.log';
    fsSync.writeFileSync(path.join(rootA, pathOnA), textEncoder.encode('note|note-a1|3\n'));
    fsSync.mkdirSync(path.join(rootB, 'activity'), { recursive: true });

    const target: LocalLinkTarget = {
      localPath: rootB,
      localDbPath: mkTempLocalDbPath(),
    };
    const { bridgeA, bridgeB, dbB } = await setupLocalLinkTarget(target, {
      disk: new NodeFileSystemAdapter(),
      root: rootA,
      sdId: SD_ID,
      secret: null,
      localInstanceId: 'icloud-path',
      localDb: db,
      onEvent: () => undefined,
    });

    const session = createLocalLinkSession(target, {
      bridgeA,
      bridgeB,
      root: rootA,
      localInstanceId: 'icloud-path',
      localSdId: SD_ID,
    });

    jest.useFakeTimers();
    try {
      session.start();
      for (let i = 0; i < 10; i++) {
        await jest.advanceTimersByTimeAsync(0);
      }
      expect(session.getState()).toBe('connected');

      // Removed, exactly as the sibling reconnect test above does — but this time never
      // recreated, and a fresh activity-log write on A's side is queued below so the
      // far side has something unacked to keep *retrying* onto the missing root.
      rmTempSdRoot(rootB);
      fsSync.appendFileSync(path.join(rootA, pathOnA), textEncoder.encode('note|note-a2|4\n'));

      // Several poll ticks' worth of retried `sync-batch` writes onto the missing
      // root, each of which `applyFileChunk` would otherwise answer with a bare
      // `fs.mkdir` on the (now-missing) parent directory — recreating an empty
      // `rootB` from scratch and making the destination look alive again, instead of
      // the outage staying surfaced as `'reconnecting'`.
      await advanceAndSettle(DEFAULT_POLL_INTERVAL_MS * 3);

      expect(fsSync.existsSync(rootB)).toBe(false);
      expect(session.getState()).not.toBe('connected');
    } finally {
      await session.stop();
      for (let i = 0; i < 10; i++) {
        await jest.advanceTimersByTimeAsync(0);
      }
      dbB.close();
      jest.useRealTimers();
    }
  });

  it('fully re-syncs content after the --local target directory is wiped and recreated across a restart (regression)', async () => {
    fsSync.mkdirSync(path.join(rootA, 'activity'), { recursive: true });
    const pathOnA = 'activity/icloud_1700000000000.log';
    fsSync.writeFileSync(path.join(rootA, pathOnA), textEncoder.encode('note|note-a1|3\n'));
    fsSync.writeFileSync(path.join(rootA, 'SD_ID'), textEncoder.encode(SD_ID));
    fsSync.mkdirSync(rootB, { recursive: true });

    // Fixed, reused paths (not auto-generated per call) so both "runs" below share the
    // same persisted bookkeeping — exactly mirroring two separate `notecove link`
    // process invocations against the same on-disk db files, which is what the real bug
    // report's log turned out to be.
    const mainDbPath = mkTempLocalDbPath();
    const localDbPath = mkTempLocalDbPath();
    const target: LocalLinkTarget = { localPath: rootB, localDbPath };

    async function runOnePass(): Promise<void> {
      const mainDb = new Database(mainDbPath);
      // `fileFullyArrived` alone only proves the receiving side (bridgeB) wrote the
      // bytes — it races the `ack` frame's own trip back to bridgeA, which is what
      // actually commits `sentOffsets` (see `handleAck`). Waiting on this instead
      // ensures sentOffsets is durably committed before this pass ends, which is
      // exactly the pre-condition the real bug report's stale-ledger scenario needs:
      // a prior pass that genuinely finished committing, not one still in flight.
      let ackReceivedForPathOnA = false;
      const { bridgeA, bridgeB, dbB } = await setupLocalLinkTarget(target, {
        disk: new NodeFileSystemAdapter(),
        root: rootA,
        sdId: SD_ID,
        secret: null,
        localInstanceId: 'icloud-path',
        localDb: mainDb,
        onEvent: (_host, event) => {
          if (event.type === 'ack' && event.direction === 'received') {
            ackReceivedForPathOnA = true;
          }
        },
      });
      const session = createLocalLinkSession(target, {
        bridgeA,
        bridgeB,
        root: rootA,
        localInstanceId: 'icloud-path',
        localSdId: SD_ID,
      });

      jest.useFakeTimers();
      try {
        session.start();
        for (let i = 0; i < 10; i++) {
          await jest.advanceTimersByTimeAsync(0);
        }
        await advanceAndSettle(DEFAULT_POLL_INTERVAL_MS);
        await flushUntil(
          () =>
            fileFullyArrived(path.join(rootA, pathOnA), path.join(rootB, pathOnA)) &&
            ackReceivedForPathOnA
        );
      } finally {
        await session.stop();
        for (let i = 0; i < 10; i++) {
          await jest.advanceTimersByTimeAsync(0);
        }
        dbB.close();
        jest.useRealTimers();
      }
      mainDb.close();
    }

    // First run: a real, complete sync lands the content (and SD_ID) in rootB.
    await runOnePass();
    expect(fsSync.existsSync(path.join(rootB, pathOnA))).toBe(true);
    expect(fsSync.existsSync(path.join(rootB, 'SD_ID'))).toBe(true);

    // The target directory is wiped and recreated empty — e.g. the user deleted and
    // recreated a scratch/test target directory — but neither db file is deleted,
    // exactly mirroring what was found on disk in the real bug report.
    rmTempSdRoot(rootB);
    fsSync.mkdirSync(rootB, { recursive: true });

    // Second run, simulating a fresh `notecove link` process restart against the same
    // persisted db files.
    await runOnePass();

    expect(fsSync.existsSync(path.join(rootB, pathOnA))).toBe(true);
    expect(new Uint8Array(fsSync.readFileSync(path.join(rootB, pathOnA)))).toEqual(
      new Uint8Array(fsSync.readFileSync(path.join(rootA, pathOnA)))
    );
  }, 30000);
});
