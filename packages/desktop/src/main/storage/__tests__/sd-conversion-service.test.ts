/**
 * @jest-environment node
 */
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'fs/promises';
import { existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { scanFrames } from '@shared/crypto/nce1';
import { SdKeyService, type SafeStorageLike } from '../sd-key-service';
import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { getSdFileSystem, getSdKeyRegistry, resetSdFileSystemForTests } from '../sd-file-system';
import { SdConversionService, type ConversionDb } from '../sd-conversion-service';

const FAST = { memoryKiB: 64, iterations: 1, parallelism: 1, length: 32 };
const crypto = new NodeCryptoProvider();
const safeStorage: SafeStorageLike = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'keychain',
  encryptString: (s) => Buffer.from('ss:' + Buffer.from(s).toString('base64')),
  decryptString: (b) => Buffer.from(b.toString().slice(3), 'base64').toString(),
};

interface Row {
  id: string;
  name: string;
  path: string;
  encrypted: boolean;
  keyId: string | null;
}

describe('SdConversionService', () => {
  let root: string;
  let src: string;
  let rows: Map<string, Row>;
  let active: string;
  let added: string[];
  let removed: string[];
  let pendingDeletions: {
    sdId: string;
    path: string;
    name: string;
    wasEncrypted: boolean;
    newSdId: string;
  }[];
  let failAt: Set<string>;
  let service: SdConversionService;
  let keyService: SdKeyService;

  const body = 'note body '.repeat(50);

  beforeEach(async () => {
    resetSdFileSystemForTests();
    root = await mkdtemp(join(tmpdir(), 'nc-conv-'));
    src = join(root, 'old');
    await mkdir(join(src, 'notes', 'n1', 'logs'), { recursive: true });
    await writeFile(join(src, 'notes', 'n1', 'logs', 'i_1.crdtlog'), body);
    await writeFile(join(src, 'SD_ID'), 'oldsdid');
    await writeFile(join(src, 'SD_VERSION'), '1');

    rows = new Map([
      ['oldsdid', { id: 'oldsdid', name: 'Work', path: src, encrypted: false, keyId: null }],
    ]);
    active = 'oldsdid';
    added = [];
    removed = [];
    pendingDeletions = [];
    failAt = new Set();

    keyService = new SdKeyService({
      crypto,
      registry: getSdKeyRegistry(),
      safeStorage,
      cacheDir: join(root, 'cache'),
      sdFs: getSdFileSystem(),
      argon2Params: FAST,
    });
    const db: ConversionDb = {
      getStorageDir: (id) => Promise.resolve(rows.get(id) ?? null),
      createStorageDir: (id, name, path) => {
        if (failAt.has('createStorageDir')) return Promise.reject(new Error('UNIQUE constraint'));
        rows.set(id, { id, name, path, encrypted: false, keyId: null });
        return Promise.resolve();
      },
      setStorageDirEncryption: (id, encrypted, keyId) => {
        if (failAt.has('setEncryption')) return Promise.reject(new Error('db write failed'));
        const r = rows.get(id);
        if (r) Object.assign(r, { encrypted, keyId });
        return Promise.resolve();
      },
      getAllStorageDirs: () => Promise.resolve([...rows.values()]),
      getActiveStorageDir: () => Promise.resolve(rows.get(active) ?? null),
      setActiveStorageDir: (id) => {
        active = id;
        return Promise.resolve();
      },
    };
    let n = 0;
    service = new SdConversionService({
      keyService,
      db,
      fs: getSdFileSystem(),
      registry: getSdKeyRegistry(),
      addSd: (id) => {
        if (failAt.has('addSd')) return Promise.reject(new Error('init failed'));
        added.push(id);
        return Promise.resolve();
      },
      removeSd: (id) => {
        if (failAt.has('removeSd') && id === 'oldsdid')
          return Promise.reject(new Error('teardown failed'));
        removed.push(id);
        if (id !== 'oldsdid') rows.delete(id); // the real removal deletes the profile row
        return Promise.resolve();
      },
      recordPendingDeletion: (entry) => {
        pendingDeletions.push(entry);
        return Promise.resolve();
      },
      newId: () => `newsdid${++n}`,
    });
  });

  afterEach(async () => {
    resetSdFileSystemForTests();
    await rm(root, { recursive: true, force: true });
  });

  const encryptOpts = (target: string) => ({
    sdId: 'oldsdid',
    targetPath: target,
    name: 'Work (encrypted)',
    passphrase: 'correct horse',
  });

  describe('when the key service is unavailable (e.g. headless mode)', () => {
    function makeServiceWithoutKeyService(): SdConversionService {
      return new SdConversionService({
        keyService: undefined,
        db: {
          getStorageDir: (id) => Promise.resolve(rows.get(id) ?? null),
          createStorageDir: () => Promise.resolve(),
          setStorageDirEncryption: () => Promise.resolve(),
          getAllStorageDirs: () => Promise.resolve([...rows.values()]),
          getActiveStorageDir: () => Promise.resolve(rows.get(active) ?? null),
          setActiveStorageDir: () => Promise.resolve(),
        },
        fs: getSdFileSystem(),
        registry: getSdKeyRegistry(),
        addSd: () => Promise.resolve(),
        removeSd: () => Promise.resolve(),
        recordPendingDeletion: () => Promise.resolve(),
      });
    }

    it('encrypt rejects clearly instead of proceeding without a key service', async () => {
      const noKeyService = makeServiceWithoutKeyService();
      await expect(noKeyService.encrypt(encryptOpts(join(root, 'enc')))).rejects.toThrow(
        /not available/i
      );
    });

    it('decrypt rejects clearly instead of proceeding without a key service', async () => {
      const noKeyService = makeServiceWithoutKeyService();
      await expect(
        noKeyService.decrypt({ sdId: 'oldsdid', targetPath: join(root, 'plain'), name: 'Plain' })
      ).rejects.toThrow(/not available/i);
    });
  });

  describe('encrypt', () => {
    it('creates an encrypted copy with a new SD_ID and switches the profile over', async () => {
      const target = join(root, 'new');

      const result = await service.encrypt(encryptOpts(target));

      expect(result.newSdId).toBe('newsdid1');
      expect(result.recoveryKey).toMatch(/\S+/);
      // ciphertext on disk, plaintext through the adapter
      const raw = new Uint8Array(await readFile(join(target, 'notes/n1/logs/i_1.crdtlog')));
      expect(scanFrames(raw).frames.length).toBeGreaterThan(0);
      expect(Buffer.from(raw).toString('latin1')).not.toContain('note body');
      expect(
        new TextDecoder().decode(
          await getSdFileSystem().readFile(join(target, 'notes/n1/logs/i_1.crdtlog'))
        )
      ).toBe(body);
      expect(await readFile(join(target, 'SD_ID'), 'utf8')).toBe('newsdid1');
      expect(await readFile(join(target, 'SD_VERSION'), 'utf8')).toBe('2');
      // profile switch-over
      expect(rows.get('newsdid1')).toMatchObject({
        name: 'Work (encrypted)',
        path: target,
        encrypted: true,
      });
      expect(rows.get('newsdid1')?.keyId).toMatch(/^[0-9a-z]{20,}$/);
      expect(added).toEqual(['newsdid1']);
      expect(removed).toEqual(['oldsdid']);
      expect(active).toBe('newsdid1');
      // the old directory stays on disk, frozen with MIGRATED_TO
      expect(existsSync(join(src, 'MIGRATED_TO'))).toBe(true);
      expect(existsSync(join(src, 'notes/n1/logs/i_1.crdtlog'))).toBe(true);
    });

    it('records a pending-deletion entry for the old SD', async () => {
      const target = join(root, 'new');
      const result = await service.encrypt(encryptOpts(target));

      expect(pendingDeletions).toEqual([
        { sdId: 'oldsdid', path: src, name: 'Work', wasEncrypted: false, newSdId: result.newSdId },
      ]);
    });

    it('keeps the active SD when a different SD was active', async () => {
      rows.set('other', {
        id: 'other',
        name: 'O',
        path: join(root, 'o'),
        encrypted: false,
        keyId: null,
      });
      active = 'other';
      await service.encrypt(encryptOpts(join(root, 'new')));
      expect(active).toBe('other');
    });

    it('reports progress', async () => {
      const counts: number[] = [];
      await service.encrypt({
        ...encryptOpts(join(root, 'new')),
        onProgress: (p) => counts.push(p.filesCopied),
      });
      expect(counts.length).toBeGreaterThan(0);
    });

    it('rolls everything back when the copy fails', async () => {
      const target = join(root, 'new');
      await expect(
        service.encrypt({
          ...encryptOpts(target),
          onProgress: () => {
            throw new Error('disk full');
          },
        })
      ).rejects.toThrow('disk full');

      expect(existsSync(target)).toBe(false);
      expect(getSdKeyRegistry().resolve(target)).toBeNull();
      expect(existsSync(join(src, 'MIGRATED_TO'))).toBe(false);
      expect(rows.has('newsdid1')).toBe(false);
      expect(added).toEqual([]);
      expect(removed).toEqual([]);
    });

    it('refuses a target that already has content, without touching it', async () => {
      const target = join(root, 'new');
      await mkdir(target);
      await writeFile(join(target, 'precious.txt'), 'keep');

      await expect(service.encrypt(encryptOpts(target))).rejects.toThrow(/not empty/i);

      expect(await readdir(target)).toEqual(['precious.txt']);
    });

    it('accepts an existing empty directory', async () => {
      const target = join(root, 'new');
      await mkdir(target);
      await service.encrypt(encryptOpts(target));
      expect(rows.get('newsdid1')?.encrypted).toBe(true);
    });

    it('refuses a target inside the source', async () => {
      await expect(service.encrypt(encryptOpts(join(src, 'sub')))).rejects.toThrow(/inside/i);
    });

    it('refuses an SD that is already encrypted', async () => {
      rows.get('oldsdid')!.encrypted = true;
      await expect(service.encrypt(encryptOpts(join(root, 'new')))).rejects.toThrow(
        /already encrypted/i
      );
    });

    it('refuses a name already used by another storage space, before copying anything', async () => {
      const target = join(root, 'new');
      await expect(service.encrypt({ ...encryptOpts(target), name: 'work' })).rejects.toThrow(
        /already (exists|used)/i
      );
      expect(existsSync(target)).toBe(false);
      expect(existsSync(join(src, 'MIGRATED_TO'))).toBe(false);
    });

    it('refuses unknown SDs', async () => {
      await expect(
        service.encrypt({ ...encryptOpts(join(root, 'new')), sdId: 'nope' })
      ).rejects.toThrow(/not found/i);
    });

    it('refuses legacy .yjson content and leaves the source untouched', async () => {
      await writeFile(join(src, 'notes', 'n1', 'old.yjson'), 'x');
      await expect(service.encrypt(encryptOpts(join(root, 'new')))).rejects.toThrow(/yjson/i);
      expect(existsSync(join(src, 'MIGRATED_TO'))).toBe(false);
      expect(existsSync(join(root, 'new'))).toBe(false);
    });
  });

  describe('failure after the copy has finished', () => {
    const expectSourceThawed = async (): Promise<void> => {
      expect(existsSync(join(src, 'MIGRATED_TO'))).toBe(false);
      expect(getSdKeyRegistry().isFrozen(src)).toBe(false);
      // writable again
      await getSdFileSystem().writeFile(
        join(src, 'notes/n1/logs/i_2.crdtlog'),
        new Uint8Array([1])
      );
    };

    it.each(['createStorageDir', 'setEncryption', 'addSd'])(
      'encrypt: %s failing unfreezes the source and removes the target',
      async (step) => {
        failAt.add(step);
        const target = join(root, 'new');

        await expect(service.encrypt(encryptOpts(target))).rejects.toThrow();

        await expectSourceThawed();
        expect(existsSync(target)).toBe(false);
        expect(getSdKeyRegistry().resolve(target)).toBeNull();
        expect(rows.has('newsdid1')).toBe(false);
        expect(active).toBe('oldsdid');
        expect(removed.filter((id) => id === 'oldsdid')).toEqual([]);
      }
    );

    it('encrypt: a failure bringing the new SD online also takes it offline again', async () => {
      failAt.add('addSd');
      await expect(service.encrypt(encryptOpts(join(root, 'new')))).rejects.toThrow('init failed');
      expect(removed).toContain('newsdid1');
    });

    it('decrypt: a failure unfreezes the encrypted source and leaves it unlocked', async () => {
      const enc = await service.encrypt(encryptOpts(join(root, 'enc')));
      added = [];
      removed = [];
      failAt.add('createStorageDir');
      const encPath = rows.get(enc.newSdId)!.path;

      await expect(
        service.decrypt({ sdId: enc.newSdId, targetPath: join(root, 'plain'), name: 'P' })
      ).rejects.toThrow();

      expect(existsSync(join(encPath, 'MIGRATED_TO'))).toBe(false);
      expect(getSdKeyRegistry().isFrozen(encPath)).toBe(false);
      expect(getSdKeyRegistry().resolve(encPath)?.state.kind).toBe('unlocked');
      expect(existsSync(join(root, 'plain'))).toBe(false);
    });

    it('does not undo a finished switch-over when removing the old SD fails', async () => {
      failAt.add('removeSd');
      const target = join(root, 'new');

      const result = await service.encrypt(encryptOpts(target));

      expect(result.newSdId).toBe('newsdid1');
      expect(rows.get('newsdid1')?.encrypted).toBe(true);
      expect(existsSync(join(target, 'SD_ID'))).toBe(true);
      expect(result.oldSdRemoved).toBe(false);
    });

    it('still records the pending-deletion entry when removing the old SD from the profile fails', async () => {
      failAt.add('removeSd');
      const target = join(root, 'new');

      const result = await service.encrypt(encryptOpts(target));

      expect(result.oldSdRemoved).toBe(false);
      expect(pendingDeletions).toEqual([
        { sdId: 'oldsdid', path: src, name: 'Work', wasEncrypted: false, newSdId: result.newSdId },
      ]);
    });
  });

  describe('decrypt', () => {
    async function makeEncrypted(): Promise<string> {
      const enc = join(root, 'enc');
      const out = await service.encrypt({ ...encryptOpts(enc) });
      // the encrypted copy becomes the profile's SD
      expect(rows.get(out.newSdId)?.encrypted).toBe(true);
      added = [];
      removed = [];
      return out.newSdId;
    }

    it('writes a plaintext copy and switches over', async () => {
      const encId = await makeEncrypted();
      const target = join(root, 'plain');

      const result = await service.decrypt({
        sdId: encId,
        targetPath: target,
        name: 'Work (plain)',
      });

      expect(result.newSdId).not.toBe(encId);
      expect(await readFile(join(target, 'notes/n1/logs/i_1.crdtlog'), 'utf8')).toBe(body);
      expect(await readFile(join(target, 'SD_VERSION'), 'utf8')).toBe('1');
      expect(existsSync(join(target, 'keys'))).toBe(false);
      expect(rows.get(result.newSdId)).toMatchObject({ encrypted: false, keyId: null });
      expect(removed).toEqual([encId]);
      expect(active).toBe(result.newSdId);
    });

    it('records a pending-deletion entry for the old (encrypted) SD', async () => {
      const encId = await makeEncrypted();
      pendingDeletions = [];
      const encPath = rows.get(encId)!.path;

      const result = await service.decrypt({
        sdId: encId,
        targetPath: join(root, 'plain'),
        name: 'Work (plain)',
      });

      expect(pendingDeletions).toEqual([
        {
          sdId: encId,
          path: encPath,
          name: 'Work (encrypted)',
          wasEncrypted: true,
          newSdId: result.newSdId,
        },
      ]);
    });

    it('refuses a locked SD', async () => {
      const encId = await makeEncrypted();
      getSdKeyRegistry().lock(rows.get(encId)!.path);
      await expect(
        service.decrypt({ sdId: encId, targetPath: join(root, 'plain'), name: 'x' })
      ).rejects.toThrow(/locked/i);
    });

    it('refuses an SD that is not encrypted', async () => {
      await expect(
        service.decrypt({ sdId: 'oldsdid', targetPath: join(root, 'plain'), name: 'x' })
      ).rejects.toThrow(/not encrypted/i);
    });

    it('leaves the encrypted SD usable when the copy fails', async () => {
      const encId = await makeEncrypted();
      await expect(
        service.decrypt({
          sdId: encId,
          targetPath: join(root, 'plain'),
          name: 'x',
          onProgress: () => {
            throw new Error('boom');
          },
        })
      ).rejects.toThrow('boom');
      expect(existsSync(join(root, 'plain'))).toBe(false);
      expect(getSdKeyRegistry().resolve(rows.get(encId)!.path)?.state.kind).toBe('unlocked');
      expect(removed).toEqual([]);
    });
  });
});
