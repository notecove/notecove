/**
 * D3: multi-instance bidirectional convergence between two local-fs SD paths
 * (`notecove link --local <path>`), each treated as its own peer instance with its own
 * instanceId (ADR/architecture/headless-disconnected-mode.md, "Local-fs Transport
 * (Same-Machine Replication)") — e.g. one path backed by an iCloud Drive mount, the
 * other by a Google Drive mount, on the same machine.
 *
 * `--local`'s own CLI/session orchestration is D5, not built yet, so this test's driver
 * plays that role by hand against the real `LocalFsTransport` + `SyncAgentBridge`
 * pieces built in D1/D2 — mirroring D1's driveHandshake/sync-round pattern (itself
 * mirroring C5, written before C6/C7's orchestration existed) rather than C8's
 * `createRemoteLinkSession`.
 */

import * as fsSync from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import type { Frame } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../node-fs-adapter';
import { LinkWatermarkRepository } from '../link-watermark-repository';
import { LinkSentOffsetRepository } from '../link-sent-offset-repository';
import { SyncAgentBridge } from '../sync-agent-bridge';
import { LocalFsTransport } from '../local-fs-transport';
import type { Transport } from '../transport';
import type { SyncBatchHeader, SyncRequestHeader } from '../sync-protocol';

const SD_ID = 'shared-sd';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function mkTempSdRoot(label: string): string {
  return fsSync.mkdtempSync(path.join(os.tmpdir(), `nc-local-fs-multi-${label}-`));
}

function rmTempSdRoot(root: string): void {
  fsSync.rmSync(root, { recursive: true, force: true });
}

function makeRepo(db: InstanceType<typeof Database>): LinkWatermarkRepository {
  return new LinkWatermarkRepository(db);
}

function makeSentOffsets(db: InstanceType<typeof Database>): LinkSentOffsetRepository {
  return new LinkSentOffsetRepository(db);
}

function buildBridge(
  instanceId: string,
  root: string,
  db: InstanceType<typeof Database>
): SyncAgentBridge {
  const fs = new NodeFileSystemAdapter();
  return new SyncAgentBridge({
    instanceId,
    sds: new Map([[SD_ID, { root, physicalFs: fs, logicalFs: fs }]]),
    watermarks: makeRepo(db),
    sentOffsets: makeSentOffsets(db),
  });
}

function wireInbox(transport: Transport): Frame[] {
  const inbox: Frame[] = [];
  transport.onMessage((f) => inbox.push(f));
  return inbox;
}

/**
 * One-shot handshake: A's hello travels over transportA to B; B's reply travels back
 * over transportB to A — mirroring local-fs-transport.test.ts's driveHandshake.
 */
async function driveHandshake(
  bridgeA: SyncAgentBridge,
  bridgeB: SyncAgentBridge,
  transportA: Transport,
  transportB: Transport,
  inboxA: Frame[],
  inboxB: Frame[],
  instanceIdA: string
): Promise<void> {
  const hello: Frame = {
    header: { type: 'handshake', instanceId: instanceIdA, sdIds: [SD_ID], watermarks: {} },
    payload: new Uint8Array(0),
  };
  await transportA.send(hello);
  await Promise.resolve();
  const bReplies = await bridgeB.handleFrame(inboxB[inboxB.length - 1]);
  await transportB.send(bReplies[0]);
  await Promise.resolve();
  await bridgeA.handleFrame(inboxA[inboxA.length - 1]);
}

/**
 * Simulates one side (`sourceBridge`) being asked for a sync, via `handleFrame` with a
 * `sync-request` header directly — standing in for the peer sending that request, exactly
 * as `local-fs-transport.test.ts` and `sync-agent-multi-instance.test.ts` do. Routes the
 * resulting offer (if any) over the real transport pair, applies it, and routes the ack
 * back. Returns the number of files offered (0 means nothing new to pull).
 */
async function pullInto(
  targetBridge: SyncAgentBridge,
  sourceBridge: SyncAgentBridge,
  sourceTransport: Transport,
  targetTransport: Transport,
  targetInbox: Frame[],
  sourceInbox: Frame[]
): Promise<number> {
  const requestHeader: SyncRequestHeader = { type: 'sync-request', sdId: SD_ID };
  const offer = await sourceBridge.handleFrame({
    header: requestHeader,
    payload: new Uint8Array(0),
  });
  const batch = offer[0];
  if ((batch.header as { type: string }).type !== 'sync-batch') return 0;

  await sourceTransport.send(batch);
  await Promise.resolve();
  const ackFrames = await targetBridge.handleFrame(targetInbox[targetInbox.length - 1]);
  await targetTransport.send(ackFrames[0]);
  await Promise.resolve();
  await sourceBridge.handleFrame(sourceInbox[sourceInbox.length - 1]);

  return (batch.header as SyncBatchHeader).files.length;
}

