/**
 * Runs the real storage classes over both a plain adapter and the encrypting
 * adapter, so encryption is proven transparent to LogWriter/LogReader,
 * snapshots, the activity and deletion logs, and media storage.
 */

import { NodeCryptoProvider } from '../node-crypto-provider';
import { SdKeyRegistry } from '../sd-key-registry';
import { EncryptingFileSystemAdapter } from '../encrypting-fs-adapter';
import { HEADER_BYTES, scanFrames } from '../nce1';
import { MemoryFs } from './helpers/memory-fs';
import type { FileSystemAdapter } from '../../storage/types';
import { LogWriter } from '../../storage/log-writer';
import { LogReader } from '../../storage/log-reader';
import { SnapshotWriter } from '../../storage/snapshot-writer';
import { SnapshotReader } from '../../storage/snapshot-reader';
import { ActivityLogger } from '../../storage/activity-logger';
import { DeletionLogger } from '../../storage/deletion-logger';
import { DeletionSync } from '../../storage/deletion-sync';
import { MediaStorage } from '../../storage/media-storage';
import * as Y from 'yjs';
import {
  applyLogRecords,
  createLogWriter,
  loadFromDisk,
  saveUpdateDirect,
} from '../../storage/crdt-storage-engine';
import { ActivitySync } from '../../storage/activity-sync';
import { SyncDirectoryStructure } from '../../storage/sd-structure';

const crypto = new NodeCryptoProvider();
const SD = '/sd';

interface Rig {
  fs: FileSystemAdapter;
  raw: MemoryFs;
}

const modes: [string, () => Rig][] = [
  [
    'plain',
    () => {
      const raw = new MemoryFs();
      return { fs: raw, raw };
    },
  ],
  [
    'encrypted',
    () => {
      const raw = new MemoryFs();
      const registry = new SdKeyRegistry();
      registry.registerUnlocked(SD, crypto.randomBytes(16), crypto.randomBytes(32));
      return { fs: new EncryptingFileSystemAdapter(raw, registry, crypto), raw };
    },
  ],
];

const text = (b: Uint8Array): string => new TextDecoder().decode(b);
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);

