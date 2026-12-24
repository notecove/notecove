/**
 * C5: two independent `SyncAgentBridge` instances — standing in for two real
 * `notecove sync-agent` processes on separate machines — exchanging real encoded wire
 * frames over a "mock pipe" (plain byte arrays passed through `encodeFrame`/
 * `tryDecodeFrame`, exactly as a real ssh stdio pipe would carry them).
 *
 * `notecove link`'s orchestration (handshake-driven diffing, periodic polling) is not
 * built yet (C6/C7), so this test's driver plays that role by hand: it decides what to
 * send and when, and only relays a frame from one bridge into the other when a real
 * `link` process would do the analogous thing. In particular it does NOT blindly
 * auto-forward every reply back into the other bridge — `handleHandshake` always
 * replies to any inbound handshake frame (see sync-agent-bridge.ts), so naively wiring
 * both bridges' output straight into each other's input would ping-pong forever. A real
 * driver consumes a handshake reply for its watermark info and moves on to the next
 * protocol step rather than feeding it back in; this test does the same.
 */

import type { FileStats, FileSystemAdapter } from '@notecove/shared';
import { encodeFrame, tryDecodeFrame, type Frame } from '@notecove/shared';
import Database from 'better-sqlite3';
import { LinkWatermarkRepository } from '../link-watermark-repository';
import { LinkSentOffsetRepository } from '../link-sent-offset-repository';
import { SyncAgentBridge } from '../sync-agent-bridge';
import type {
  HandshakeHeader,
  SyncBatchHeader,
  AckHeader,
  SyncRequestHeader,
} from '../sync-protocol';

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
    const prefix = path.endsWith('/') ? path : path + '/';
    const names: string[] = [];
    let dirExists = path === '' || this.dirs.has(path);
    for (const p of this.files.keys()) {
      if (!p.startsWith(prefix)) continue;
      dirExists = true;
      const rest = p.slice(prefix.length);
      if (!rest.includes('/')) names.push(rest);
    }
    for (const d of this.dirs) {
      if (d.startsWith(prefix)) dirExists = true;
    }
    // See sync-agent-bridge.test.ts's MemoryFs for why a never-created directory must
    // throw rather than resolve to `[]` (gh#111 empty-leaf-directory detection relies on
    // the distinction between "doesn't exist" and "exists but is empty").
    if (!dirExists) return Promise.reject(new Error(`ENOENT: ${path}`));
    return Promise.resolve(names);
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
    if (!data) return Promise.reject(new Error(`ENOENT: ${path}`));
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

function makeRepo(): LinkWatermarkRepository {
  return new LinkWatermarkRepository(new Database(':memory:'));
}

function makeSentOffsets(): LinkSentOffsetRepository {
  return new LinkSentOffsetRepository(new Database(':memory:'));
}

