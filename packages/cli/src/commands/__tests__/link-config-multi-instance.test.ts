/**
 * I3: `notecove link --config <file>` multi-instance test (Phase I, multi-SD support).
 *
 * One `runLinkFromConfig`-style process (here driving `runConfigSdEntry` directly, same
 * as I1's orchestration-isolation tests, for the same reason: `runLinkFromConfig` itself
 * only adds `process.exit`/SIGINT wiring on top) with TWO SD entries running
 * concurrently, each with its own independent destination set, one of which mixes a
 * local-fs destination with an ssh destination (the ssh transport is mocked — this repo
 * has no seam to inject a fake `spawn`/child process into `connectSshFrameTransport`, and
 * C8's `link-multi-remote-convergence.test.ts` already establishes the convention of
 * swapping in an `InMemoryTransport` pair wired to a reactive bridge pump as the stand-in
 * for a real remote `notecove sync-agent` process).
 *
 * Proves, through the real `runConfigSdEntry` orchestration (not hand-rolled sessions):
 *  - two SD entries converge independently and concurrently, with no cross-talk (sd-a's
 *    data never reaches sd-b's destinations or vice versa);
 *  - within one SD entry, a mixed local+ssh destination set both converge;
 *  - crash containment: one destination's local-fs target disappearing out from under it
 *    mid-run (same technique as D5's reconnect test) degrades only THAT destination —
 *    its sibling destinations in the same entry, and the other entry's destination
 *    entirely, keep converging new data throughout, and the failure never surfaces as an
 *    unhandled rejection that would crash a real `notecove link --config` process.
 */

import * as fsSync from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import type { FileStats, FileSystemAdapter, Frame } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../../sync/node-fs-adapter';
import { SyncAgentBridge } from '../../sync/sync-agent-bridge';
import { LinkWatermarkRepository } from '../../sync/link-watermark-repository';
import { LinkSentOffsetRepository } from '../../sync/link-sent-offset-repository';
import { InMemoryTransport } from '../../sync/in-memory-transport';
import { DEFAULT_POLL_INTERVAL_MS } from '../../sync/remote-link-session';
import type { RemoteLinkState } from '../../sync/remote-link-session';
import type { SdKeyResolutionIo } from '@notecove/shared';
import type { LinkConfigSdEntry } from '../../sync/link-config';
import type { SyncLinkEvent } from '../../sync/sync-link-event';

jest.mock('../../sync/ssh-frame-transport', () => ({
  connectSshFrameTransport: jest.fn(),
}));

import { connectSshFrameTransport } from '../../sync/ssh-frame-transport';
import { runConfigSdEntry, type ConfigSdEntryRunResult } from '../link';
import { flushUntilWithRealDelay as flushUntil } from '../../__tests__/test-utils';

const textEncoder = new TextEncoder();

/** Minimal in-memory `FileSystemAdapter` standing in for the remote machine's own SD in
 *  the mocked "ssh" destination — mirrors C8's `MemoryFs`. */
class MemoryFs implements FileSystemAdapter {
  readonly files = new Map<string, Uint8Array>();
  exists(p: string): Promise<boolean> {
    return Promise.resolve(this.files.has(p));
  }
  mkdir(): Promise<void> {
    return Promise.resolve();
  }
  readFile(p: string): Promise<Uint8Array> {
    const data = this.files.get(p);
    if (!data) return Promise.reject(new Error(`ENOENT: ${p}`));
    return Promise.resolve(data.slice());
  }
  writeFile(p: string, data: Uint8Array): Promise<void> {
    this.files.set(p, data.slice());
    return Promise.resolve();
  }
  appendFile(p: string, data: Uint8Array): Promise<void> {
    const old = this.files.get(p) ?? new Uint8Array(0);
    const next = new Uint8Array(old.length + data.length);
    next.set(old, 0);
    next.set(data, old.length);
    this.files.set(p, next);
    return Promise.resolve();
  }
  deleteFile(p: string): Promise<void> {
    this.files.delete(p);
    return Promise.resolve();
  }
  listFiles(p: string): Promise<string[]> {
    const prefix = p.endsWith('/') ? p : p + '/';
    const names: string[] = [];
    for (const key of this.files.keys()) {
      if (key.startsWith(prefix) && !key.slice(prefix.length).includes('/')) {
        names.push(key.slice(prefix.length));
      }
    }
    return Promise.resolve(names);
  }
  joinPath(...segments: string[]): string {
    return segments
      .filter((s) => s.length > 0)
      .join('/')
      .replace(/\/+/g, '/');
  }
  basename(p: string): string {
    return p.slice(p.lastIndexOf('/') + 1);
  }
  stat(p: string): Promise<FileStats> {
    const data = this.files.get(p);
    if (!data) return Promise.reject(new Error(`ENOENT: ${p}`));
    return Promise.resolve({ size: data.length, mtimeMs: 0, ctimeMs: 0 });
  }
  rename(oldPath: string, newPath: string): Promise<void> {
    const data = this.files.get(oldPath);
    if (!data) return Promise.reject(new Error(`ENOENT: ${oldPath}`));
    this.files.delete(oldPath);
    this.files.set(newPath, data);
    return Promise.resolve();
  }
}