describe.each(modes)('storage over %s adapter', (mode, makeRig) => {
  let rig: Rig;
  beforeEach(() => {
    rig = makeRig();
  });

  describe('LogWriter / LogReader', () => {
    it('round-trips records across rotation with identical offsets', async () => {
      const logDir = `${SD}/notes/n1/logs`;
      await rig.fs.mkdir(logDir);
      const rotated: string[] = [];
      const writer = new LogWriter(logDir, 'prof', 'inst', rig.fs, {
        rotationSizeBytes: 300,
        onRotate: (old) => {
          if (old) rotated.push(old);
          return Promise.resolve();
        },
      });

      const written: { file: string; offset: number; data: string }[] = [];
      for (let i = 0; i < 30; i++) {
        const data = `update-${i}-${'x'.repeat(i % 7)}`;
        const r = await writer.appendRecord(1000 + i, i, bytes(data));
        written.push({ ...r, data });
      }
      await writer.finalize();

      expect(rotated.length).toBeGreaterThan(0);
      const files = await LogReader.listLogFiles(logDir, rig.fs);
      const seen: string[] = [];
      for (const f of files) {
        for (const rec of await LogReader.readAllRecords(f.path, rig.fs)) {
          seen.push(text(rec.data));
        }
      }
      expect(seen).toEqual(written.map((w) => w.data));

      // Offsets reported by the writer address the same records when read back
      const last = written[written.length - 1];
      const lastFile = files.find((f) => f.filename === last.file);
      if (!lastFile) throw new Error('last file missing');
      const tail = await LogReader.readAllRecords(lastFile.path, rig.fs, last.offset);
      expect(text(tail[0].data)).toBe(last.data);
    });

    it('reports a size and offsets that do not depend on encryption', async () => {
      const logDir = `${SD}/l`;
      await rig.fs.mkdir(logDir);
      const writer = new LogWriter(logDir, 'p', 'i', rig.fs);
      const a = await writer.appendRecord(1, 1, bytes('hello'));
      const b = await writer.appendRecord(2, 2, bytes('world!!'));
      const path = writer.getCurrentFile() ?? '';
      const size = (await rig.fs.stat(path)).size;
      // header + two records: offsets are logical in both modes
      expect(b.offset).toBeGreaterThan(a.offset);
      expect(size).toBe(writer.getCurrentOffset());
    });

    it('resumes reading from an offset after the file has grown', async () => {
      const logDir = `${SD}/l2`;
      await rig.fs.mkdir(logDir);
      const writer = new LogWriter(logDir, 'p', 'i', rig.fs);
      await writer.appendRecord(1, 1, bytes('one'));
      const path = writer.getCurrentFile() ?? '';
      const before = (await rig.fs.stat(path)).size;
      await writer.appendRecord(2, 2, bytes('two'));
      await writer.appendRecord(3, 3, bytes('three'));
      const fresh = await LogReader.readAllRecords(path, rig.fs, before);
      expect(fresh.map((r) => text(r.data))).toEqual(['two', 'three']);
    });
  });

  describe('snapshots', () => {
    const doc = bytes('yjs-document-state'.repeat(50));
    const vc = [{ sequence: 3, offset: 77, file: 'prof.inst.1.crdtlog' }];

    it('old protocol (no seekWrite): write, flip status byte, read back complete', async () => {
      const dir = `${SD}/notes/n1/snapshots`;
      const path = await SnapshotWriter.write(dir, 'inst', vc, doc, rig.fs);
      expect(await SnapshotReader.isComplete(path, rig.fs)).toBe(true);
      const content = await SnapshotReader.readSnapshot(path, rig.fs);
      expect(text(content.documentState)).toBe(text(doc));
      expect((await SnapshotReader.findBestSnapshot(dir, rig.fs))?.path).toBe(path);
    });

    it('new protocol: .tmp then rename, compressed bytes survive intact', async () => {
      const dir = `${SD}/notes/n2/snapshots`;
      // stand-in compressor that is a bijection, so we can verify the bytes through the adapter
      const compress = (d: Uint8Array): Promise<Uint8Array> =>
        Promise.resolve(Uint8Array.from([0x28, 0xb5, 0x2f, 0xfd, ...d]));
      const decompress = (d: Uint8Array): Promise<Uint8Array> => Promise.resolve(d.slice(4));
      const path = await SnapshotWriter.write(dir, 'inst', vc, doc, rig.fs, {
        profileId: 'prof',
        compress,
      });
      expect(await rig.fs.exists(`${path}.tmp`)).toBe(false);
      const content = await SnapshotReader.readSnapshot(path, rig.fs, { decompress });
      expect(text(content.documentState)).toBe(text(doc));
    });
  });

  describe('activity and deletion logs', () => {
    it('ActivityLogger appends lines that read back whole', async () => {
      const dir = `${SD}/activity`;
      await rig.fs.mkdir(dir);
      const logger = new ActivityLogger(rig.fs, dir);
      logger.setIds('prof', 'inst');
      await logger.findOrCreateLogFile();
      await logger.initialize();
      for (let i = 0; i < 12; i++) await logger.recordNoteActivity(`note-${i}`, i + 1);
      const content = text(await rig.fs.readFile(logger.getLogPath()));
      for (let i = 0; i < 12; i++) expect(content).toContain(`note-${i}`);
      expect((await rig.fs.stat(logger.getLogPath())).size).toBe(bytes(content).length);
    });

    it('DeletionSync sees entries appended after its first poll (size-based skip works)', async () => {
      const dir = `${SD}/deleted`;
      const logger = new DeletionLogger(rig.fs, dir);
      logger.setIds('prof', 'writer');
      await logger.initialize();

      const processed: string[] = [];
      const sync = new DeletionSync(rig.fs, 'reader', dir, {
        processRemoteDeletion: (_t, id) => {
          processed.push(id);
          return Promise.resolve(true);
        },
      });

      await logger.recordDeletionWithVectorClock('note', 'n-1', 1, { writer: 1 } as never);
      await sync.syncFromOtherInstances();
      expect(processed).toEqual(['n-1']);

      await sync.syncFromOtherInstances(); // unchanged: skipped
      expect(processed).toEqual(['n-1']);

      await logger.recordDeletionWithVectorClock('note', 'n-2', 2, { writer: 2 } as never);
      await sync.syncFromOtherInstances();
      expect(processed).toEqual(['n-1', 'n-2']);
    });
  });

  describe('CRDT storage engine', () => {
    const silent = {
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
      setLevel: () => undefined,
      getLevel: () => 'info' as const,
    };
    // Bijective stand-in for zstd so the bytes can be checked through the adapter
    const compressionOptions = {
      compress: (d: Uint8Array): Promise<Uint8Array> =>
        Promise.resolve(Uint8Array.from([0x28, 0xb5, 0x2f, 0xfd, ...d])),
      decompress: (d: Uint8Array): Promise<Uint8Array> => Promise.resolve(d.slice(4)),
    };

    async function writeUpdates(
      logsDir: string,
      n: number,
      payloadBytes: number
    ): Promise<{ doc: Y.Doc; sequences: Map<string, number> }> {
      const doc = new Y.Doc();
      const sequences = new Map<string, number>();
      const writer = createLogWriter({
        logsDir,
        profileId: 'prof',
        instanceId: 'inst',
        fs: rig.fs,
        compressionOptions,
        logTag: 'test',
        logger: silent,
      });
      const text = doc.getText('t');
      for (let i = 0; i < n; i++) {
        let update: Uint8Array | undefined;
        doc.once('update', (u: Uint8Array) => {
          update = u;
        });
        text.insert(text.length, `${i}:${'x'.repeat(payloadBytes)};`);
        if (!update) throw new Error('no update');
        await saveUpdateDirect({ seqKey: 'k', writer, update, sequences });
      }
      await writer.finalize();
      return { doc, sequences };
    }

    it('saves updates and reloads an identical Y.Doc from disk', async () => {
      const logsDir = `${SD}/notes/e1/logs`;
      await rig.fs.mkdir(logsDir);
      const { doc, sequences } = await writeUpdates(logsDir, 25, 40);
      const loaded = await loadFromDisk({
        snapshotsDir: `${SD}/notes/e1/snapshots`,
        logsDir,
        fs: rig.fs,
        compressionOptions,
        logTag: 'test',
        logger: silent,
      });
      expect(loaded.doc.getText('t').toString()).toBe(doc.getText('t').toString());
      expect(Object.values(loaded.vectorClock)[0]?.sequence).toBe(sequences.get('k'));
    });

    it('rotates to .crdtlog.zst, deletes the original, and still loads everything', async () => {
      const logsDir = `${SD}/notes/e2/logs`;
      await rig.fs.mkdir(logsDir);
      // default rotation is 10 MiB, so write ~11 MiB in 1 MiB updates
      const { doc } = await writeUpdates(logsDir, 11, 1024 * 1024);
      const names = await rig.fs.listFiles(logsDir);
      const compressed = names.filter((n) => n.endsWith('.crdtlog.zst'));
      expect(compressed).toHaveLength(1);
      expect(names.filter((n) => n.endsWith('.crdtlog'))).toHaveLength(1);
      const loaded = await loadFromDisk({
        snapshotsDir: `${SD}/notes/e2/snapshots`,
        logsDir,
        fs: rig.fs,
        compressionOptions,
        logTag: 'test',
        logger: silent,
      });
      expect(loaded.doc.getText('t').toString()).toBe(doc.getText('t').toString());
    }, 60_000);

    it('applies only new records when resuming from a vector clock', async () => {
      const logsDir = `${SD}/notes/e3/logs`;
      await rig.fs.mkdir(logsDir);
      const doc = new Y.Doc();
      const sequences = new Map<string, number>();
      const writer = createLogWriter({
        logsDir,
        profileId: 'prof',
        instanceId: 'inst',
        fs: rig.fs,
        compressionOptions: undefined,
        logTag: 'test',
        logger: silent,
      });
      const t = doc.getText('t');
      const append = async (s: string): Promise<void> => {
        let update: Uint8Array | undefined;
        doc.once('update', (u: Uint8Array) => {
          update = u;
        });
        t.insert(t.length, s);
        if (!update) throw new Error('no update');
        await saveUpdateDirect({ seqKey: 'k', writer, update, sequences });
      };
      await append('one;');
      await append('two;');
      const first = await loadFromDisk({
        snapshotsDir: `${SD}/notes/e3/snapshots`,
        logsDir,
        fs: rig.fs,
        compressionOptions: undefined,
        logTag: 'test',
        logger: silent,
      });
      await append('three;');
      await applyLogRecords({
        doc: first.doc,
        vectorClock: first.vectorClock,
        logsDir,
        fs: rig.fs,
        compressionOptions: undefined,
        logTag: 'test',
        logger: silent,
      });
      expect(first.doc.getText('t').toString()).toBe('one;two;three;');
    });
  });

  describe('ActivitySync', () => {
    it('picks up another instance, skips unchanged polls, then sees new entries', async () => {
      const dir = `${SD}/activity`;
      await rig.fs.mkdir(dir);
      const logger = new ActivityLogger(rig.fs, dir);
      logger.setIds('prof', 'writer');
      await logger.findOrCreateLogFile();
      await logger.initialize();

      const reloads: string[] = [];
      const sync = new ActivitySync(rig.fs, 'reader', dir, 'sd1', {
        reloadNote: (id) => {
          reloads.push(id);
          return Promise.resolve();
        },
        reloadItem: (_type, id) => {
          reloads.push(id);
          return Promise.resolve();
        },
        getLoadedNotes: () => [],
        checkCRDTLogExists: () => Promise.resolve(true),
        checkItemExists: () => Promise.resolve(true),
      });
      sync.setProfileId('other');

      await logger.recordNoteActivity('note-a', 1);
      await logger.recordNoteActivity('note-b', 1);
      expect([...(await sync.syncFromOtherInstances())].sort()).toEqual(['note-a', 'note-b']);
      await sync.waitForPendingSyncs();

      const statSpy = jest.spyOn(rig.fs, 'readFile');
      expect(await sync.syncFromOtherInstances()).toEqual(new Set()); // unchanged
      expect(statSpy).not.toHaveBeenCalled(); // size-based skip, no read
      statSpy.mockRestore();

      await logger.recordNoteActivity('note-c', 1);
      expect([...(await sync.syncFromOtherInstances())]).toEqual(['note-c']);
      await sync.waitForPendingSyncs();
    });
  });

  describe('media storage', () => {
    it('saves, reads back, lists and deletes an image', async () => {
      const sd = new SyncDirectoryStructure(rig.fs, { id: 'sd1', path: SD, label: 'SD' });
      const media = new MediaStorage(rig.fs, sd);
      const png = crypto.randomBytes(150_000);
      const saved = await media.saveMedia('note', 'note-1', png, 'image/png', 'pic.png');
      const back = await media.readMedia('note', 'note-1', saved.attachmentId, 'image/png');
      expect(back).not.toBeNull();
      expect(Buffer.from(back ?? new Uint8Array())).toEqual(Buffer.from(png));
      expect(await media.listMedia('note', 'note-1')).toHaveLength(1);
      await media.deleteMedia('note', 'note-1', saved.attachmentId, 'image/png');
      expect(await media.mediaExists('note', 'note-1', saved.attachmentId, 'image/png')).toBe(
        false
      );
    });
  });

  it(`stores ${mode === 'encrypted' ? 'only NCE1 ciphertext' : 'plain bytes'} on disk`, async () => {
    await rig.fs.writeFile(`${SD}/notes/probe`, bytes('very distinctive plaintext marker'));
    const stored = rig.raw.files.get(`${SD}/notes/probe`) ?? new Uint8Array();
    const leaks = Buffer.from(stored).includes(Buffer.from('distinctive plaintext'));
    expect(leaks).toBe(mode === 'plain');
    if (mode === 'encrypted') expect(scanFrames(stored).header).toBeDefined();
    if (mode === 'encrypted') expect(stored.length).toBeGreaterThan(HEADER_BYTES);
  });
});