/** Pulls in both directions, repeating until neither side has anything new to offer. */
async function convergeFully(
  bridgeA: SyncAgentBridge,
  bridgeB: SyncAgentBridge,
  transportA: Transport,
  transportB: Transport,
  inboxA: Frame[],
  inboxB: Frame[]
): Promise<void> {
  for (let i = 0; i < 5; i++) {
    const intoB = await pullInto(bridgeB, bridgeA, transportA, transportB, inboxB, inboxA);
    const intoA = await pullInto(bridgeA, bridgeB, transportB, transportA, inboxA, inboxB);
    if (intoB === 0 && intoA === 0) break;
  }
}

describe('D3: notecove link --local converges two local-fs SD paths, each its own instance', () => {
  let rootA: string;
  let rootB: string;

  beforeEach(() => {
    rootA = mkTempSdRoot('a');
    rootB = mkTempSdRoot('b');
  });

  afterEach(() => {
    rmTempSdRoot(rootA);
    rmTempSdRoot(rootB);
  });

  it('converges notes and attachments bidirectionally, even from a cold start with substantial unsynced content on both sides', async () => {
    // Cold start: both sides already hold substantial, independently-created content —
    // notes AND attachments — before the very first link, not just an incremental trickle.
    fsSync.mkdirSync(path.join(rootA, 'activity'), { recursive: true });
    const pathOnA = 'activity/icloud_1700000000000.log';
    const contentFromA = textEncoder.encode('note|note-a1|3\nnote|note-a2|5\n');
    fsSync.writeFileSync(path.join(rootA, pathOnA), contentFromA);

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
    const contentFromB = textEncoder.encode('note|note-b1|7\n');
    fsSync.writeFileSync(path.join(rootB, pathOnB), contentFromB);

    const itemIdB = '0000000000000000000000b01';
    const attachmentIdB = 'attb0000000000000000000b1';
    const attachmentsDirB = path.join(
      rootB,
      'notes',
      itemIdB.charAt(0),
      itemIdB.charAt(1),
      itemIdB,
      'attachments'
    );
    fsSync.mkdirSync(attachmentsDirB, { recursive: true });
    const attachmentBytesB = new Uint8Array([0x89, 0x50, 4, 5, 6]);
    fsSync.writeFileSync(path.join(attachmentsDirB, `${attachmentIdB}.bin`), attachmentBytesB);
    fsSync.appendFileSync(
      path.join(rootB, pathOnB),
      textEncoder.encode(`media-note|${itemIdB}|${attachmentIdB}\n`)
    );

    const dbA = new Database(':memory:');
    const dbB = new Database(':memory:');
    const bridgeA = buildBridge('icloud-path', rootA, dbA);
    const bridgeB = buildBridge('gdrive-path', rootB, dbB);
    const { a: transportA, b: transportB } = LocalFsTransport.createPair(
      { root: rootA },
      { root: rootB }
    );
    const inboxA = wireInbox(transportA);
    const inboxB = wireInbox(transportB);

    await driveHandshake(bridgeA, bridgeB, transportA, transportB, inboxA, inboxB, 'icloud-path');
    await convergeFully(bridgeA, bridgeB, transportA, transportB, inboxA, inboxB);

    // B received everything A had, byte-for-byte, including the attachment. Compare
    // against A's full on-disk content (the activity-log line plus the later-appended
    // media-note line), not the pre-append `contentFromA` snapshot.
    const fullContentFromA = fsSync.readFileSync(path.join(rootA, pathOnA));
    expect(new Uint8Array(fsSync.readFileSync(path.join(rootB, pathOnA)))).toEqual(
      new Uint8Array(fullContentFromA)
    );
    expect(
      new Uint8Array(
        fsSync.readFileSync(
          path.join(
            rootB,
            'notes',
            itemIdA.charAt(0),
            itemIdA.charAt(1),
            itemIdA,
            'attachments',
            `${attachmentIdA}.bin`
          )
        )
      )
    ).toEqual(attachmentBytesA);

    // A received everything B had, byte-for-byte, including the attachment. Same
    // full-on-disk-content comparison as above, for the same reason.
    const fullContentFromB = fsSync.readFileSync(path.join(rootB, pathOnB));
    expect(new Uint8Array(fsSync.readFileSync(path.join(rootA, pathOnB)))).toEqual(
      new Uint8Array(fullContentFromB)
    );
    expect(
      new Uint8Array(
        fsSync.readFileSync(
          path.join(
            rootA,
            'notes',
            itemIdB.charAt(0),
            itemIdB.charAt(1),
            itemIdB,
            'attachments',
            `${attachmentIdB}.bin`
          )
        )
      )
    ).toEqual(attachmentBytesB);

    dbA.close();
    dbB.close();
  });

  it('resumes correctly after a simulated notecove-link process restart (kill -9) on one side, with no data loss and no duplicate resend', async () => {
    const tmpDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'nc-local-link-restart-'));
    const dbPath = path.join(tmpDir, 'link.db');
    try {
      fsSync.mkdirSync(path.join(rootA, 'activity'), { recursive: true });
      const pathOnA = 'activity/icloud_1700000000000.log';
      const firstLine = 'note|note-a1|3\n';
      fsSync.writeFileSync(path.join(rootA, pathOnA), textEncoder.encode(firstLine));

      // The only things that survive a real `notecove link` process crash: the sqlite db
      // file (link_watermarks/link_sent_offsets) and the SD's own files on disk.
      // Everything else — the bridge, the session, the transport — is gone and rebuilt
      // fresh on relaunch.
      let dbA = new Database(dbPath);
      const dbB = new Database(':memory:'); // the never-crashing peer side
      let bridgeA = buildBridge('icloud-path', rootA, dbA);
      const bridgeB = buildBridge('gdrive-path', rootB, dbB);

      let { a: transportA, b: transportB } = LocalFsTransport.createPair(
        { root: rootA },
        { root: rootB }
      );
      let inboxA = wireInbox(transportA);
      let inboxB = wireInbox(transportB);

      await driveHandshake(bridgeA, bridgeB, transportA, transportB, inboxA, inboxB, 'icloud-path');
      await convergeFully(bridgeA, bridgeB, transportA, transportB, inboxA, inboxB);

      expect(new Uint8Array(fsSync.readFileSync(path.join(rootB, pathOnA)))).toEqual(
        textEncoder.encode(firstLine)
      );
      const bytesSentBeforeCrash = textEncoder.encode(firstLine).length;

      // Crash: close the db handle and drop every other in-memory object. No graceful
      // shutdown — a real kill -9 runs no graceful-shutdown code at all.
      dbA.close();

      // New local work happens before the process is relaunched — this must not be lost.
      const secondLine = 'note|note-a2|4\n';
      fsSync.appendFileSync(path.join(rootA, pathOnA), textEncoder.encode(secondLine));

      // Relaunch: reopen the SAME db file and build entirely fresh objects. bridgeB (the
      // peer) never crashed and never restarts — it's a continuously-running local-fs
      // destination, matching the never-crashing remote in the analogous SSH test.
      dbA = new Database(dbPath);
      bridgeA = buildBridge('icloud-path', rootA, dbA);
      ({ a: transportA, b: transportB } = LocalFsTransport.createPair(
        { root: rootA },
        { root: rootB }
      ));
      inboxA = wireInbox(transportA);
      inboxB = wireInbox(transportB);

      await driveHandshake(bridgeA, bridgeB, transportA, transportB, inboxA, inboxB, 'icloud-path');

      // Capture the first post-restart offer directly so we can assert its offset/len
      // before convergeFully's loop drains it.
      const requestHeader: SyncRequestHeader = { type: 'sync-request', sdId: SD_ID };
      const offer = await bridgeA.handleFrame({
        header: requestHeader,
        payload: new Uint8Array(0),
      });
      const batchFrame = offer[0];
      expect((batchFrame.header as { type: string }).type).toBe('sync-batch');
      const fileRef = (batchFrame.header as SyncBatchHeader).files.find((f) => f.path === pathOnA);
      expect(fileRef).toBeDefined();
      // No duplicate resend of already-ACKed data: the post-restart offer starts at the
      // byte offset already acked before the crash, not from offset 0 — offset 0 would
      // mean the restart forgot the persisted link_sent_offsets row.
      expect(fileRef!.offset).toBe(bytesSentBeforeCrash);
      expect(fileRef!.len).toBe(textEncoder.encode(secondLine).length);

      await transportA.send(batchFrame);
      await Promise.resolve();
      const ackFrames = await bridgeB.handleFrame(inboxB[inboxB.length - 1]);
      await transportB.send(ackFrames[0]);
      await Promise.resolve();
      await bridgeA.handleFrame(inboxA[inboxA.length - 1]);

      // No data loss: B ends up with the full, concatenated content, not just what it had
      // before the crash.
      const finalContent = textDecoder.decode(fsSync.readFileSync(path.join(rootB, pathOnA)));
      expect(finalContent).toBe(firstLine + secondLine);

      dbA.close();
      dbB.close();
    } finally {
      fsSync.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
