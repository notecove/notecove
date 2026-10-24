/**
 * D1: tests for the `local-fs` `Transport` (ADR/architecture/headless-disconnected-mode.md,
 * "Local-fs Transport (Same-Machine Replication)") — `notecove link --local <path>`
 * replicating between two SD paths on the same machine, no network/subprocess hop.
 *
 * Mirrors C1/C2's `sd-direct-access.test.ts` fixtures (NCE1 torn-tail, encrypted-SD
 * key material) and C5's `sync-agent-multi-instance.test.ts` two-bridge wiring, but
 * against two REAL directories on disk (not `MemoryFs`) connected by `LocalFsTransport`
 * rather than a hand-rolled "over the pipe" helper — this is the thing that will
 * actually run in production for `--local`, not just a contract-test stub.
 */

import * as fsSync from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import type { Frame, FileSystemAdapter } from '@notecove/shared';
import { writeLogHeader, writeLogRecord } from '@notecove/shared';
import { NodeCryptoProvider } from '@notecove/shared/crypto/node';
import { SdKeyMaterial } from '@notecove/shared/crypto/sd-key-material';
import { NodeFileSystemAdapter } from '../node-fs-adapter';
import { LinkWatermarkRepository } from '../link-watermark-repository';
import { LinkSentOffsetRepository } from '../link-sent-offset-repository';
import { SyncAgentBridge } from '../sync-agent-bridge';
import { verifySequenceReached } from '../sd-direct-access';
import { runTransportContractTests } from '../transport-contract';
import { LocalFsTransport, openLocalFsSdPair } from '../local-fs-transport';
import type { Transport } from '../transport';
import type {
  HandshakeHeader,
  AckHeader,
  SyncBatchHeader,
  SyncRequestHeader,
} from '../sync-protocol';

// Real Argon2id is memory-hard by design; use cheap params so these tests stay fast.
// Mirrors sd-unlock.test.ts's own FAST const.
const FAST = { memoryKiB: 64, iterations: 1, parallelism: 1, length: 32 };

function mkTempSdRoot(label: string): string {
  return fsSync.mkdtempSync(path.join(os.tmpdir(), `nc-local-fs-${label}-`));
}

function rmTempSdRoot(root: string): void {
  fsSync.rmSync(root, { recursive: true, force: true });
}

function makeRepo(): LinkWatermarkRepository {
  return new LinkWatermarkRepository(new Database(':memory:'));
}

