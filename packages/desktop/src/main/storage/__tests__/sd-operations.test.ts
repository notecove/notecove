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
      recordPendingDeletion: () => Promise.resolve(),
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

describe('SdOperations.encrypt/decrypt (pass-through to SdConversionService)', () => {
  let root: string;
  let src: string;
  let rows: Map<string, Row>;
  let active: string;
  let added: string[];
  let removed: string[];
  let ops: SdOperations;

  const body = 'note body '.repeat(50);

  beforeEach(async () => {
    resetSdFileSystemForTests();
    root = await mkdtemp(join(tmpdir(), 'nc-ops-enc-'));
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
      createStorageDir: (id, name, path) => {
        rows.set(id, { id, name, path, encrypted: false, keyId: null });
        return Promise.resolve();
      },
      setStorageDirEncryption: (id, encrypted, keyId) => {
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
    ops = new SdOperations({
      keyService,
      db,
      fs: getSdFileSystem(),
      registry: getSdKeyRegistry(),
      addSd: (id) => {
        added.push(id);
        return Promise.resolve();
      },
      removeSd: (id) => {
        removed.push(id);
        if (id !== 'oldsdid') rows.delete(id);
        return Promise.resolve();
      },
      recordPendingDeletion: () => Promise.resolve(),
      newId: () => `newsdid${++n}`,
    });
  });

  afterEach(async () => {
    resetSdFileSystemForTests();
    await rm(root, { recursive: true, force: true });
  });

  it('encrypt succeeds when keyService is present (the guard does not block the real call)', async () => {
    const target = join(root, 'new');

    const result = await ops.encrypt({
      sdId: 'oldsdid',
      targetPath: target,
      name: 'Work (encrypted)',
      passphrase: 'correct horse',
    });

    expect(result.newSdId).toBeTruthy();
    expect(rows.get(result.newSdId)).toMatchObject({ encrypted: true });
    expect(await readFile(join(target, 'SD_VERSION'), 'utf8')).toBe('2');
  });

  it('decrypt succeeds when keyService is present (the guard does not block the real call)', async () => {
    const encrypted = await ops.encrypt({
      sdId: 'oldsdid',
      targetPath: join(root, 'enc'),
      name: 'Work (encrypted)',
      passphrase: 'correct horse',
    });

    const plainTarget = join(root, 'plain');
    const result = await ops.decrypt({
      sdId: encrypted.newSdId,
      targetPath: plainTarget,
      name: 'Work (plain)',
    });

    expect(rows.get(result.newSdId)).toMatchObject({ encrypted: false, keyId: null });
    expect(await readFile(join(plainTarget, 'notes/n1/logs/i_1.crdtlog'), 'utf8')).toBe(body);
  });
});

describe('SdOperations attach existing encrypted SD', () => {
  let root: string;
  let rows: Map<string, Row>;
  let added: string[];
  let removed: string[];
  let failAddSd: boolean;
  let creator: SdOperations;
  let attacher: SdOperations;

  const makeKeys = (cache: string) =>
    new SdKeyService({
      crypto: new NodeCryptoProvider(),
      registry: getSdKeyRegistry(),
      safeStorage,
      cacheDir: join(root, cache),
      sdFs: getSdFileSystem(),
      argon2Params: FAST,
    });

  const makeOps = (keyService: SdKeyService, table: Map<string, Row>, newId: string) =>
    new SdOperations({
      keyService,
      db: {
        getStorageDir: (id) => Promise.resolve(table.get(id) ?? null),
        getAllStorageDirs: () => Promise.resolve([...table.values()]),
        createStorageDir: (id, name, path) => {
          table.set(id, { id, name, path, encrypted: false, keyId: null });
          return Promise.resolve();
        },
        setStorageDirEncryption: (id, encrypted, keyId) => {
          Object.assign(table.get(id) ?? {}, { encrypted, keyId });
          return Promise.resolve();
        },
        getActiveStorageDir: () => Promise.resolve(null),
        setActiveStorageDir: () => Promise.resolve(),
      },
      fs: getSdFileSystem(),
      registry: getSdKeyRegistry(),
      addSd: (id) => {
        if (failAddSd) return Promise.reject(new Error('init failed'));
        added.push(id);
        return Promise.resolve();
      },
      removeSd: (id) => {
        removed.push(id);
        table.delete(id);
        return Promise.resolve();
      },
      recordPendingDeletion: () => Promise.resolve(),
      newId: () => newId,
    });

  let sdPath: string;
  let recoveryKey: string;

  beforeEach(async () => {
    resetSdFileSystemForTests();
    root = await mkdtemp(join(tmpdir(), 'nc-attach-'));
    rows = new Map();
    added = [];
    removed = [];
    failAddSd = false;
    // "Device A" makes the SD, then forgets it entirely
    const aKeys = makeKeys('cacheA');
    creator = makeOps(aKeys, new Map(), 'sd-from-a');
    const made = await creator.createEncrypted({
      name: 'Shared',
      parentPath: root,
      passphrase: 'correct horse',
    });
    sdPath = made.path;
    recoveryKey = made.recoveryKey;
    await aKeys.forget({ id: made.sdId, path: sdPath });
    added = [];
    // "Device B" is a different profile (own key cache)
    attacher = makeOps(makeKeys('cacheB'), rows, 'unused');
  });

  afterEach(async () => {
    resetSdFileSystemForTests();
    await rm(root, { recursive: true, force: true });
  });

  const attach = (over = {}) =>
    attacher.attachEncrypted({
      name: 'Mine',
      path: sdPath,
      secret: { passphrase: 'correct horse' },
      ...over,
    });

  it('inspects a path: encrypted SD, plain SD, and not an SD', async () => {
    expect(await attacher.inspectPath(sdPath)).toEqual({
      isSd: true,
      encrypted: true,
      sdId: 'sd-from-a',
      keysPresent: true,
      versionPending: false,
    });

    const plain = join(root, 'plain');
    await mkdir(plain);
    await writeFile(join(plain, 'SD_ID'), 'plain1');
    await writeFile(join(plain, 'SD_VERSION'), '1');
    expect(await attacher.inspectPath(plain)).toMatchObject({ isSd: true, encrypted: false });

    const empty = join(root, 'empty');
    await mkdir(empty);
    expect(await attacher.inspectPath(empty)).toMatchObject({ isSd: false, encrypted: false });
  });

  it('attaches with the passphrase, flags the row, and brings the SD up', async () => {
    const result = await attach();
    expect(result).toMatchObject({ status: 'attached', sdId: 'sd-from-a', mode: 'passwordless' });
    expect(rows.get('sd-from-a')).toMatchObject({
      name: 'Mine',
      path: sdPath,
      encrypted: true,
      keyId: expect.any(String),
    });
    expect(added).toEqual(['sd-from-a']);
    expect(getSdKeyRegistry().resolve(sdPath)?.state.kind).toBe('unlocked');
  });

  it('attaches with the recovery key', async () => {
    const result = await attach({ secret: { recoveryKey } });
    expect(result.status).toBe('attached');
  });

  it('reports a wrong passphrase without adding anything', async () => {
    expect(await attach({ secret: { passphrase: 'nope nope nope' } })).toEqual({
      status: 'wrong-secret',
    });
    expect(rows.size).toBe(0);
    expect(added).toEqual([]);
  });

  it('reports keys that have not synced yet, retryably', async () => {
    await rm(join(sdPath, 'keys'), { recursive: true });
    expect(await attach()).toEqual({ status: 'not-synced' });
    expect(rows.size).toBe(0);
  });

  it('reports retryably when SD_VERSION is still empty mid-sync, instead of "not encrypted"', async () => {
    await writeFile(join(sdPath, 'SD_VERSION'), '');
    expect(await attacher.inspectPath(sdPath)).toMatchObject({ isSd: true, versionPending: true });
    expect(await attach()).toEqual({ status: 'not-synced' });
    expect(rows.size).toBe(0);
  });

  it('still rejects a plain SD that has no SD_VERSION file as not encrypted', async () => {
    const legacy = join(root, 'legacy');
    await mkdir(legacy);
    await writeFile(join(legacy, 'SD_ID'), 'legacy1');
    expect(await attacher.inspectPath(legacy)).toMatchObject({ isSd: true, versionPending: false });
    await expect(attach({ path: legacy })).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('asks for a local password when password mode is requested without one', async () => {
    expect(await attach({ mode: 'password' })).toEqual({ status: 'local-password-required' });
    expect(rows.size).toBe(0);
  });

  it('supports password mode with a local password', async () => {
    const result = await attach({ mode: 'password', localPassword: 'local pw' });
    expect(result).toMatchObject({ status: 'attached', mode: 'password' });
  });

  it('rolls back the row and the key when bringing the SD up fails', async () => {
    failAddSd = true;
    await expect(attach()).rejects.toThrow('init failed');
    expect(removed).toEqual(['sd-from-a']);
    expect(rows.size).toBe(0);
    expect(getSdKeyRegistry().resolve(sdPath)).toBeNull();
  });

  it('refuses a plain SD, a non-SD folder, a duplicate and a taken name', async () => {
    const plain = join(root, 'plain');
    await mkdir(plain);
    await writeFile(join(plain, 'SD_ID'), 'plain1');
    await writeFile(join(plain, 'SD_VERSION'), '1');
    await expect(attach({ path: plain })).rejects.toThrow(/not encrypted/);

    const empty = join(root, 'empty');
    await mkdir(empty);
    await expect(attach({ path: empty })).rejects.toThrow(/storage directory/);

    await attach();
    await expect(attach({ name: 'Other' })).rejects.toThrow(/already/);
    rows.delete('sd-from-a');
    rows.set('x', { id: 'x', name: 'mine', path: '/else', encrypted: false, keyId: null });
    await expect(attach()).rejects.toThrow(/named "Mine"/);
  });

  it('classifies refusals: bad input vs conflict with what is already there', async () => {
    const empty = join(root, 'empty');
    await mkdir(empty);
    await expect(attach({ path: empty })).rejects.toMatchObject({
      name: 'AttachEncryptedError',
      kind: 'invalid',
    });
    await expect(attach({ name: 'a/b' })).rejects.toMatchObject({ kind: 'invalid' });
    await attach();
    await expect(attach({ name: 'Other' })).rejects.toMatchObject({ kind: 'conflict' });
    rows.delete('sd-from-a');
    rows.set('x', { id: 'x', name: 'mine', path: '/else', encrypted: false, keyId: null });
    await expect(attach()).rejects.toMatchObject({ kind: 'conflict' });
  });

  it('rolls back when the folder changes identity while it is being unlocked', async () => {
    const real = attacher.inspectPath.bind(attacher);
    const spy = jest
      .spyOn(attacher, 'inspectPath')
      .mockImplementationOnce(real)
      .mockImplementationOnce(async (p) => ({ ...(await real(p)), sdId: 'someone-else' }));
    await expect(attach()).rejects.toMatchObject({ kind: 'conflict' });
    spy.mockRestore();
    expect(rows.size).toBe(0);
    expect(added).toEqual([]);
    expect(getSdKeyRegistry().resolve(sdPath)?.state.kind).not.toBe('unlocked');
  });
});

describe('SdOperations without a keyService (headless mode)', () => {
  let root: string;
  let rows: Map<string, Row>;
  let ops: SdOperations;

  beforeEach(async () => {
    resetSdFileSystemForTests();
    root = await mkdtemp(join(tmpdir(), 'nc-headless-ops-'));
    rows = new Map();
    ops = new SdOperations({
      // No keyService: this is how the headless daemon constructs SdOperations today
      // (encryption isn't wired up there). Operations that don't need encryption must
      // still work; the ones that do must fail clearly instead of crashing on
      // `undefined.createSd`/`undefined.unlock`.
      db: {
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
      },
      fs: getSdFileSystem(),
      registry: getSdKeyRegistry(),
      addSd: () => Promise.resolve(),
      removeSd: () => Promise.resolve(),
      recordPendingDeletion: () => Promise.resolve(),
    });
  });

  afterEach(async () => {
    resetSdFileSystemForTests();
    await rm(root, { recursive: true, force: true });
  });

  it('inspects a plain, unencrypted storage directory with no keyService', async () => {
    const plain = join(root, 'plain');
    await mkdir(plain);
    await writeFile(join(plain, 'SD_ID'), 'plain1');
    await writeFile(join(plain, 'SD_VERSION'), '1');
    expect(await ops.inspectPath(plain)).toMatchObject({ isSd: true, encrypted: false });
  });

  it('unfreezes a thawed SD with no keyService', async () => {
    const sdPath = join(root, 'old');
    await mkdir(sdPath);
    await writeFile(join(sdPath, 'MIGRATED_TO'), '{}');
    rows.set('o', { id: 'o', name: 'Old', path: sdPath, encrypted: false, keyId: null });
    getSdKeyRegistry().freeze(sdPath);

    await ops.unfreeze('o');

    expect(existsSync(join(sdPath, 'MIGRATED_TO'))).toBe(false);
    expect(getSdKeyRegistry().isFrozen(sdPath)).toBe(false);
  });

  it('rejects createEncrypted with a clear error instead of crashing', async () => {
    await expect(
      ops.createEncrypted({ name: 'Secret', parentPath: root, passphrase: 'x' })
    ).rejects.toThrow('Encryption is not available');
  });

  it('rejects attachEncrypted with a clear error instead of crashing', async () => {
    const plain = join(root, 'plain');
    await mkdir(plain);
    await writeFile(join(plain, 'SD_ID'), 'plain1');
    await writeFile(join(plain, 'SD_VERSION'), '2');
    await expect(
      ops.attachEncrypted({ name: 'Mine', path: plain, secret: { passphrase: 'x' } })
    ).rejects.toThrow('Encryption is not available');
  });

  it('rejects encrypt/decrypt with a clear error instead of crashing', async () => {
    await expect(
      ops.encrypt({ sdId: 'x', targetPath: join(root, 'y'), name: 'y', passphrase: 'x' })
    ).rejects.toThrow('Encryption is not available');
    await expect(
      ops.decrypt({ sdId: 'x', targetPath: join(root, 'y'), name: 'y' })
    ).rejects.toThrow('Encryption is not available');
  });
});
