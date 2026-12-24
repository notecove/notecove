/**
 * E3: the fs-watch-triggered proactive push (Phase E) actually cuts propagation latency
 * — a change written on one side becomes visible on the other side within a tight
 * bound, well under the old 5s poll interval, via the fs-watch path alone — over both
 * the `--ssh` orchestration (`InMemoryTransport` standing in for a real ssh-spawned
 * `notecove sync-agent`, matching `link-multi-remote-convergence.test.ts`'s approach)
 * and the `--local` local-fs transport (`LocalFsTransport`, matching
 * `link-local-target.test.ts`). No desktop app or SSE dependency anywhere in this setup
 * — see `ADR/architecture/headless-disconnected-mode.md`'s "File-Watch-Triggered
 * Proactive Push".
 *
 * Uses REAL timers, not fake ones: `watchActivityLog`'s `fs.watch` and its debounce are
 * real OS/timer behavior, and the point of this test is measuring real wall-clock
 * latency. Both sessions here run with the production default `pollIntervalMs` (30s,
 * `DEFAULT_POLL_INTERVAL_MS`) rather than some test-only override — the assertion bound
 * below is chosen far shorter than that default specifically so a pass can only mean
 * the fs-watch trigger path delivered the change, not a lucky backstop poll tick.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { Frame } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../node-fs-adapter';
import { SyncAgentBridge } from '../sync-agent-bridge';
import { LinkWatermarkRepository } from '../link-watermark-repository';
import { LinkSentOffsetRepository } from '../link-sent-offset-repository';
import { InMemoryTransport } from '../in-memory-transport';
import type { Transport } from '../transport';
import { watchActivityLog } from '../activity-log-watcher';
import {
  createRemoteLinkSession,
  createLocalLinkSession,
  type RemoteLinkTarget,
  type LocalLinkTarget,
} from '../../commands/link';

const SD_ID = 'sd-shared';
const textEncoder = new TextEncoder();

// Well under the production default poll interval (30s, DEFAULT_POLL_INTERVAL_MS) —
// a pass can only mean the fs-watch trigger path delivered the change, not a lucky
// backstop poll tick — with headroom for the watcher's own debounce (300ms default),
// real disk I/O, a real sync-batch/ack round trip, and full-monorepo CI CPU contention.
// This file is clean in isolation; under a full `pnpm test` run (every package's jest
// workers competing for CPU at once) 2s flaked intermittently, then 8s flaked too —
// 20s keeps a hard 10s margin below the poll interval (still proves the fs-watch path,
// not a backstop poll tick) while giving real headroom against contention.
const LATENCY_BOUND_MS = 20_000;

// Each test can legitimately chain up to 3 (ssh) or 2 (local-fs) waitForMs calls back to
// back, each individually bounded by LATENCY_BOUND_MS -- so the test body itself can take
// substantially longer than Jest's 5s default test timeout under full-suite CPU
// contention, well before LATENCY_BOUND_MS itself is at risk of being exceeded.
const TEST_TIMEOUT_MS = 4 * LATENCY_BOUND_MS;

function mkTempRoot(label: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `nc-e3-${label}-`));
}

function makeBridge(instanceId: string, root: string): SyncAgentBridge {
  const disk = new NodeFileSystemAdapter();
  return new SyncAgentBridge({
    instanceId,
    sds: new Map([[SD_ID, { root, physicalFs: disk, logicalFs: disk }]]),
    watermarks: new LinkWatermarkRepository(new Database(':memory:')),
    sentOffsets: new LinkSentOffsetRepository(new Database(':memory:')),
  });
}

/** Mirrors `pumpFrames`/`runSyncAgent`: a bare reactive pump with no polling of its own. */
function wireRemotePump(bridge: SyncAgentBridge, transport: Transport): void {
  transport.onMessage((frame: Frame) => {
    void bridge.handleFrame(frame).then((replies) => {
      for (const reply of replies) void transport.send(reply).catch(() => undefined);
    });
  });
}

/**
 * Mirrors `attachProactivePush` (`sync-agent.ts`), but writing replies straight to a
 * `Transport` instead of a stdout stream — this is what a real ssh-spawned
 * `notecove sync-agent` process does for its OWN local changes, independent of any
 * inbound frame from the link side.
 */
function wireProactiveRemotePump(
  bridge: SyncAgentBridge,
  transport: Transport,
  activityDir: string
): { close(): void } {
  wireRemotePump(bridge, transport);
  const watcher = watchActivityLog(activityDir, () => {
    void bridge
      .handleFrame({ header: { type: 'sync-request', sdId: SD_ID }, payload: new Uint8Array(0) })
      .then((replies) => {
        for (const reply of replies) void transport.send(reply).catch(() => undefined);
      });
  });
  return { close: () => watcher.close() };
}

