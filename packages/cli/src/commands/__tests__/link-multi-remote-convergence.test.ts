/**
 * C8: `notecove link --ssh` orchestration (`createRemoteLinkSession` + `RemoteLinkSession`)
 * driving real `SyncAgentBridge`s for one local SD against TWO independent remotes, each
 * over its own `InMemoryTransport` pair — standing in for two real ssh-spawned
 * `notecove sync-agent` processes.
 *
 * Unlike the C5 "mock pipe" test (sync-agent-multi-instance.test.ts), which hand-rolls the
 * driver because `notecove link`'s orchestration didn't exist yet, this exercises the real
 * orchestration layer built in C6/C7: `RemoteLinkSession` on the local side (connect,
 * handshake, poll, heartbeat, reconnect-with-backoff) against a bare reactive pump on each
 * remote side — matching production, where `notecove sync-agent` itself never decides when
 * to look for new local work (see sync-agent-bridge.ts's module doc comment); only `link`
 * runs a session with its own polling cadence.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FileStats, FileSystemAdapter, Frame } from '@notecove/shared';
import Database from 'better-sqlite3';
import { LinkWatermarkRepository } from '../../sync/link-watermark-repository';
import { LinkSentOffsetRepository } from '../../sync/link-sent-offset-repository';
import { SyncAgentBridge } from '../../sync/sync-agent-bridge';
import { InMemoryTransport } from '../../sync/in-memory-transport';
import { DEFAULT_POLL_INTERVAL_MS } from '../../sync/remote-link-session';
import type { Transport } from '../../sync/transport';
import type { SyncBatchHeader } from '../../sync/sync-protocol';
import { createRemoteLinkSession, type RemoteLinkTarget } from '../link';

class MemoryFs implements FileSystemAdapter {
  readonly files = new Map<string, Uint8Array>();
  readonly dirs = new Set<string>();

  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.files.has(path) || this.dirs.has(path));
  }
  mkdir(path: string): Promise<void> {
    this.dirs.add(path);
    return Promise.resolve();
  }
  readFile(path: string): Promise<Uint8Array> {
    const data = this.files.get(path);
    if (!data) return Promise.reject(new Error(`ENOENT: ${path}`));
    return Promise.resolve(data.slice());
  }
  writeFile(path: string, data: Uint8Array): Promise<void> {
    this.files.set(path, data.slice());
    return Promise.resolve();
  }
  appendFile(path: string, data: Uint8Array): Promise<void> {
    const old = this.files.get(path) ?? new Uint8Array(0);
    const next = new Uint8Array(old.length + data.length);
    next.set(old, 0);
    next.set(data, old.length);
    this.files.set(path, next);
    return Promise.resolve();
  }
  deleteFile(path: string): Promise<void> {
    this.files.delete(path);
    return Promise.resolve();
  }
  listFiles(path: string): Promise<string[]> {
    // Models real-filesystem readdir semantics: returns the immediate child segment
    // under `path` for every file nested beneath it (not just exact direct children),
    // so `SyncAgentBridge`'s recursive `collectFiles` directory walk can descend through
    // sharded item paths the way it does against a real FileSystemAdapter.
    const prefix = path.endsWith('/') ? path : path + '/';
    const names = new Set<string>();
    for (const p of this.files.keys()) {
      if (!p.startsWith(prefix)) continue;
      const rest = p.slice(prefix.length);
      const slash = rest.indexOf('/');
      names.add(slash === -1 ? rest : rest.slice(0, slash));
    }
    return Promise.resolve([...names]);
  }
  joinPath(...segments: string[]): string {
    return segments
      .filter((s) => s.length > 0)
      .join('/')
      .replace(/\/+/g, '/');
  }
  basename(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1);
  }
  stat(path: string): Promise<FileStats> {
    const data = this.files.get(path);
    if (data)
      return Promise.resolve({ size: data.length, mtimeMs: 0, ctimeMs: 0, isDirectory: false });
    // No file at this exact path, but if some file is nested under it, treat it as an
    // implicit directory, matching real-filesystem stat semantics for a directory that
    // was never explicitly mkdir'd here, only implied by a nested writeFile.
    const prefix = path.endsWith('/') ? path : path + '/';
    for (const p of this.files.keys()) {
      if (p.startsWith(prefix))
        return Promise.resolve({ size: 0, mtimeMs: 0, ctimeMs: 0, isDirectory: true });
    }
    return Promise.reject(new Error(`ENOENT: ${path}`));
  }
  rename(oldPath: string, newPath: string): Promise<void> {
    const data = this.files.get(oldPath);
    if (!data) return Promise.reject(new Error(`ENOENT: ${oldPath}`));
    this.files.delete(oldPath);
    this.files.set(newPath, data);
    return Promise.resolve();
  }
}

const textEncoder = new TextEncoder();
const SD_ID = 'sd-shared';

function makeBridge(instanceId: string, fs: MemoryFs): SyncAgentBridge {
  return new SyncAgentBridge({
    instanceId,
    sds: new Map([[SD_ID, { root: '', physicalFs: fs, logicalFs: fs }]]),
    watermarks: new LinkWatermarkRepository(new Database(':memory:')),
    sentOffsets: new LinkSentOffsetRepository(new Database(':memory:')),
  });
}

/** Mirrors `pumpFrames`/`runSyncAgent`: a bare reactive pump with no polling of its own. */
function wireRemotePump(bridge: SyncAgentBridge, transport: InMemoryTransport): void {
  transport.onMessage((frame: Frame) => {
    void bridge.handleFrame(frame).then((replies) => {
      for (const reply of replies) {
        void transport.send(reply).catch(() => undefined);
      }
    });
  });
}