function makeSentOffsets(): LinkSentOffsetRepository {
  return new LinkSentOffsetRepository(new Database(':memory:'));
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

describe('LocalFsTransport', () => {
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

  runTransportContractTests('local-fs', () =>
    LocalFsTransport.createPair({ root: rootA }, { root: rootB })
  );

  describe('failure signaling (ADR: "a local-fs destination whose path becomes unreadable")', () => {
    it("rejects send() (does not throw synchronously) once this side's root has been removed", async () => {
      const { a } = LocalFsTransport.createPair({ root: rootA }, { root: rootB });
      rmTempSdRoot(rootA);

      await expect(
        a.send({ header: { type: 'ping' }, payload: new Uint8Array(0) })
      ).rejects.toThrow();
    });

    it('routes the same failure through onError, mirroring a dropped ssh-frame connection', async () => {
      const { a } = LocalFsTransport.createPair({ root: rootA }, { root: rootB });
      const errors: Error[] = [];
      a.onError((err) => errors.push(err));
      rmTempSdRoot(rootA);

      await a.send({ header: { type: 'ping' }, payload: new Uint8Array(0) }).catch(() => undefined);

      expect(errors).toHaveLength(1);
    });
  });

  describe('end-to-end replication via two SyncAgentBridge instances', () => {
    function buildBridge(instanceId: string, root: string, fs: FileSystemAdapter): SyncAgentBridge {
      return new SyncAgentBridge({
        instanceId,
        sds: new Map([['shared-sd', { root, physicalFs: fs, logicalFs: fs }]]),
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
      });
    }

    async function driveHandshake(
      bridgeA: SyncAgentBridge,
      bridgeB: SyncAgentBridge,
      transportA: Transport,
      transportB: Transport
    ): Promise<void> {
      const aInbound: Frame[] = [];
      const bInbound: Frame[] = [];
      transportA.onMessage((m) => aInbound.push(m));
      transportB.onMessage((m) => bInbound.push(m));

      const hello: Frame = {
        header: { type: 'handshake', instanceId: 'host-a', sdIds: ['shared-sd'], watermarks: {} },
        payload: new Uint8Array(0),
      };
      await transportA.send(hello);
      await Promise.resolve(); // let the in-process delivery queue flush
      const bReplies = await bridgeB.handleFrame(bInbound[0]);
      await transportB.send(bReplies[0]);
      await Promise.resolve();
      await bridgeA.handleFrame(aInbound[0]);
    }

    it('copies a new activity-log file from SD A to SD B, byte-for-byte', async () => {
      const fsA = new NodeFileSystemAdapter();
      const fsB = new NodeFileSystemAdapter();
      const bridgeA = buildBridge('host-a', rootA, fsA);
      const bridgeB = buildBridge('host-b', rootB, fsB);
      const { a: transportA, b: transportB } = LocalFsTransport.createPair(
        { root: rootA },
        { root: rootB }
      );

      await driveHandshake(bridgeA, bridgeB, transportA, transportB);

      fsSync.mkdirSync(path.join(rootA, 'activity'), { recursive: true });
      const relPath = 'activity/profile1_instance1_1700000000000.log';
      const content = textEncoder.encode('note|note-1|3\n');
      fsSync.writeFileSync(path.join(rootA, relPath), content);

      const batchInbound: Frame[] = [];
      transportB.onMessage((m) => batchInbound.push(m));
      const requestHeader: SyncRequestHeader = { type: 'sync-request', sdId: 'shared-sd' };
      const offer = await bridgeA.handleFrame({
        header: requestHeader,
        payload: new Uint8Array(0),
      });
      const batchFrame = offer[0];
      expect((batchFrame.header as SyncBatchHeader).files).toEqual([
        { path: relPath, offset: 0, len: content.length },
      ]);

      await transportA.send(batchFrame);
      await Promise.resolve();
      const ackFrames = await bridgeB.handleFrame(batchInbound[0]);
      expect((ackFrames[0].header as AckHeader).watermark).toEqual({
        activitySeq: 3,
        deletionSeq: 0,
      });

      const copied = fsSync.readFileSync(path.join(rootB, relPath));
      expect(new Uint8Array(copied)).toEqual(content);
      expect(textDecoder.decode(copied)).toBe('note|note-1|3\n');
    });

    it('copies a binary attachment file referenced by a media-note activity entry', async () => {
      const fsA = new NodeFileSystemAdapter();
      const fsB = new NodeFileSystemAdapter();
      const bridgeA = buildBridge('host-a', rootA, fsA);
      const bridgeB = buildBridge('host-b', rootB, fsB);
      const { a: transportA, b: transportB } = LocalFsTransport.createPair(
        { root: rootA },
        { root: rootB }
      );
      await driveHandshake(bridgeA, bridgeB, transportA, transportB);

      const itemId = '0000000000000000000000001';
      const attachmentId = 'att00000000000000000000001';
      const attachmentsDir = path.join(
        rootA,
        'notes',
        itemId.charAt(0),
        itemId.charAt(1),
        itemId,
        'attachments'
      );
      fsSync.mkdirSync(attachmentsDir, { recursive: true });
      const attachmentBytes = new Uint8Array([0xff, 0xd8, 0x01, 0x02, 0x03]);
      fsSync.writeFileSync(path.join(attachmentsDir, `${attachmentId}.bin`), attachmentBytes);

      fsSync.mkdirSync(path.join(rootA, 'activity'), { recursive: true });
      const relActivityPath = 'activity/profile1_instance1_1700000000001.log';
      const activityLine = `media-note|${itemId}|${attachmentId}\n`;
      fsSync.writeFileSync(path.join(rootA, relActivityPath), textEncoder.encode(activityLine));

      const batchInbound: Frame[] = [];
      transportB.onMessage((m) => batchInbound.push(m));
      const requestHeader: SyncRequestHeader = { type: 'sync-request', sdId: 'shared-sd' };
      const offer = await bridgeA.handleFrame({
        header: requestHeader,
        payload: new Uint8Array(0),
      });
      await transportA.send(offer[0]);
      await Promise.resolve();
      await bridgeB.handleFrame(batchInbound[0]);

      const copiedAttachment = fsSync.readFileSync(
        path.join(
          rootB,
          'notes',
          itemId.charAt(0),
          itemId.charAt(1),
          itemId,
          'attachments',
          `${attachmentId}.bin`
        )
      );
      expect(new Uint8Array(copiedAttachment)).toEqual(attachmentBytes);
    });
  });

  describe('encrypted SD: one resolved key covers both local paths', () => {
    it('calls SdKeyMaterial.unlock exactly once for a two-path replica of the same SD', async () => {
      const disk = new NodeFileSystemAdapter();
      const crypto = new NodeCryptoProvider();
      const km = new SdKeyMaterial(crypto, disk, rootA, { argon2Params: FAST });
      const created = await km.create({ passphrase: 'correct horse battery staple' });
      created.contentKey.fill(0);

      // rootB is a second physical copy of the SAME SD, so it carries identical
      // keys/KEYINFO + slot files (key material syncs like any other SD content).
      fsSync.cpSync(path.join(rootA, 'keys'), path.join(rootB, 'keys'), { recursive: true });

      const unlockSpy = jest.spyOn(SdKeyMaterial.prototype, 'unlock');
      const { fsA, fsB } = await openLocalFsSdPair(disk, rootA, rootB, {
        passphrase: 'correct horse battery staple',
      });

      expect(unlockSpy).toHaveBeenCalledTimes(1);
      unlockSpy.mockRestore();

      fsSync.mkdirSync(path.join(rootA, 'notes/n1'), { recursive: true });
      fsSync.mkdirSync(path.join(rootB, 'notes/n1'), { recursive: true });
      await fsA.writeFile(path.join(rootA, 'notes/n1/info.bin'), textEncoder.encode('secret-a'));
      await fsB.writeFile(path.join(rootB, 'notes/n1/info.bin'), textEncoder.encode('secret-b'));
      expect(textDecoder.decode(await fsA.readFile(path.join(rootA, 'notes/n1/info.bin')))).toBe(
        'secret-a'
      );
      expect(textDecoder.decode(await fsB.readFile(path.join(rootB, 'notes/n1/info.bin')))).toBe(
        'secret-b'
      );
    });

    it('returns the plain disk adapter for both paths when the SD is unencrypted', async () => {
      const disk = new NodeFileSystemAdapter();
      const { fsA, fsB, encrypted } = await openLocalFsSdPair(disk, rootA, rootB, null);
      expect(encrypted).toBe(false);
      expect(fsA).toBe(disk);
      expect(fsB).toBe(disk);
    });
  });

  describe('physical-only copy: byte-for-byte identical NCE1 bytes at both paths', () => {
    it('never decrypts/re-encrypts an encrypted file when syncing it between the two paths', async () => {
      const disk = new NodeFileSystemAdapter();
      const crypto = new NodeCryptoProvider();
      const km = new SdKeyMaterial(crypto, disk, rootA, { argon2Params: FAST });
      const created = await km.create({ passphrase: 'correct horse battery staple' });
      created.contentKey.fill(0);
      fsSync.cpSync(path.join(rootA, 'keys'), path.join(rootB, 'keys'), { recursive: true });

      const { fsA: logicalA } = await openLocalFsSdPair(disk, rootA, rootB, {
        passphrase: 'correct horse battery staple',
      });

      fsSync.mkdirSync(path.join(rootA, 'activity'), { recursive: true });
      const relPath = 'activity/profile1_instance1_1700000000002.log';
      await logicalA.writeFile(path.join(rootA, relPath), textEncoder.encode('note|note-9|7\n'));

      const physicalBefore = fsSync.readFileSync(path.join(rootA, relPath));
      // Physical bytes are NCE1 ciphertext, never the plaintext line.
      expect(Buffer.from(physicalBefore).includes(Buffer.from('note-9'))).toBe(false);

      const fsA = new NodeFileSystemAdapter();
      const fsB = new NodeFileSystemAdapter();
      const bridgeA = new SyncAgentBridge({
        instanceId: 'host-a',
        sds: new Map([['shared-sd', { root: rootA, physicalFs: fsA, logicalFs: logicalA }]]),
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
      });
      const openedB = await openLocalFsSdPair(disk, rootA, rootB, {
        passphrase: 'correct horse battery staple',
      });
      const bridgeB = new SyncAgentBridge({
        instanceId: 'host-b',
        sds: new Map([['shared-sd', { root: rootB, physicalFs: fsB, logicalFs: openedB.fsB }]]),
        watermarks: makeRepo(),
        sentOffsets: makeSentOffsets(),
      });

      const { a: transportA, b: transportB } = LocalFsTransport.createPair(
        { root: rootA },
        { root: rootB }
      );
      const aInbound: Frame[] = [];
      const bInbound: Frame[] = [];
      transportA.onMessage((m) => aInbound.push(m));
      transportB.onMessage((m) => bInbound.push(m));

      const hello: HandshakeHeader = {
        type: 'handshake',
        instanceId: 'host-a',
        sdIds: ['shared-sd'],
        watermarks: {},
      };
      await transportA.send({ header: hello, payload: new Uint8Array(0) });
      await Promise.resolve();
      const bReplies = await bridgeB.handleFrame(bInbound[0]);
      await transportB.send(bReplies[0]);
      await Promise.resolve();
      await bridgeA.handleFrame(aInbound[0]);

      const requestHeader: SyncRequestHeader = { type: 'sync-request', sdId: 'shared-sd' };
      const offer = await bridgeA.handleFrame({
        header: requestHeader,
        payload: new Uint8Array(0),
      });
      await transportA.send(offer[0]);
      await Promise.resolve();
      await bridgeB.handleFrame(bInbound[bInbound.length - 1]);

      const physicalAfterOnB = fsSync.readFileSync(path.join(rootB, relPath));
      expect(new Uint8Array(physicalAfterOnB)).toEqual(new Uint8Array(physicalBefore));
    });
  });

  describe('torn-tail tolerance (simulating a non-atomic external sync client, e.g. iCloud/Google Drive)', () => {
    function buildLogFile(
      records: { timestamp: number; sequence: number; data: Uint8Array }[]
    ): Uint8Array {
      const parts = [
        writeLogHeader(),
        ...records.map((r) => writeLogRecord(r.timestamp, r.sequence, r.data)),
      ];
      const total = parts.reduce((n, p) => n + p.length, 0);
      const out = new Uint8Array(total);
      let offset = 0;
      for (const p of parts) {
        out.set(p, offset);
        offset += p.length;
      }
      return out;
    }

    it('NCE1: classifies a mid-write-truncated encrypted log as torn, not corrupted', async () => {
      const disk = new NodeFileSystemAdapter();
      const crypto = new NodeCryptoProvider();
      const km = new SdKeyMaterial(crypto, disk, rootA, { argon2Params: FAST });
      const created = await km.create({ passphrase: 'correct horse battery staple' });
      created.contentKey.fill(0);
      fsSync.cpSync(path.join(rootA, 'keys'), path.join(rootB, 'keys'), { recursive: true });

      const { fsA: logicalA } = await openLocalFsSdPair(disk, rootA, rootB, {
        passphrase: 'correct horse battery staple',
      });

      const relPath = 'notes/n1/logs/a.crdtlog';
      fsSync.mkdirSync(path.dirname(path.join(rootA, relPath)), { recursive: true });
      await logicalA.appendFile(path.join(rootA, relPath), textEncoder.encode('good'));
      await logicalA.appendFile(path.join(rootA, relPath), textEncoder.encode('lost-to-the-tear'));

      // Simulate the external sync client copying B's half of the file before A finished
      // writing the second (now-encrypted) frame — a non-atomic partial copy mid-write.
      const fullPhysical = fsSync.readFileSync(path.join(rootA, relPath));
      fsSync.mkdirSync(path.dirname(path.join(rootB, relPath)), { recursive: true });
      fsSync.writeFileSync(
        path.join(rootB, relPath),
        fullPhysical.subarray(0, fullPhysical.length - 5)
      );

      const { fsA: logicalB } = await openLocalFsSdPair(disk, rootA, rootB, {
        passphrase: 'correct horse battery staple',
      });
      const logical = await logicalB.readFile(path.join(rootB, relPath));
      expect(textDecoder.decode(logical)).toBe('good');
    });

    it('plaintext: a truncated CRDT log is tolerated via sequence-verified-consumption, not treated as done', async () => {
      const disk = new NodeFileSystemAdapter();
      const relPath = 'notes/n1/logs/a.crdtlog';
      const full = buildLogFile([
        { timestamp: 1000, sequence: 1, data: textEncoder.encode('one') },
        { timestamp: 2000, sequence: 5, data: textEncoder.encode('longer-payload-five') },
      ]);

      // The external sync client has only copied part of the second record into rootB.
      fsSync.mkdirSync(path.dirname(path.join(rootB, relPath)), { recursive: true });
      fsSync.writeFileSync(path.join(rootB, relPath), full.subarray(0, full.length - 5));

      const result = await verifySequenceReached(disk, path.join(rootB, relPath), 5);
      expect(result).toEqual({ reached: false, highestSequence: 1, torn: true });

      // Once the external client finishes the copy, the same check reports success —
      // mere existence of a sequence-5-bearing file was never sufficient on its own.
      fsSync.writeFileSync(path.join(rootB, relPath), full);
      const resultAfterFinish = await verifySequenceReached(disk, path.join(rootB, relPath), 5);
      expect(resultAfterFinish).toEqual({ reached: true, highestSequence: 5, torn: false });
    });
  });
});