function mkTempDir(label: string): string {
  return fsSync.mkdtempSync(path.join(os.tmpdir(), `nc-link-config-multi-${label}-`));
}

function noninteractiveIo(): SdKeyResolutionIo {
  return {
    readStdinLine: () => Promise.resolve(''),
    env: {},
    isTTY: false,
    promptHidden: () => Promise.resolve(''),
    confirm: () => Promise.resolve(false),
  };
}

/** Mirrors C8's `wireRemotePump`: a bare reactive pump, no polling of its own — the
 *  remote side of a real ssh-spawned `notecove sync-agent` process never initiates. */
function wireRemotePump(bridge: SyncAgentBridge, transport: InMemoryTransport): void {
  transport.onMessage((frame: Frame) => {
    void bridge.handleFrame(frame).then((replies) => {
      for (const reply of replies) {
        void transport.send(reply).catch(() => undefined);
      }
    });
  });
}

// `flushUntil` here is `flushUntilWithRealDelay` (imported above) — its own doc comment
// explains why a real (not fake-timer) delay is needed each poll iteration.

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

/**
 * Advances fake time in `stepMs` increments, checking `condition` after each step, until it
 * is satisfied or `maxMs` total has elapsed. A single `heartbeatTimeoutMs`-sized advance (as
 * this test used to do) assumes the failure happens to land right at a heartbeat ping's
 * boundary; in the worst-case phase alignment, detection can take up to one more
 * `heartbeatIntervalMs` on top of `heartbeatTimeoutMs` before the next ping is even sent, so
 * a fixed single advance was intermittently too short (flaky). Polling in small steps up to a
 * generous ceiling removes the dependency on that phase alignment.
 */
async function advanceUntil(
  condition: () => boolean,
  maxMs: number,
  stepMs = 1_000
): Promise<void> {
  let elapsed = 0;
  while (elapsed < maxMs) {
    await jest.advanceTimersByTimeAsync(stepMs);
    elapsed += stepMs;
    for (let i = 0; i < 10; i++) {
      await jest.advanceTimersByTimeAsync(0);
    }
    if (condition()) return;
  }
}

function fileExistsWithContent(filePath: string, expected: string): boolean {
  if (!fsSync.existsSync(filePath)) return false;
  return fsSync.readFileSync(filePath, 'utf8') === expected;
}

