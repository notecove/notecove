/**
 * @jest-environment node
 */
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'fs/promises';
import { existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { scanFrames } from '@shared/crypto/nce1';
import { SdKeyService, type SafeStorageLike } from '../sd-key-service';
import { getSdFileSystem, getSdKeyRegistry, resetSdFileSystemForTests } from '../sd-file-system';
import { SdOperations } from '../sd-operations';
import type { ConversionDb } from '../sd-conversion-service';

const FAST = { memoryKiB: 64, iterations: 1, parallelism: 1, length: 32 };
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

describe('SdOperations.createEncrypted', () => {
  let root: string;
  let rows: Map<string, Row>;
  let added: string[];
  let removed: string[];
  let failAddSd: boolean;
  let afterUnfreeze: jest.Mock;
  let ops: SdOperations;

  beforeEach(async () => {
    resetSdFileSystemForTests();
    root = await mkdtemp(join(tmpdir(), 'nc-ops-'));
    rows = new Map();
    added = [];
    removed = [];
    failAddSd = false;
    afterUnfreeze = jest.fn().mockResolvedValue(undefined);
    const keyService = new SdKeyService({
      crypto: new NodeCryptoProvider(),
      registry: getSdKeyRegistry(),
      safeStorage,
      cacheDir: join(root, 'cache'),
      sdFs: getSdFileSystem(),
      argon2Params: FAST,
    });
    const db: ConversionDb = {
      getStorageDir: (id) => Promise.resolve(rows.get(id) ?? null),
      getAllStorageDirs: () => Promise.resolve([...rows.values()]),
      createStorageDir: (id, name, path) => {
        rows.set(id, { id, name, path, encrypted: false, keyId: null });
        return Promise.resolve();
      },
      setStorageDirEncryption: (id, encrypted, keyId) => {
        Object.assign(rows.get(id) ?? {}, { encrypted, keyId });
        return Promise.resolve();
      },
      getActiveStorageDir: () => Promise.resolve(null),
      setActiveStorageDir: () => Promise.resolve(),
    };
    ops = new SdOperations({
      keyService,
      db,
      fs: getSdFileSystem(),
      registry: getSdKeyRegistry(),
      addSd: (id) => {
        if (failAddSd) return Promise.reject(new Error('init failed'));
        added.push(id);
        return Promise.resolve();
      },
      removeSd: (id) => {
        removed.push(id);
        rows.delete(id);
        return Promise.resolve();
      },
      afterUnfreeze,
      newId: () => 'newsd1',
    });
  });

  afterEach(async () => {
    resetSdFileSystemForTests();
    await rm(root, { recursive: true, force: true });
  });

  const opts = (over = {}) => ({
    name: 'Secret',
    parentPath: root,
    passphrase: 'correct horse',
    ...over,
  });

  it('creates <parent>/<name> as an unlocked encrypted SD and registers it', async () => {
    const result = await ops.createEncrypted(opts());

    const dir = join(root, 'Secret');
    expect(result.sdId).toBe('newsd1');
    expect(result.recoveryKey).toMatch(/\S+/);
    expect(await readFile(join(dir, 'SD_ID'), 'utf8')).toBe('newsd1');
    expect(await readFile(join(dir, 'SD_VERSION'), 'utf8')).toBe('2');
    expect(existsSync(join(dir, 'keys', 'KEYINFO'))).toBe(true);
    expect(rows.get('newsd1')).toMatchObject({ name: 'Secret', path: dir, encrypted: true });
    expect(rows.get('newsd1')?.keyId).toBeTruthy();
    expect(added).toEqual(['newsd1']);
    expect(getSdKeyRegistry().resolve(dir)?.state.kind).toBe('unlocked');
  });

  it('encrypts files written afterwards', async () => {
    await ops.createEncrypted(opts());
    const file = join(root, 'Secret', 'notes', 'a.crdtlog');
    await getSdFileSystem().mkdir(join(root, 'Secret', 'notes'));
    await getSdFileSystem().writeFile(file, new TextEncoder().encode('plain secret'));
    const raw = new Uint8Array(await readFile(file));
    expect(scanFrames(raw).frames.length).toBeGreaterThan(0);
    expect(Buffer.from(raw).toString('latin1')).not.toContain('plain secret');
  });

  it('uses an exact path when given instead of a parent', async () => {
    const path = join(root, 'elsewhere', 'vault');
    const result = await ops.createEncrypted({ name: 'Secret', path, passphrase: 'correct horse' });
    expect(result.path).toBe(path);
    expect(await readFile(join(path, 'SD_VERSION'), 'utf8')).toBe('2');
  });

  it.each(['', '  ', 'a/b', 'a\\b'])('rejects the invalid name %j', async (name) => {
    await expect(ops.createEncrypted(opts({ name }))).rejects.toThrow(/invalid/i);
  });

  it('rejects a duplicate name without touching the disk', async () => {
    rows.set('x', { id: 'x', name: 'secret', path: '/x', encrypted: false, keyId: null });
    await expect(ops.createEncrypted(opts())).rejects.toThrow(/already exists/i);
    expect(existsSync(join(root, 'Secret'))).toBe(false);
  });

  it('rejects a non-empty target and leaves it alone', async () => {
    await mkdir(join(root, 'Secret'));
    await writeFile(join(root, 'Secret', 'keep.txt'), 'keep');
    await expect(ops.createEncrypted(opts())).rejects.toThrow(/not empty/i);
    expect(await readdir(join(root, 'Secret'))).toEqual(['keep.txt']);
  });

  it('rolls back completely when bringing the SD online fails', async () => {
    failAddSd = true;
    await expect(ops.createEncrypted(opts())).rejects.toThrow('init failed');
    expect(existsSync(join(root, 'Secret'))).toBe(false);
    expect(getSdKeyRegistry().resolve(join(root, 'Secret'))).toBeNull();
    expect(rows.size).toBe(0);
    expect(removed).toEqual(['newsd1']);
  });

  it('needs a local password when password mode is requested', async () => {
    await expect(ops.createEncrypted(opts({ mode: 'password' }))).rejects.toThrow(
      /local password/i
    );
    expect(existsSync(join(root, 'Secret'))).toBe(false);
    const ok = await ops.createEncrypted(opts({ mode: 'password', localPassword: 'pw' }));
    expect(ok.mode).toBe('password');
  });

  describe('unfreeze', () => {
    it('removes the marker, thaws the registry and runs the hook', async () => {
      const sdPath = join(root, 'old');
      await mkdir(sdPath);
      await writeFile(join(sdPath, 'MIGRATED_TO'), '{}');
      rows.set('o', { id: 'o', name: 'Old', path: sdPath, encrypted: false, keyId: null });
      getSdKeyRegistry().freeze(sdPath);

      await ops.unfreeze('o');

      expect(existsSync(join(sdPath, 'MIGRATED_TO'))).toBe(false);
      expect(getSdKeyRegistry().isFrozen(sdPath)).toBe(false);
      expect(afterUnfreeze).toHaveBeenCalled();
    });

    it('rejects unknown spaces and tolerates an already missing marker', async () => {
      await expect(ops.unfreeze('nope')).rejects.toThrow(/not found/i);
      const sdPath = join(root, 'old');
      await mkdir(sdPath);
      rows.set('o', { id: 'o', name: 'Old', path: sdPath, encrypted: false, keyId: null });
      await expect(ops.unfreeze('o')).resolves.toBeUndefined();
    });
  });
});