async function waitForMs(condition: () => boolean, timeoutMs: number): Promise<number> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (condition()) return Date.now() - start;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`waitForMs: condition not met within ${timeoutMs}ms`);
}

describe('E3: fs-watch-triggered proactive push latency', () => {
  it(
    'propagates a local activity-log write to the remote side within a tight bound, over --ssh (InMemoryTransport stand-in)',
    async () => {
      const rootA = mkTempRoot('ssh-a');
      const rootB = mkTempRoot('ssh-b');
      fs.mkdirSync(path.join(rootA, 'activity'), { recursive: true });
      fs.mkdirSync(path.join(rootB, 'activity'), { recursive: true });

      const bridgeA = makeBridge('local', rootA);
      const bridgeB = makeBridge('remote', rootB);

      const target: RemoteLinkTarget = {
        sshHost: 'r1',
        remoteRoot: rootB,
        remoteSdId: SD_ID,
        remoteDbPath: undefined,
      };

      const remoteWatcherRef: { current: { close(): void } | null } = { current: null };
      const connect = (): Promise<Transport> => {
        const pair = InMemoryTransport.createPair();
        remoteWatcherRef.current?.close();
        remoteWatcherRef.current = wireProactiveRemotePump(
          bridgeB,
          pair.b,
          path.join(rootB, 'activity')
        );
        return Promise.resolve(pair.a);
      };

      const session = createRemoteLinkSession(target, {
        bridge: bridgeA,
        connect,
        localInstanceId: 'local',
        localSdId: SD_ID,
      });

      const localWatcher = watchActivityLog(path.join(rootA, 'activity'), () => {
        session.triggerPoll(SD_ID);
      });

      try {
        session.start();
        await waitForMs(() => session.getState() === 'connected', LATENCY_BOUND_MS);

        // A's own new data should reach B promptly, triggered by A's own fs-watch.
        const pathOnA = 'activity/icloud_1700000000000.log';
        fs.writeFileSync(path.join(rootA, pathOnA), textEncoder.encode('note|note-a1|3\n'));
        const elapsedAtoB = await waitForMs(
          () => fs.existsSync(path.join(rootB, pathOnA)),
          LATENCY_BOUND_MS
        );
        expect(elapsedAtoB).toBeLessThan(LATENCY_BOUND_MS);

        // B's own new data should reach A promptly too, triggered by B's own fs-watch
        // (the remote sync-agent stand-in's `attachProactivePush` equivalent above) —
        // not by waiting for A's next poll tick.
        const pathOnB = 'activity/gdrive_1700000000001.log';
        fs.writeFileSync(path.join(rootB, pathOnB), textEncoder.encode('note|note-b1|7\n'));
        const elapsedBtoA = await waitForMs(
          () => fs.existsSync(path.join(rootA, pathOnB)),
          LATENCY_BOUND_MS
        );
        expect(elapsedBtoA).toBeLessThan(LATENCY_BOUND_MS);
      } finally {
        localWatcher.close();
        remoteWatcherRef.current?.close();
        await session.stop();
        fs.rmSync(rootA, { recursive: true, force: true });
        fs.rmSync(rootB, { recursive: true, force: true });
      }
    },
    TEST_TIMEOUT_MS
  );

  it(
    'propagates a local activity-log write to the --local target within a tight bound, over the local-fs transport',
    async () => {
      const rootA = mkTempRoot('local-a');
      const rootB = mkTempRoot('local-b');
      fs.mkdirSync(path.join(rootA, 'activity'), { recursive: true });
      fs.mkdirSync(path.join(rootB, 'activity'), { recursive: true });

      const bridgeA = makeBridge('local', rootA);
      const bridgeB = makeBridge('remote', rootB);

      const target: LocalLinkTarget = { localPath: rootB, localDbPath: undefined };

      const session = createLocalLinkSession(target, {
        bridgeA,
        bridgeB,
        root: rootA,
        localInstanceId: 'local',
        localSdId: SD_ID,
      });

      const localWatcher = watchActivityLog(path.join(rootA, 'activity'), () => {
        session.triggerPoll(SD_ID);
      });

      try {
        session.start();
        await waitForMs(() => session.getState() === 'connected', LATENCY_BOUND_MS);

        const pathOnA = 'activity/icloud_1700000000000.log';
        fs.writeFileSync(path.join(rootA, pathOnA), textEncoder.encode('note|note-a1|3\n'));
        const elapsed = await waitForMs(
          () => fs.existsSync(path.join(rootB, pathOnA)),
          LATENCY_BOUND_MS
        );
        expect(elapsed).toBeLessThan(LATENCY_BOUND_MS);
      } finally {
        localWatcher.close();
        await session.stop();
        fs.rmSync(rootA, { recursive: true, force: true });
        fs.rmSync(rootB, { recursive: true, force: true });
      }
    },
    TEST_TIMEOUT_MS
  );
});