describe('I3: notecove link --config multi-instance (two SDs, mixed local+ssh, per-destination crash containment)', () => {
  it('converges both SD entries concurrently and survives one destination’s target disappearing mid-run', async () => {
    const rootA = mkTempDir('root-a');
    const targetA = mkTempDir('target-a');
    const rootB = mkTempDir('root-b');
    const targetBGood = mkTempDir('target-b-good');
    const targetBBad = mkTempDir('target-b-bad');

    for (const dir of [rootA, targetA, rootB, targetBGood, targetBBad]) {
      fsSync.mkdirSync(path.join(dir, 'activity'), { recursive: true });
    }

    const disk = new NodeFileSystemAdapter();
    const io = noninteractiveIo();

    const remoteBFs = new MemoryFs();
    const remoteBBridge = new SyncAgentBridge({
      instanceId: 'remote-b',
      sds: new Map([['sd-b', { root: '', physicalFs: remoteBFs, logicalFs: remoteBFs }]]),
      watermarks: new LinkWatermarkRepository(new Database(':memory:')),
      sentOffsets: new LinkSentOffsetRepository(new Database(':memory:')),
    });
    (connectSshFrameTransport as jest.Mock).mockImplementation(() => {
      const pair = InMemoryTransport.createPair();
      wireRemotePump(remoteBBridge, pair.b);
      return Promise.resolve(pair.a);
    });

    const states = new Map<string, RemoteLinkState>();
    const onEvent = (sdId: string, host: string, event: SyncLinkEvent): void => {
      if (event.type === 'reconnect') {
        states.set(`${sdId}:${host}`, event.state);
      }
    };

    const entryA: LinkConfigSdEntry = {
      sdId: 'sd-a',
      root: rootA,
      dbPath: path.join(rootA, 'link.sqlite'),
      secretEnvVar: undefined,
      destinations: [
        { type: 'local', path: targetA, dbPath: path.join(rootA, 'target-a-db.sqlite') },
      ],
    };
    const entryB: LinkConfigSdEntry = {
      sdId: 'sd-b',
      root: rootB,
      dbPath: path.join(rootB, 'link.sqlite'),
      secretEnvVar: undefined,
      destinations: [
        { type: 'local', path: targetBGood, dbPath: path.join(rootB, 'target-b-good-db.sqlite') },
        {
          type: 'ssh',
          host: 'remote-b',
          remoteRoot: '/remote-b',
          remoteSdId: undefined,
          remoteDbPath: undefined,
        },
        { type: 'local', path: targetBBad, dbPath: path.join(rootB, 'target-b-bad-db.sqlite') },
      ],
    };

    let resultA: ConfigSdEntryRunResult | null = null;
    let resultB: ConfigSdEntryRunResult | null = null;

    try {
      [resultA, resultB] = await Promise.all([
        runConfigSdEntry(entryA, { disk, io, keystore: null, sshArgs: [], onEvent }),
        runConfigSdEntry(entryB, {
          disk,
          io,
          keystore: null,
          sshArgs: [],
          remoteNotecoveCommand: 'notecove', // skips ensureRemoteCliReady
          onEvent,
        }),
      ]);

      expect(resultA).not.toBeNull();
      expect(resultB).not.toBeNull();
      expect(resultA!.sessions).toHaveLength(1);
      // All three destinations survived setup (good local, ssh, bad local — "bad" only
      // fails once its target disappears at runtime below, not at setup time).
      expect(resultB!.sessions).toHaveLength(3);

      jest.useFakeTimers();

      for (const session of [...resultA!.sessions, ...resultB!.sessions]) session.start();
      for (let i = 0; i < 10; i++) {
        await jest.advanceTimersByTimeAsync(0);
      }

      const pathOnA = 'activity/a_1700000000000.log';
      fsSync.writeFileSync(path.join(rootA, pathOnA), textEncoder.encode('note|note-a1|1\n'));
      const pathOnB = 'activity/b_1700000000001.log';
      fsSync.writeFileSync(path.join(rootB, pathOnB), textEncoder.encode('note|note-b1|1\n'));

      await advanceAndSettle(DEFAULT_POLL_INTERVAL_MS);
      await flushUntil(
        () =>
          fileExistsWithContent(path.join(targetA, pathOnA), 'note|note-a1|1\n') &&
          fileExistsWithContent(path.join(targetBGood, pathOnB), 'note|note-b1|1\n') &&
          fileExistsWithContent(path.join(targetBBad, pathOnB), 'note|note-b1|1\n') &&
          remoteBFs.files.has(pathOnB)
      );

      // Cross-talk check: neither entry's data reached the other's destinations.
      expect(fsSync.existsSync(path.join(targetA, pathOnB))).toBe(false);
      expect(fsSync.existsSync(path.join(targetBGood, pathOnA))).toBe(false);
      expect(remoteBFs.files.has(pathOnA)).toBe(false);
      // The bad local target also received sd-b's data before it broke.
      expect(fileExistsWithContent(path.join(targetBBad, pathOnB), 'note|note-b1|1\n')).toBe(true);

      expect(states.get('sd-a:' + targetA)).toBe('connected');
      expect(states.get('sd-b:' + targetBGood)).toBe('connected');
      expect(states.get('sd-b:remote-b')).toBe('connected');
      expect(states.get('sd-b:' + targetBBad)).toBe('connected');

      // Crash containment: targetBBad's directory disappears out from under its live
      // session (same technique as D5's reconnect test) — simulating an unmounted
      // external/cloud-synced drive backing that one destination.
      fsSync.rmSync(targetBBad, { recursive: true, force: true });

      // heartbeatIntervalMs (10s) + heartbeatTimeoutMs (30s): the worst-case wait before a
      // ping sent *after* the removal can time out, regardless of where in the heartbeat
      // cycle the removal happened to land.
      await advanceUntil(() => states.get('sd-b:' + targetBBad) !== 'connected', 10_000 + 30_000);

      // Only the broken destination's session noticed anything — detected (not silently
      // ignored), but never thrown as an unhandled rejection that would crash the whole
      // `--config` process (nothing here awaits/rejects out of `runConfigSdEntry`).
      expect(states.get('sd-b:' + targetBBad)).not.toBe('connected');
      // Every sibling destination — the OTHER destination in the SAME entry, the ssh
      // destination in that same entry, AND the entirely separate SD entry — is
      // unaffected.
      expect(states.get('sd-b:' + targetBGood)).toBe('connected');
      expect(states.get('sd-b:remote-b')).toBe('connected');
      expect(states.get('sd-a:' + targetA)).toBe('connected');

      // New data after the crash still flows through every surviving destination.
      const pathOnA2 = 'activity/a_1700000000002.log';
      fsSync.writeFileSync(path.join(rootA, pathOnA2), textEncoder.encode('note|note-a2|1\n'));
      const pathOnB2 = 'activity/b_1700000000003.log';
      fsSync.writeFileSync(path.join(rootB, pathOnB2), textEncoder.encode('note|note-b2|1\n'));

      await advanceAndSettle(DEFAULT_POLL_INTERVAL_MS);
      await flushUntil(
        () =>
          fileExistsWithContent(path.join(targetA, pathOnA2), 'note|note-a2|1\n') &&
          fileExistsWithContent(path.join(targetBGood, pathOnB2), 'note|note-b2|1\n') &&
          remoteBFs.files.has(pathOnB2)
      );
      expect(fileExistsWithContent(path.join(targetA, pathOnA2), 'note|note-a2|1\n')).toBe(true);
      expect(fileExistsWithContent(path.join(targetBGood, pathOnB2), 'note|note-b2|1\n')).toBe(
        true
      );
      expect(remoteBFs.files.has(pathOnB2)).toBe(true);
    } finally {
      // Stop every session, and flush, WHILE fake timers are still active: `stop()`
      // closes the transport but doesn't await any fire-and-forget heartbeat/poll send
      // already in flight (same caveat as D5's teardown) — flushing here first, rather
      // than after `useRealTimers()`, keeps that leftover I/O from racing the directory
      // removal below in real time.
      const allSessions = [...(resultA?.sessions ?? []), ...(resultB?.sessions ?? [])];
      await Promise.all(allSessions.map((s) => s.stop()));
      for (let i = 0; i < 10; i++) {
        await jest.advanceTimersByTimeAsync(0);
      }
      jest.useRealTimers();
      resultA?.activityWatcher.close();
      resultB?.activityWatcher.close();
      for (const db of [...(resultA?.dbs ?? []), ...(resultB?.dbs ?? [])]) db.close();
      for (const dir of [rootA, targetA, rootB, targetBGood, targetBBad]) {
        fsSync.rmSync(dir, { recursive: true, force: true });
      }
    }
  }, 20_000); // two flushUntil waits for real fs I/O, each with a real-time retry budget
});