/** Round-trips a frame through the real wire format, as a mock pipe would carry it. */
function overThePipe(frame: Frame): Frame {
  const wire = encodeFrame(frame.header, frame.payload);
  const decoded = tryDecodeFrame(wire, 0);
  if (!decoded) throw new Error('frame did not round-trip through the wire format');
  return decoded.frame;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

describe('C5: two sync-agent processes converge via a mock pipe', () => {
  it('exchanges a handshake, then propagates a batch each direction with correct acks', async () => {
    const fsA = new MemoryFs();
    const fsB = new MemoryFs();
    const repoA = makeRepo();
    const repoB = makeRepo();
    const bridgeA = new SyncAgentBridge({
      instanceId: 'host-a',
      sds: new Map([['shared-sd', { root: '', physicalFs: fsA, logicalFs: fsA }]]),
      watermarks: repoA,
      sentOffsets: makeSentOffsets(),
    });
    const bridgeB = new SyncAgentBridge({
      instanceId: 'host-b',
      sds: new Map([['shared-sd', { root: '', physicalFs: fsB, logicalFs: fsB }]]),
      watermarks: repoB,
      sentOffsets: makeSentOffsets(),
    });

    // --- Handshake: A announces itself to B over the pipe; B's reply travels back. ---
    const helloFromA: Frame = {
      header: { type: 'handshake', instanceId: 'host-a', sdIds: ['shared-sd'], watermarks: {} },
      payload: new Uint8Array(0),
    };
    const bReplies = await bridgeB.handleFrame(overThePipe(helloFromA));
    expect(bReplies).toHaveLength(1);
    const bHandshakeReply = bReplies[0].header as HandshakeHeader;
    expect(bHandshakeReply).toEqual({
      type: 'handshake',
      instanceId: 'host-b',
      sdIds: ['shared-sd'],
      watermarks: { 'shared-sd': { activitySeq: 0, deletionSeq: 0 } },
      // gh#111 code review: capability negotiation -- the bridge's own handshake reply
      // advertises this build's supported frame types.
      capabilities: ['verify', 'diagnostic'],
    });

    // The driver feeds B's handshake reply into A once, so A also learns of its peer —
    // mirroring what a real two-sided link would do — but does not forward A's own
    // reply-to-that-reply any further (see the module doc comment on why).
    const aReplies = await bridgeA.handleFrame(overThePipe(bReplies[0]));
    expect(aReplies).toHaveLength(1);

    // --- A has new local data: an activity-log file with one entry at sequence 3. ---
    const pathOnA = 'activity/profile1_instance1_1700000000000.log';
    const contentFromA = textEncoder.encode('note|note-1|3\n');
    await fsA.writeFile(pathOnA, contentFromA);

    const batchAtoB: Frame = {
      header: {
        type: 'sync-batch',
        sdId: 'shared-sd',
        files: [{ path: pathOnA, offset: 0, len: contentFromA.length }],
        dirs: [],
      } satisfies SyncBatchHeader,
      payload: contentFromA,
    };
    const ackFromB = await bridgeB.handleFrame(overThePipe(batchAtoB));
    expect(ackFromB).toHaveLength(1);
    const ackFromBHeader = ackFromB[0].header as AckHeader;
    expect(ackFromBHeader).toEqual({
      type: 'ack',
      sdId: 'shared-sd',
      watermark: { activitySeq: 3, deletionSeq: 0 },
    });

    // The file physically exists on B's "machine" now, byte-for-byte.
    expect(fsB.files.get(pathOnA)).toEqual(contentFromA);
    expect(textDecoder.decode(fsB.files.get(pathOnA))).toBe('note|note-1|3\n');
    expect(repoB.getWatermark('host-a', 'shared-sd')).toEqual(
      expect.objectContaining({ activitySeq: 3, deletionSeq: 0 })
    );

    // The ack travels back to A, which records it for this connection.
    const aAfterAck = await bridgeA.handleFrame(overThePipe(ackFromB[0]));
    expect(aAfterAck).toEqual([]);
    expect(bridgeA.getLastAck('shared-sd')).toEqual({ activitySeq: 3, deletionSeq: 0 });

    // --- Mirror in the other direction: B has its own new local data. ---
    const pathOnB = 'activity/profile2_instance2_1700000000001.log';
    const contentFromB = textEncoder.encode('note|note-2|7\n');
    await fsB.writeFile(pathOnB, contentFromB);

    const batchBtoA: Frame = {
      header: {
        type: 'sync-batch',
        sdId: 'shared-sd',
        files: [{ path: pathOnB, offset: 0, len: contentFromB.length }],
        dirs: [],
      } satisfies SyncBatchHeader,
      payload: contentFromB,
    };
    const ackFromA = await bridgeA.handleFrame(overThePipe(batchBtoA));
    expect(ackFromA).toHaveLength(1);
    expect(ackFromA[0].header).toEqual({
      type: 'ack',
      sdId: 'shared-sd',
      watermark: { activitySeq: 7, deletionSeq: 0 },
    });

    expect(fsA.files.get(pathOnB)).toEqual(contentFromB);
    expect(repoA.getWatermark('host-b', 'shared-sd')).toEqual(
      expect.objectContaining({ activitySeq: 7, deletionSeq: 0 })
    );

    const bAfterAck = await bridgeB.handleFrame(overThePipe(ackFromA[0]));
    expect(bAfterAck).toEqual([]);
    expect(bridgeB.getLastAck('shared-sd')).toEqual({ activitySeq: 7, deletionSeq: 0 });
  });

  it('converges bidirectionally purely via sync-request/sync-batch/ack, including a resend after a dropped ack', async () => {
    const fsA = new MemoryFs();
    const fsB = new MemoryFs();
    const sentOffsetsA = makeSentOffsets();
    const sentOffsetsB = makeSentOffsets();
    const bridgeA = new SyncAgentBridge({
      instanceId: 'host-a',
      sds: new Map([['shared-sd', { root: '', physicalFs: fsA, logicalFs: fsA }]]),
      watermarks: makeRepo(),
      sentOffsets: sentOffsetsA,
    });
    const bridgeB = new SyncAgentBridge({
      instanceId: 'host-b',
      sds: new Map([['shared-sd', { root: '', physicalFs: fsB, logicalFs: fsB }]]),
      watermarks: makeRepo(),
      sentOffsets: sentOffsetsB,
    });

    // Handshake both ways so each side knows its peer.
    const bReplies = await bridgeB.handleFrame(
      overThePipe({
        header: { type: 'handshake', instanceId: 'host-a', sdIds: ['shared-sd'], watermarks: {} },
        payload: new Uint8Array(0),
      })
    );
    await bridgeA.handleFrame(overThePipe(bReplies[0]));

    // A has new local data; B asks for it via sync-request.
    const pathOnA = 'activity/profile1_instance1_1700000000000.log';
    const contentFromA = textEncoder.encode('note|note-1|3\n');
    await fsA.writeFile(pathOnA, contentFromA);

    const syncRequestHeader: SyncRequestHeader = { type: 'sync-request', sdId: 'shared-sd' };
    const aOffer = await bridgeA.handleFrame(
      overThePipe({ header: syncRequestHeader, payload: new Uint8Array(0) })
    );
    expect(aOffer).toHaveLength(2);
    const batchFrame = aOffer[0];
    expect(batchFrame.header).toEqual({
      type: 'sync-batch',
      sdId: 'shared-sd',
      files: [{ path: pathOnA, offset: 0, len: contentFromA.length }],
      dirs: [],
    });

    // The batch frame is relayed to B, which applies it and acks.
    const bAfterBatch = await bridgeB.handleFrame(overThePipe(batchFrame));
    expect(bAfterBatch).toHaveLength(1);
    expect(textDecoder.decode(fsB.files.get(pathOnA))).toBe('note|note-1|3\n');

    // Before the ack makes it back to A (connection drop), B re-requests sync — A must
    // resend the SAME offer rather than conclude it has nothing new.
    const aResend = await bridgeA.handleFrame(
      overThePipe({ header: syncRequestHeader, payload: new Uint8Array(0) })
    );
    expect(aResend[0]).toEqual(batchFrame);
    expect(sentOffsetsA.getAllSentOffsets('host-b', 'shared-sd').size).toBe(0);

    // Re-applying the resent batch on B is a no-op (fully redundant), not an error.
    const bAfterResend = await bridgeB.handleFrame(overThePipe(aResend[0]));
    expect(bAfterResend).toHaveLength(1);
    expect(textDecoder.decode(fsB.files.get(pathOnA))).toBe('note|note-1|3\n');

    // Now the ack actually arrives — A commits the sent-offset and a further
    // sync-request has nothing new to offer.
    await bridgeA.handleFrame(overThePipe(bAfterResend[0]));
    expect(sentOffsetsA.getSentOffset('host-b', 'shared-sd', pathOnA)).toBe(contentFromA.length);

    const aNothingNew = await bridgeA.handleFrame(
      overThePipe({ header: syncRequestHeader, payload: new Uint8Array(0) })
    );
    expect(aNothingNew).toEqual([
      { header: { type: 'sync-response', sdId: 'shared-sd' }, payload: new Uint8Array(0) },
    ]);
  });
});
