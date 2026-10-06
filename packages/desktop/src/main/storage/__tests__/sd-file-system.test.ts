/**
 * getSdFileSystem(): the single filesystem adapter desktop code uses for SD I/O.
 * Under a registered encrypted SD it must write NCE1 ciphertext to disk and give
 * plaintext back; elsewhere it behaves like the plain Node adapter.
 */

import * as os from 'os';
import * as path from 'path';
import { promises as nodeFs } from 'fs';
import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { SdLockedError } from '@shared/crypto/sd-key-registry';
import { getSdFileSystem, getSdKeyRegistry, resetSdFileSystemForTests } from '../sd-file-system';

const crypto = new NodeCryptoProvider();
const text = (b: Uint8Array): string => new TextDecoder().decode(b);
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);

describe('getSdFileSystem', () => {
  let dir: string;

  beforeEach(async () => {
    resetSdFileSystemForTests();
    dir = await nodeFs.mkdtemp(path.join(os.tmpdir(), 'nc-sdfs-'));
  });

  afterEach(async () => {
    resetSdFileSystemForTests();
    await nodeFs.rm(dir, { recursive: true, force: true });
  });

  it('returns the same adapter on every call', () => {
    expect(getSdFileSystem()).toBe(getSdFileSystem());
  });

  it('passes plain SDs straight through to disk', async () => {
    const fs = getSdFileSystem();
    const file = path.join(dir, 'a.txt');
    await fs.writeFile(file, bytes('hello'));
    expect(text(await nodeFs.readFile(file))).toBe('hello');
    expect(text(await fs.readFile(file))).toBe('hello');
  });

  it('encrypts files under a registered encrypted SD', async () => {
    getSdKeyRegistry().registerUnlocked(dir, crypto.randomBytes(16), crypto.randomBytes(32));
    const fs = getSdFileSystem();
    const file = path.join(dir, 'notes', 'n1', 'secret.txt');
    await fs.mkdir(path.dirname(file));
    await fs.writeFile(file, bytes('top secret'));

    const onDisk = Buffer.from(await nodeFs.readFile(file));
    expect(onDisk.subarray(0, 4).toString('latin1')).toBe('NCE1');
    expect(onDisk.includes(Buffer.from('top secret'))).toBe(false);
    expect(text(await fs.readFile(file))).toBe('top secret');
  });

  it('keeps plaintext SDs outside the encrypted root untouched', async () => {
    const encrypted = path.join(dir, 'enc');
    const plain = path.join(dir, 'plain');
    await nodeFs.mkdir(encrypted);
    await nodeFs.mkdir(plain);
    getSdKeyRegistry().registerUnlocked(encrypted, crypto.randomBytes(16), crypto.randomBytes(32));
    const fs = getSdFileSystem();

    await fs.writeFile(path.join(plain, 'p.txt'), bytes('visible'));
    expect(text(await nodeFs.readFile(path.join(plain, 'p.txt')))).toBe('visible');
  });

  it('refuses content access once the SD is locked', async () => {
    const registry = getSdKeyRegistry();
    registry.registerUnlocked(dir, crypto.randomBytes(16), crypto.randomBytes(32));
    const fs = getSdFileSystem();
    const file = path.join(dir, 'x.bin');
    await fs.writeFile(file, bytes('data'));

    registry.lock(dir);
    await expect(fs.readFile(file)).rejects.toBeInstanceOf(SdLockedError);
  });
});
