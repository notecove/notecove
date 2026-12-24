/**
 * @jest-environment node
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const created: { id: string; name: string; path: string }[] = [];
const encryption: { id: string; encrypted: boolean; keyId: string | null }[] = [];
jest.mock('../database', () => ({
  BetterSqliteAdapter: jest.fn().mockImplementation(() => ({})),
  SqliteDatabase: jest.fn().mockImplementation(() => ({
    initialize: jest.fn().mockResolvedValue(undefined),
    createStorageDir: jest.fn(async (id: string, name: string, path: string) => {
      created.push({ id, name, path });
    }),
    setStorageDirEncryption: jest.fn(
      async (id: string, encrypted: boolean, keyId: string | null) => {
        encryption.push({ id, encrypted, keyId });
      }
    ),
    close: jest.fn().mockResolvedValue(undefined),
  })),
}));
jest.mock('../logger', () => ({
  mainLogger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { SdKeyService } from '../storage/sd-key-service';
import {
  getSdFileSystem,
  getSdKeyRegistry,
  resetSdFileSystemForTests,
} from '../storage/sd-file-system';
import { initializeProfileDatabase } from '../profile-database-init';

describe('initializeProfileDatabase with encryption', () => {
  let root: string;
  let keyService: SdKeyService;

  beforeEach(async () => {
    created.length = 0;
    encryption.length = 0;
    resetSdFileSystemForTests();
    root = await mkdtemp(join(tmpdir(), 'nc-profinit-'));
    keyService = new SdKeyService({
      crypto: new NodeCryptoProvider(),
      registry: getSdKeyRegistry(),
      safeStorage: {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'keychain',
        encryptString: (s: string) => Buffer.from(s),
        decryptString: (b: Buffer) => b.toString(),
      },
      cacheDir: join(root, 'cache'),
      sdFs: getSdFileSystem(),
      argon2Params: { memoryKiB: 64, iterations: 1, parallelism: 1, length: 32 },
    });
  });

  afterEach(async () => {
    resetSdFileSystemForTests();
    await rm(root, { recursive: true, force: true });
  });

  it('creates an encrypted SD, flags the row, and returns the recovery key', async () => {
    const storage = join(root, 'storage');
    const result = await initializeProfileDatabase(join(root, 'p.db'), storage, 'Vault', {
      keyService,
      passphrase: 'correct horse',
    });

    expect(result.recoveryKey).toMatch(/\S+/);
    expect(await readFile(join(storage, 'SD_VERSION'), 'utf8')).toBe('2');
    expect(await readFile(join(storage, 'SD_ID'), 'utf8')).toBe(result.sdId);
    expect(existsSync(join(storage, 'keys', 'KEYINFO'))).toBe(true);
    expect(created).toEqual([{ id: result.sdId, name: 'Vault', path: storage }]);
    expect(encryption).toEqual([{ id: result.sdId, encrypted: true, keyId: expect.any(String) }]);
    expect(getSdKeyRegistry().resolve(storage)?.state.kind).toBe('unlocked');
  });

  it('takes the key and files back out when a later step fails', async () => {
    const storage = join(root, 'storage');
    const forget = jest.spyOn(keyService, 'forget');
    created.length = 0;
    // Make the DB row insert fail after the keys exist
    const { SqliteDatabase } = jest.requireMock('../database');
    SqliteDatabase.mockImplementationOnce(() => ({
      initialize: jest.fn().mockResolvedValue(undefined),
      createStorageDir: jest.fn().mockRejectedValue(new Error('db down')),
      setStorageDirEncryption: jest.fn(),
      close: jest.fn().mockResolvedValue(undefined),
    }));

    await expect(
      initializeProfileDatabase(join(root, 'p.db'), storage, 'Vault', {
        keyService,
        passphrase: 'correct horse',
      })
    ).rejects.toThrow('db down');

    expect(forget).toHaveBeenCalled();
    expect(existsSync(storage)).toBe(false);
    expect(getSdKeyRegistry().resolve(storage)).toBeFalsy();
  });

  it('rejects a non-empty target folder', async () => {
    const storage = join(root, 'storage');
    await mkdir(storage);
    await writeFile(join(storage, 'mine.txt'), 'keep');
    await expect(
      initializeProfileDatabase(join(root, 'p.db'), storage, 'Vault', {
        keyService,
        passphrase: 'correct horse',
      })
    ).rejects.toThrow(/not empty/);
    expect(await readFile(join(storage, 'mine.txt'), 'utf8')).toBe('keep');
  });

  it('leaves plaintext profiles untouched', async () => {
    const result = await initializeProfileDatabase(join(root, 'p.db'), join(root, 's'), 'Plain');
    expect(result.recoveryKey).toBeUndefined();
    expect(encryption).toEqual([]);
  });

  describe('attaching an existing encrypted SD', () => {
    let storage: string;
    let recoveryKey: string;

    // "Another device" made the SD; this profile has never seen its key
    beforeEach(async () => {
      storage = join(root, 'shared');
      const made = await initializeProfileDatabase(join(root, 'a.db'), storage, 'Shared', {
        keyService,
        passphrase: 'correct horse',
      });
      recoveryKey = made.recoveryKey ?? '';
      await keyService.forget({ id: made.sdId, path: storage });
      created.length = 0;
      encryption.length = 0;
    });

    const attach = (secret: { passphrase: string } | { recoveryKey: string }, extra = {}) =>
      initializeProfileDatabase(join(root, 'b.db'), storage, 'Mine', {
        keyService,
        secret,
        ...extra,
      });

    it('unlocks with the passphrase, flags the row, and keeps the folder intact', async () => {
      const result = await attach({ passphrase: 'correct horse' });
      expect(result.recoveryKey).toBeUndefined();
      expect(created).toEqual([{ id: result.sdId, name: 'Mine', path: storage }]);
      expect(encryption).toEqual([{ id: result.sdId, encrypted: true, keyId: expect.any(String) }]);
      expect(await readFile(join(storage, 'SD_VERSION'), 'utf8')).toBe('2');
      expect(getSdKeyRegistry().resolve(storage)?.state.kind).toBe('unlocked');
    });

    it('unlocks with the recovery key', async () => {
      await attach({ recoveryKey });
      expect(encryption).toHaveLength(1);
    });

    it('fails on a wrong passphrase without creating a row or touching the folder', async () => {
      await expect(attach({ passphrase: 'nope nope nope' })).rejects.toThrow(/wrong passphrase/i);
      expect(created).toEqual([]);
      expect(existsSync(join(storage, 'keys', 'KEYINFO'))).toBe(true);
      expect(existsSync(join(storage, 'SD_ID'))).toBe(true);
    });

    it('fails clearly when the keys have not synced yet', async () => {
      await rm(join(storage, 'keys'), { recursive: true });
      await expect(attach({ passphrase: 'correct horse' })).rejects.toThrow(/still syncing/i);
      expect(created).toEqual([]);
    });

    it('needs a local password for password mode', async () => {
      await expect(attach({ passphrase: 'correct horse' }, { mode: 'password' })).rejects.toThrow(
        /local password/i
      );
    });

    it('forgets the key but leaves the folder when a later step fails', async () => {
      const { SqliteDatabase } = jest.requireMock('../database');
      SqliteDatabase.mockImplementationOnce(() => ({
        initialize: jest.fn().mockResolvedValue(undefined),
        createStorageDir: jest.fn().mockRejectedValue(new Error('db down')),
        setStorageDirEncryption: jest.fn(),
        close: jest.fn().mockResolvedValue(undefined),
      }));
      await expect(attach({ passphrase: 'correct horse' })).rejects.toThrow('db down');
      expect(existsSync(join(storage, 'SD_ID'))).toBe(true);
      expect(getSdKeyRegistry().resolve(storage)).toBeFalsy();
    });
  });
});
