/**
 * D4: local-fs transport under simulated fs delays/races (ADR/testing/sloppy-sync.md's
 * FileSyncSimulator approach, adapted from its Electron-e2e form to this unit level).
 *
 * `FileSyncSimulator` itself (`e2e/utils/sync-simulator.ts`) models an unreliable cloud
 * sync daemon (iCloud/Dropbox/Google Drive) ferrying files between two directories with
 * delays and partial writes; it isn't reusable here since it drives a real Electron app
 * over two directories it owns, not `SyncAgentBridge`/`LocalFsTransport` directly. This
 * file borrows its three concerns instead — partial writes, delayed visibility,
 * concurrent access — and drives them against the real D1/D2 pieces, using the same
 * hand-rolled driver as D1/D3 (`--local`'s own orchestration is D5, not built yet).
 *
 * Each scenario is grounded in `sync-agent-bridge.ts`'s own documented behavior rather
 * than a guess at what *should* happen:
 * - `assembleOutboundBatch` scans physical byte size only — it never parses a file's
 *   content to decide what's "complete," so a torn trailing line (an external writer's
 *   in-progress append) is forwarded as-is, byte for byte, and the remainder follows in
 *   a later round once the writer finishes. Line-completeness is the concern of whoever
 *   *consumes* the activity log, not of the sync/transport layer.
 * - A `media-note`/`media-task` pointer whose attachment file doesn't exist yet (listed
 *   via `physicalFs.listFiles` returning no match) is silently not offered that round —
 *   not an error — and is picked up automatically once the file appears on disk.
 * - `assembleOutboundBatch`'s own class doc comment calls out that its `stat()` then
 *   `readPhysicalFile()` are two separate async calls, so a concurrent external writer
 *   can legitimately grow the file in between; `applyFileChunk`'s overlap-trim (an
 *   offset at or before the receiver's current size is trimmed to its new tail rather
 *   than rejected) is the documented mechanism that makes this safe. The concurrent-
 *   access test below exercises that mechanism with a real, timer-driven external
 *   writer racing real sync rounds, rather than asserting on the exact interleaving.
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

function mkTempSdRoot(label: string): string {
  return fsSync.mkdtempSync(path.join(os.tmpdir(), `nc-local-fs-sloppy-${label}-`));
}

function rmTempSdRoot(root: string): void {
  fsSync.rmSync(root, { recursive: true, force: true });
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
    watermarks: new LinkWatermarkRepository(db),
    sentOffsets: new LinkSentOffsetRepository(db),
  });
}

function wireInbox(transport: Transport): Frame[] {
  const inbox: Frame[] = [];
  transport.onMessage((f) => inbox.push(f));
  return inbox;
}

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

/** Simulates the peer asking `sourceBridge` for a sync; returns the number of files offered. */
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

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('D4: notecove link --local tolerates sloppy-sync conditions on the two local paths', () => {
  let rootA: string;
  let rootB: string;
  let dbA: InstanceType<typeof Database>;
  let dbB: InstanceType<typeof Database>;
  let bridgeA: SyncAgentBridge;
  let bridgeB: SyncAgentBridge;
  let transportA: Transport;
  let transportB: Transport;
  let inboxA: Frame[];
  let inboxB: Frame[];
  const pathOnA = 'activity/icloud_1700000000000.log';

  beforeEach(() => {
    rootA = mkTempSdRoot('a');
    rootB = mkTempSdRoot('b');
    fsSync.mkdirSync(path.join(rootA, 'activity'), { recursive: true });
    fsSync.mkdirSync(path.join(rootB, 'activity'), { recursive: true });

    dbA = new Database(':memory:');
    dbB = new Database(':memory:');
    bridgeA = buildBridge('icloud-path', rootA, dbA);
    bridgeB = buildBridge('gdrive-path', rootB, dbB);
    ({ a: transportA, b: transportB } = LocalFsTransport.createPair(
      { root: rootA },
      { root: rootB }
    ));
    inboxA = wireInbox(transportA);
    inboxB = wireInbox(transportB);
  });

  afterEach(() => {
    dbA.close();
    dbB.close();
    rmTempSdRoot(rootA);
    rmTempSdRoot(rootB);
  });

  it('forwards a torn trailing line byte-for-byte while the external writer is still mid-append, then converges once it completes', async () => {
    fsSync.writeFileSync(path.join(rootA, pathOnA), textEncoder.encode('note|note-a1|3\n'));
    await driveHandshake(bridgeA, bridgeB, transportA, transportB, inboxA, inboxB, 'icloud-path');

    // The external writer (an iCloud/Google Drive sync daemon materializing a change
    // made on another machine) has only written part of the next line so far — no
    // trailing newline yet.
    fsSync.appendFileSync(path.join(rootA, pathOnA), textEncoder.encode('note|note-a2|'));

    await pullInto(bridgeB, bridgeA, transportA, transportB, inboxB, inboxA);

    // The torn bytes were forwarded as-is — the bridge never tried to parse or
    // wait for a complete line, it just mirrored whatever physical bytes existed.
    expect(new Uint8Array(fsSync.readFileSync(path.join(rootB, pathOnA)))).toEqual(
      new Uint8Array(fsSync.readFileSync(path.join(rootA, pathOnA)))
    );

    // The writer finishes the line.
    fsSync.appendFileSync(path.join(rootA, pathOnA), textEncoder.encode('4\n'));

    await pullInto(bridgeB, bridgeA, transportA, transportB, inboxB, inboxA);

    expect(new Uint8Array(fsSync.readFileSync(path.join(rootB, pathOnA)))).toEqual(
      new Uint8Array(fsSync.readFileSync(path.join(rootA, pathOnA)))
    );
    expect(fsSync.readFileSync(path.join(rootB, pathOnA), 'utf8')).toBe(
      'note|note-a1|3\nnote|note-a2|4\n'
    );
  });

  it('skips a media-note attachment that has not become visible on disk yet, then picks it up once it appears', async () => {
    const itemId = '0000000000000000000000a01';
    const attachmentId = 'atta0000000000000000000a1';
    const attachmentsDir = path.join(
      rootA,
      'notes',
      itemId.charAt(0),
      itemId.charAt(1),
      itemId,
      'attachments'
    );
    const attachmentBytes = new Uint8Array([0xff, 0xd8, 1, 2, 3]);

    // The activity-log entry pointing at the attachment lands before the attachment's
    // own bytes are visible on disk — exactly what a cloud-sync daemon downloading a
    // folder's files out of order looks like.
    fsSync.writeFileSync(
      path.join(rootA, pathOnA),
      textEncoder.encode(`media-note|${itemId}|${attachmentId}\n`)
    );
    await driveHandshake(bridgeA, bridgeB, transportA, transportB, inboxA, inboxB, 'icloud-path');

    const firstRoundCount = await pullInto(
      bridgeB,
      bridgeA,
      transportA,
      transportB,
      inboxB,
      inboxA
    );
    expect(firstRoundCount).toBeGreaterThan(0); // the activity-log line itself synced

    // The activity-log entry arrived on B, but the attachment did not — it wasn't on
    // disk yet, so there was nothing to offer, not an error.
    expect(fsSync.readFileSync(path.join(rootB, pathOnA), 'utf8')).toBe(
      `media-note|${itemId}|${attachmentId}\n`
    );
    const attachmentsDirOnB = path.join(
      rootB,
      'notes',
      itemId.charAt(0),
      itemId.charAt(1),
      itemId,
      'attachments'
    );
    expect(fsSync.existsSync(path.join(attachmentsDirOnB, `${attachmentId}.bin`))).toBe(false);

    // The attachment finishes downloading on A's side.
    fsSync.mkdirSync(attachmentsDir, { recursive: true });
    fsSync.writeFileSync(path.join(attachmentsDir, `${attachmentId}.bin`), attachmentBytes);

    const secondRoundCount = await pullInto(
      bridgeB,
      bridgeA,
      transportA,
      transportB,
      inboxB,
      inboxA
    );
    expect(secondRoundCount).toBeGreaterThan(0);
    expect(
      new Uint8Array(fsSync.readFileSync(path.join(attachmentsDirOnB, `${attachmentId}.bin`)))
    ).toEqual(attachmentBytes);
  });

  it('converges with no data loss or duplication while an external writer actively appends during live sync rounds', async () => {
    fsSync.writeFileSync(path.join(rootA, pathOnA), new Uint8Array(0));
    await driveHandshake(bridgeA, bridgeB, transportA, transportB, inboxA, inboxB, 'icloud-path');

    const lineCount = 6;
    const expectedLines: string[] = [];

    const writerLoop = (async () => {
      for (let i = 0; i < lineCount; i++) {
        await delay(4);
        const line = `note|note-a${i}|${i + 1}\n`;
        expectedLines.push(line);
        fsSync.appendFileSync(path.join(rootA, pathOnA), textEncoder.encode(line));
      }
    })();

    const syncLoop = (async () => {
      // Deliberately out of step with the writer's own cadence, so some rounds land
      // mid-append (racing the writer's own open-file-handle append) and some land
      // between appends — real cloud-sync pollers don't coordinate with the writer.
      for (let i = 0; i < 12; i++) {
        await delay(3);
        await pullInto(bridgeB, bridgeA, transportA, transportB, inboxB, inboxA);
      }
    })();

    await Promise.all([writerLoop, syncLoop]);

    // Mop up anything the writer appended after the last in-loop sync round.
    for (let i = 0; i < 5; i++) {
      const offered = await pullInto(bridgeB, bridgeA, transportA, transportB, inboxB, inboxA);
      if (offered === 0) break;
    }

    // No data loss, and no duplication from overlapping offers racing the writer's own
    // appends — B ends up with exactly A's final content, byte for byte.
    expect(fsSync.readFileSync(path.join(rootB, pathOnA), 'utf8')).toBe(expectedLines.join(''));
    expect(new Uint8Array(fsSync.readFileSync(path.join(rootB, pathOnA)))).toEqual(
      new Uint8Array(fsSync.readFileSync(path.join(rootA, pathOnA)))
    );
  });
});
