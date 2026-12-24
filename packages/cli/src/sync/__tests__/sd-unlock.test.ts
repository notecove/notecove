import type { FileStats, FileSystemAdapter } from '@notecove/shared';
import { NodeCryptoProvider } from '@notecove/shared/crypto/node';
import { SdKeyMaterial } from '@notecove/shared/crypto/sd-key-material';
import { EncryptingFileSystemAdapter } from '@notecove/shared/crypto/encrypting-fs-adapter';
import { openSd, isEncryptedSd, SdUnlockError } from '../sd-unlock';

// Real Argon2id is memory-hard by design; use cheap params so these tests stay fast.
// Mirrors packages/shared/src/crypto/__tests__/sd-key-material.test.ts's own FAST const.
const FAST = { memoryKiB: 64, iterations: 1, parallelism: 1, length: 32 };

class MemoryFs implements FileSystemAdapter {
  readonly files = new Map<string, Uint8Array>();

  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.files.has(path));
  }

  mkdir(): Promise<void> {
    return Promise.resolve();
  }

  readFile(path: string): Promise<Uint8Array> {
    const data = this.files.get(path);
    if (!data) return Promise.reject(enoent(path));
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
    for (const p of this.files.keys()) {
      if (p.startsWith(prefix) && !p.slice(prefix.length).includes('/')) {
        names.push(p.slice(prefix.length));
      }
    }
    return Promise.resolve(names);
  }

  joinPath(...segments: string[]): string {
    return segments.join('/').replace(/\/+/g, '/');
  }

  basename(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1);
  }

  stat(path: string): Promise<FileStats> {
    const data = this.files.get(path);
    if (!data) return Promise.reject(enoent(path));
    return Promise.resolve({ size: data.length, mtimeMs: 0, ctimeMs: 0 });
  }

  rename(oldPath: string, newPath: string): Promise<void> {
    const data = this.files.get(oldPath);
    if (!data) return Promise.reject(enoent(oldPath));
    this.files.delete(oldPath);
    this.files.set(newPath, data);
    return Promise.resolve();
  }
}

function enoent(path: string): Error {
  const e = new Error(`ENOENT: no such file or directory, '${path}'`) as NodeJS.ErrnoException;
  e.code = 'ENOENT';
  return e;
}

const SD = '/sd';

async function createEncryptedFixture(
  disk: MemoryFs,
  passphrase: string
): Promise<{ recoveryKey: string }> {
  const crypto = new NodeCryptoProvider();
  const km = new SdKeyMaterial(crypto, disk, SD, { argon2Params: FAST });
  const created = await km.create({ passphrase });
  created.contentKey.fill(0);
  return { recoveryKey: created.recoveryKey };
}

describe('isEncryptedSd', () => {
  it('is false for a plain SD with neither KEYINFO nor SD_VERSION', async () => {
    const disk = new MemoryFs();
    expect(await isEncryptedSd(disk, SD)).toBe(false);
  });

  it('is true when keys/KEYINFO exists', async () => {
    const disk = new MemoryFs();
    await createEncryptedFixture(disk, 'correct horse battery staple');
    expect(await isEncryptedSd(disk, SD)).toBe(true);
  });

  it('is true when SD_VERSION is 2, even without KEYINFO (not yet synced down)', async () => {
    const disk = new MemoryFs();
    await disk.writeFile(disk.joinPath(SD, 'SD_VERSION'), new TextEncoder().encode('2'));
    expect(await isEncryptedSd(disk, SD)).toBe(true);
  });

  it('is false when SD_VERSION is 1', async () => {
    const disk = new MemoryFs();
    await disk.writeFile(disk.joinPath(SD, 'SD_VERSION'), new TextEncoder().encode('1'));
    expect(await isEncryptedSd(disk, SD)).toBe(false);
  });
});

describe('openSd', () => {
  it('returns the plain disk adapter for an unencrypted SD, even with no secret', async () => {
    const disk = new MemoryFs();
    const opened = await openSd(disk, SD, null);
    expect(opened.encrypted).toBe(false);
    expect(opened.fs).toBe(disk);
  });

  it('throws when the SD is encrypted and no secret was supplied', async () => {
    const disk = new MemoryFs();
    await createEncryptedFixture(disk, 'correct horse battery staple');
    await expect(openSd(disk, SD, null)).rejects.toBeInstanceOf(SdUnlockError);
  });

  it('unlocks with the right passphrase and returns a working decrypting adapter', async () => {
    const disk = new MemoryFs();
    await createEncryptedFixture(disk, 'correct horse battery staple');

    const opened = await openSd(disk, SD, { passphrase: 'correct horse battery staple' });
    expect(opened.encrypted).toBe(true);
    expect(opened.fs).toBeInstanceOf(EncryptingFileSystemAdapter);

    await opened.fs.writeFile(`${SD}/notes/n1/info.bin`, new TextEncoder().encode('top secret'));
    const roundtrip = await opened.fs.readFile(`${SD}/notes/n1/info.bin`);
    expect(new TextDecoder().decode(roundtrip)).toBe('top secret');

    // The physical bytes on disk are never the plaintext.
    const physical = disk.files.get(`${SD}/notes/n1/info.bin`) ?? new Uint8Array();
    expect(Buffer.from(physical).includes(Buffer.from('top secret'))).toBe(false);
  });

  it('unlocks with the right recovery key', async () => {
    const disk = new MemoryFs();
    const { recoveryKey } = await createEncryptedFixture(disk, 'correct horse battery staple');

    const opened = await openSd(disk, SD, { recoveryKey });
    expect(opened.encrypted).toBe(true);
    await opened.fs.writeFile(`${SD}/a`, new TextEncoder().encode('x'));
    expect(new TextDecoder().decode(await opened.fs.readFile(`${SD}/a`))).toBe('x');
  });

  it('throws SdUnlockError with a clear message for a wrong passphrase', async () => {
    const disk = new MemoryFs();
    await createEncryptedFixture(disk, 'correct horse battery staple');

    await expect(openSd(disk, SD, { passphrase: 'wrong passphrase' })).rejects.toThrow(
      /wrong passphrase/i
    );
  });

  it('throws SdUnlockError with a clear message for a wrong recovery key', async () => {
    const disk = new MemoryFs();
    await createEncryptedFixture(disk, 'correct horse battery staple');

    await expect(
      openSd(disk, SD, { recoveryKey: Array(13).fill('aaaa').join('-') })
    ).rejects.toThrow(/wrong recovery key/i);
  });

  it('reports not-synced when KEYINFO exists but no slot files have arrived yet', async () => {
    const disk = new MemoryFs();
    await createEncryptedFixture(disk, 'correct horse battery staple');
    for (const name of await disk.listFiles(disk.joinPath(SD, 'keys'))) {
      if (name.endsWith('.slot')) disk.files.delete(disk.joinPath(SD, 'keys', name));
    }

    await expect(openSd(disk, SD, { passphrase: 'correct horse battery staple' })).rejects.toThrow(
      /not synced|sync has finished/i
    );
  });
});