/**
 * A `connect` factory that creates a brand-new `InMemoryTransport` pair on every call —
 * required because `RemoteLinkSession.attemptConnect()` calls `connect()` fresh on every
 * reconnect, so a single reused pair would never "come back" after a simulated failure.
 * `capture.current` always holds the local-side transport from the most recent call, so a
 * test can reach in and call `simulateFailure()` on whichever connection is live right now.
 */
function makeConnectFactory(
  remoteBridge: SyncAgentBridge,
  capture: { current: InMemoryTransport | null }
): () => Promise<Transport> {
  return () => {
    const pair = InMemoryTransport.createPair();
    wireRemotePump(remoteBridge, pair.b);
    capture.current = pair.a;
    return Promise.resolve(pair.a);
  };
}

function target(sshHost: string): RemoteLinkTarget {
  return { sshHost, remoteRoot: `/${sshHost}`, remoteSdId: SD_ID, remoteDbPath: undefined };
}

describe('C8: notecove link orchestration converges one local SD against two independent remotes', () => {
  it('fans local data out to both remotes and fans each remote’s data in, without cross-talk, even when both sides already hold unsynced content before the first link (cold start)', async () => {
    jest.useFakeTimers();
    try {
      const localFs = new MemoryFs();
      const remote1Fs = new MemoryFs();
      const remote2Fs = new MemoryFs();

      // Cold start: substantial, independently-created content on every side before the
      // very first connection — not just an incremental trickle.
      const localPath = 'activity/local_1700000000000.log';
      await localFs.writeFile(localPath, textEncoder.encode('note|note-local|1\n'));

      const remote1Path = 'activity/remote1_1700000000001.log';
      await remote1Fs.writeFile(remote1Path, textEncoder.encode('note|note-r1|1\n'));
      const metaPath = 'notes/n/o/note-r1/attachments/attach1.meta.json';
      await remote1Fs.writeFile(metaPath, textEncoder.encode('{"filename":"a.png"}'));
      const imagePath = 'notes/n/o/note-r1/attachments/attach1.png';
      await remote1Fs.writeFile(imagePath, textEncoder.encode('fake-bytes'));
      await remote1Fs.appendFile(remote1Path, textEncoder.encode('media-note|note-r1|attach1\n'));

      const remote2Path = 'activity/remote2_1700000000002.log';
      await remote2Fs.writeFile(remote2Path, textEncoder.encode('note|note-r2|1\n'));

      const localBridge1 = makeBridge('local', localFs);
      const localBridge2 = makeBridge('local', localFs);
      const remote1Bridge = makeBridge('remote-1', remote1Fs);
      const remote2Bridge = makeBridge('remote-2', remote2Fs);

      const capture1: { current: InMemoryTransport | null } = { current: null };
      const capture2: { current: InMemoryTransport | null } = { current: null };

      const session1 = createRemoteLinkSession(target('r1'), {
        bridge: localBridge1,
        connect: makeConnectFactory(remote1Bridge, capture1),
        localInstanceId: 'local',
        localSdId: SD_ID,
      });
      const session2 = createRemoteLinkSession(target('r2'), {
        bridge: localBridge2,
        connect: makeConnectFactory(remote2Bridge, capture2),
        localInstanceId: 'local',
        localSdId: SD_ID,
      });

      session1.start();
      session2.start();

      // Let the initial handshake round trip fully settle before advancing to the first
      // poll tick — jumping the clock straight to the poll interval can fire it while the
      // handshake's own promise chain is still mid-flight, racing bridge.handleFrame's
      // requirePeer() check.
      await jest.advanceTimersByTimeAsync(0);

      // Then at least one full poll interval so each side's sync-request is answered and
      // the resulting batch applied and acked. Two independent sessions' promise chains
      // settle over different numbers of microtask hops (e.g. remote1's attachment
      // resolution takes more hops than remote2's single-file batch), and a single
      // advanceTimersByTimeAsync call doesn't loop until every chain is fully quiescent —
      // so follow it with a few zero-width advances to drain any stragglers.
      await jest.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
      for (let i = 0; i < 10; i++) {
        await jest.advanceTimersByTimeAsync(0);
      }

      expect(session1.getState()).toBe('connected');
      expect(session2.getState()).toBe('connected');

      // Local received both remotes' data.
      expect(localFs.files.has(remote1Path)).toBe(true);
      expect(localFs.files.has(remote2Path)).toBe(true);
      expect(localFs.files.has(metaPath)).toBe(true);
      expect(localFs.files.has(imagePath)).toBe(true);

      // Each remote received local's data.
      expect(remote1Fs.files.has(localPath)).toBe(true);
      expect(remote2Fs.files.has(localPath)).toBe(true);

      // No cross-talk between the two remotes — they were never connected to each other.
      expect(remote1Fs.files.has(remote2Path)).toBe(false);
      expect(remote2Fs.files.has(remote1Path)).toBe(false);

      await session1.stop();
      await session2.stop();
    } finally {
      jest.useRealTimers();
    }
  });

  it('reconnects and still converges after a simulated dropped connection on one remote, without disturbing the other remote', async () => {
    jest.useFakeTimers();
    try {
      const localFs = new MemoryFs();
      const remote1Fs = new MemoryFs();
      const remote2Fs = new MemoryFs();

      const localBridge1 = makeBridge('local', localFs);
      const localBridge2 = makeBridge('local', localFs);
      const remote1Bridge = makeBridge('remote-1', remote1Fs);
      const remote2Bridge = makeBridge('remote-2', remote2Fs);

      const capture1: { current: InMemoryTransport | null } = { current: null };
      const capture2: { current: InMemoryTransport | null } = { current: null };

      const session1 = createRemoteLinkSession(target('r1'), {
        bridge: localBridge1,
        connect: makeConnectFactory(remote1Bridge, capture1),
        localInstanceId: 'local',
        localSdId: SD_ID,
      });
      const session2 = createRemoteLinkSession(target('r2'), {
        bridge: localBridge2,
        connect: makeConnectFactory(remote2Bridge, capture2),
        localInstanceId: 'local',
        localSdId: SD_ID,
      });

      session1.start();
      session2.start();
      await jest.advanceTimersByTimeAsync(0);
      expect(session1.getState()).toBe('connected');
      expect(session2.getState()).toBe('connected');

      // Unsynced work is pending on both sides of remote 1's link when the connection
      // drops — nothing has been exchanged for it yet.
      const localPath = 'activity/local_1700000000000.log';
      await localFs.writeFile(localPath, textEncoder.encode('note|note-local|1\n'));
      const remote1Path = 'activity/remote1_1700000000001.log';
      await remote1Fs.writeFile(remote1Path, textEncoder.encode('note|note-r1|1\n'));

      // Remote 2 also has pending work, as a control: its link must proceed on its own
      // normal schedule, unaffected by remote 1's failure.
      const remote2Path = 'activity/remote2_1700000000002.log';
      await remote2Fs.writeFile(remote2Path, textEncoder.encode('note|note-r2|1\n'));

      capture1.current?.simulateFailure(new Error('ssh: broken pipe'));
      await jest.advanceTimersByTimeAsync(0);

      expect(session1.getState()).toBe('reconnecting');
      expect(session2.getState()).toBe('connected');

      // Advance through remote 1's backoff reconnect, then a full poll interval so both
      // links exchange their pending data. A few extra zero-width advances drain any
      // promise-chain stragglers left over from independent per-session microtask depths
      // (see the comment in the previous test).
      await jest.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
      await jest.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
      for (let i = 0; i < 10; i++) {
        await jest.advanceTimersByTimeAsync(0);
      }

      expect(session1.getState()).toBe('connected');
      expect(session2.getState()).toBe('connected');
      expect(session2.getReconnectAttempt()).toBe(0);

      expect(localFs.files.has(remote1Path)).toBe(true);
      expect(remote1Fs.files.has(localPath)).toBe(true);
      expect(localFs.files.has(remote2Path)).toBe(true);
      expect(remote2Fs.files.has(localPath)).toBe(true);

      await session1.stop();
      await session2.stop();
    } finally {
      jest.useRealTimers();
    }
  });

  it('resumes correctly after a simulated notecove-link process restart (kill -9), with no data loss and no duplicate resend of already-ACKed data', async () => {
    jest.useFakeTimers();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-link-restart-'));
    const dbPath = path.join(tmpDir, 'link.db');
    try {
      const localFs = new MemoryFs();
      const remoteFs = new MemoryFs();
      const localInstanceId = 'local';

      const localPath = 'activity/local_1700000000000.log';
      const firstLine = 'note|note-local|1\n';
      await localFs.writeFile(localPath, textEncoder.encode(firstLine));

      // The only things that survive a real `notecove link` process crash: the sqlite
      // db file (link_watermarks/link_sent_offsets, opened the same way `setupSyncAgent`
      // does, via one shared `Database(dbPath)` for both repositories) and the SD's own
      // files on disk. Everything else — the bridge's in-memory pendingOffers/lastAcks,
      // the session, the transport — is gone and rebuilt fresh on relaunch.
      let db = new Database(dbPath);
      const makeLocalBridge = (): SyncAgentBridge =>
        new SyncAgentBridge({
          instanceId: localInstanceId,
          sds: new Map([[SD_ID, { root: '', physicalFs: localFs, logicalFs: localFs }]]),
          watermarks: new LinkWatermarkRepository(db),
          sentOffsets: new LinkSentOffsetRepository(db),
        });
      let localBridge = makeLocalBridge();
      const remoteBridge = makeBridge('remote-1', remoteFs);

      const capture: { current: InMemoryTransport | null } = { current: null };
      let session = createRemoteLinkSession(target('r1'), {
        bridge: localBridge,
        connect: makeConnectFactory(remoteBridge, capture),
        localInstanceId,
        localSdId: SD_ID,
      });

      session.start();
      await jest.advanceTimersByTimeAsync(0);
      await jest.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
      for (let i = 0; i < 10; i++) {
        await jest.advanceTimersByTimeAsync(0);
      }

      expect(session.getState()).toBe('connected');
      expect(remoteFs.files.has(localPath)).toBe(true);
      const bytesSentBeforeCrash = textEncoder.encode(firstLine).length;
      expect((await remoteFs.stat(localPath)).size).toBe(bytesSentBeforeCrash);

      // Crash: close the db handle and drop every other in-memory object. No
      // session.stop() — a real kill -9 runs no graceful-shutdown code at all.
      db.close();

      // New local work happens before the process is relaunched — this must not be lost.
      const secondLine = 'note|note-local-2|2\n';
      await localFs.appendFile(localPath, textEncoder.encode(secondLine));

      // Relaunch: reopen the SAME db file and build entirely fresh objects.
      db = new Database(dbPath);
      localBridge = makeLocalBridge();

      const sentToRemote: Frame[] = [];
      session = createRemoteLinkSession(target('r1'), {
        bridge: localBridge,
        connect: () => {
          const pair = InMemoryTransport.createPair();
          wireRemotePump(remoteBridge, pair.b);
          pair.b.onMessage((frame) => sentToRemote.push(frame));
          return Promise.resolve(pair.a);
        },
        localInstanceId,
        localSdId: SD_ID,
      });

      session.start();
      await jest.advanceTimersByTimeAsync(0);
      await jest.advanceTimersByTimeAsync(DEFAULT_POLL_INTERVAL_MS);
      for (let i = 0; i < 10; i++) {
        await jest.advanceTimersByTimeAsync(0);
      }

      expect(session.getState()).toBe('connected');

      // No data loss: the remote ends up with the full, concatenated content, not just
      // what it had before the crash.
      const remoteContent = new TextDecoder().decode(remoteFs.files.get(localPath));
      expect(remoteContent).toBe(firstLine + secondLine);

      // No duplicate resend of already-ACKed data: the post-restart sync-batch must offer
      // only the new tail, starting at the byte offset already acked before the crash —
      // not from offset 0, which would mean the restart forgot the persisted
      // link_sent_offsets row and re-sent bytes the remote already has.
      const batchFrame = sentToRemote.find(
        (f) => (f.header as SyncBatchHeader).type === 'sync-batch'
      );
      expect(batchFrame).toBeDefined();
      const fileRef = (batchFrame!.header as SyncBatchHeader).files.find(
        (file) => file.path === localPath
      );
      expect(fileRef).toBeDefined();
      expect(fileRef!.offset).toBe(bytesSentBeforeCrash);
      expect(fileRef!.len).toBe(textEncoder.encode(secondLine).length);

      await session.stop();
      db.close();
    } finally {
      jest.useRealTimers();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
