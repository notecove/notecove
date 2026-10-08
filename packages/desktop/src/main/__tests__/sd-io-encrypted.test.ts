/**
 * Encrypted round-trips for main-process modules that do SD file I/O (plan step 2.3).
 *
 * Each case runs against a real temp dir registered as an unlocked encrypted SD, so a module
 * that still uses raw `fs` on SD paths reads ciphertext or writes plaintext and fails here.
 */

import { join } from 'path';
import { createEncryptedSd, type EncryptedSdFixture } from './helpers/encrypted-sd';
import { readOcrSidecar, writeOcrSidecar } from '../services/ocr-sidecar';
import { writeSyncManifest } from '../sync-manifest-writer';
import { buildDeletedItemSet } from '../note-discovery';
import { FileAttachmentStorage } from '../services/file-attachment-storage';
import { MediaStorage, SyncDirectoryStructure } from '@notecove/shared';
import { getSdFileSystem } from '../storage/sd-file-system';
import { mkdtemp, writeFile, rm } from 'fs/promises';
import { tmpdir } from 'os';

const text = (b: Uint8Array): string => new TextDecoder().decode(b);
const contains = (haystack: Uint8Array, needle: string): boolean =>
  Buffer.from(haystack).includes(Buffer.from(needle));

describe('SD file I/O under an encrypted SD', () => {
  let sd: EncryptedSdFixture;

  beforeEach(async () => {
    sd = await createEncryptedSd();
  });

  afterEach(async () => {
    await sd.cleanup();
  });

  describe('ocr-sidecar', () => {
    it('writes the sidecar encrypted and reads it back', async () => {
      const dir = join(sd.root, 'notes', 'a', 'b', 'note1', 'attachments');
      await sd.write('notes/a/b/note1/attachments/.keep', 'x');

      await writeOcrSidecar(dir, 'att1', 'secret ocr text');

      expect(contains(await sd.readRaw('notes/a/b/note1/attachments/att1.ocr.txt'), 'secret')).toBe(
        false
      );
      expect(await readOcrSidecar(dir, 'att1')).toBe('secret ocr text');
    });

    it('reads a sidecar written through the adapter', async () => {
      await sd.write('notes/a/b/note1/attachments/att2.ocr.txt', 'hello');
      expect(await readOcrSidecar(join(sd.root, 'notes/a/b/note1/attachments'), 'att2')).toBe(
        'hello'
      );
    });

    it('returns null when the sidecar does not exist', async () => {
      await sd.write('notes/a/b/note1/attachments/.keep', 'x');
      expect(await readOcrSidecar(join(sd.root, 'notes/a/b/note1/attachments'), 'nope')).toBeNull();
    });
  });

  describe('sync-manifest-writer', () => {
    it('writes the manifest encrypted', async () => {
      const db = {
        getNotesBySd: async () => [{ id: 'note-zzz' }],
        getFoldersBySd: async () => [],
        getTaskRepository: () => ({ listTasks: async () => [] }),
        getProjectRepository: () => ({ listProjects: async () => [] }),
        getSmartFolderRepository: () => ({ getSmartFoldersBySd: async () => [] }),
      };
      const file = await writeSyncManifest(db as never, 'sd-1', sd.root);
      const rel = file.slice(sd.root.length + 1);

      expect(contains(await sd.readRaw(rel), 'note-zzz')).toBe(false);
      expect(JSON.parse(text(await sd.read(rel))).notes).toEqual(['note-zzz']);
    });
  });

  describe('note-discovery', () => {
    it('reads deletion logs from an encrypted SD', async () => {
      await sd.write('deleted/inst1.log', 'note|gone-1|1000|{}\n');
      expect(await buildDeletedItemSet(sd.root)).toEqual(new Set(['gone-1']));
    });
  });

  describe('file-attachment-storage', () => {
    it('stores the file and metadata encrypted, from a plain source file', async () => {
      const srcDir = await mkdtemp(join(tmpdir(), 'nc-src-'));
      try {
        const src = join(srcDir, 'report.docx');
        await writeFile(src, 'TOP SECRET BODY');
        const upserts: { id: string }[] = [];
        const database = {
          getStorageDir: async () => ({ id: 'sd-1', path: sd.root, name: 'SD' }),
          upsertAttachment: async (a: { id: string }) => {
            upserts.push(a);
          },
        };
        const service = new FileAttachmentStorage(database as never);

        const result = await service.storeFile({
          itemType: 'note',
          itemId: 'abcdef123456',
          sdId: 'sd-1',
          filePath: src,
          mimeType: 'application/octet-stream',
          attachmentId: 'ATT1',
        });

        expect(result.attachmentId).toBe('ATT1');
        const fsa = getSdFileSystem();
        const media = new MediaStorage(
          fsa,
          new SyncDirectoryStructure(fsa, { id: 'sd-1', path: sd.root, label: 'SD' })
        );
        const metaRel = media
          .getMediaMetadataPath('note', 'abcdef123456', 'ATT1')
          .slice(sd.root.length + 1);
        const fileRel = metaRel.replace('.meta.json', '.docx');
        expect(contains(await sd.readRaw(fileRel), 'TOP SECRET')).toBe(false);
        expect(text(await sd.read(fileRel))).toBe('TOP SECRET BODY');
        expect(JSON.parse(text(await sd.read(metaRel))).filename).toBe('report.docx');
      } finally {
        await rm(srcDir, { recursive: true, force: true });
      }
    });
  });
});
