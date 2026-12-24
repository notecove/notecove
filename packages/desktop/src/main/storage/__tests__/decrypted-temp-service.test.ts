/**
 * @jest-environment node
 */
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'fs/promises';
import { existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { DecryptedTempService } from '../decrypted-temp-service';
import { getSdFileSystem, getSdKeyRegistry } from '../sd-file-system';
import { createEncryptedSd, type EncryptedSdFixture } from '../../__tests__/helpers/encrypted-sd';

// POSIX permission bits don't exist on Windows (stat reports 0o666/0o777 regardless of mode), so skip there
const itPosix = process.platform === 'win32' ? it.skip : it;

describe('DecryptedTempService', () => {
  let sd: EncryptedSdFixture;
  let base: string;
  let svc: DecryptedTempService;

  beforeEach(async () => {
    sd = await createEncryptedSd();
    base = await mkdtemp(join(tmpdir(), 'nc-dectmp-'));
    svc = new DecryptedTempService(
      join(base, 'decrypted-tmp'),
      getSdFileSystem(),
      getSdKeyRegistry()
    );
  });
  afterEach(async () => {
    svc.dispose();
    await sd.cleanup();
    await rm(base, { recursive: true, force: true });
  });

  it('returns the original path for files outside any encrypted SD', async () => {
    const plain = join(base, 'plain.pdf');
    await writeFile(plain, 'hello');
    expect(await svc.materialize(plain)).toBe(plain);
    expect(existsSync(join(base, 'decrypted-tmp'))).toBe(false);
  });

  it('decrypts an encrypted file to a temp path that keeps the extension', async () => {
    await sd.write('media/a.pdf', 'plaintext pdf bytes');
    const src = join(sd.root, 'media/a.pdf');

    const tmp = await svc.materialize(src);

    expect(tmp.startsWith(join(base, 'decrypted-tmp'))).toBe(true);
    expect(tmp.endsWith('.pdf')).toBe(true);
    expect((await readFile(tmp)).toString()).toBe('plaintext pdf bytes');
    // the SD copy on disk is still ciphertext
    expect(Buffer.from(await sd.readRaw('media/a.pdf')).toString()).not.toContain('plaintext');
  });

  itPosix('creates directories 0700 and files 0600', async () => {
    await sd.write('media/a.pdf', 'x');
    const tmp = await svc.materialize(join(sd.root, 'media/a.pdf'));

    expect((await stat(join(base, 'decrypted-tmp'))).mode & 0o777).toBe(0o700);
    expect((await stat(join(tmp, '..'))).mode & 0o777).toBe(0o700);
    expect((await stat(tmp)).mode & 0o777).toBe(0o600);
  });

  it('reuses the temp copy while unchanged and refreshes it when the source changes', async () => {
    await sd.write('media/a.pdf', 'v1');
    const src = join(sd.root, 'media/a.pdf');
    const first = await svc.materialize(src);
    expect(await svc.materialize(src)).toBe(first);

    await sd.write('media/a.pdf', 'version two');
    const second = await svc.materialize(src);
    expect((await readFile(second)).toString()).toBe('version two');
  });

  it('wipes that SD’s temp files when it is locked, leaving others', async () => {
    const other = await createSecondSd();
    try {
      await sd.write('media/a.pdf', 'a');
      const tmpA = await svc.materialize(join(sd.root, 'media/a.pdf'));
      const tmpB = await svc.materialize(join(other.root, 'b.pdf'));

      getSdKeyRegistry().lock(sd.root);

      expect(existsSync(tmpA)).toBe(false);
      expect(existsSync(tmpB)).toBe(true);
    } finally {
      await rm(other.root, { recursive: true, force: true });
    }
  });

  it('wipeAll removes everything, and wipeAllSync does so synchronously for quit', async () => {
    await sd.write('media/a.pdf', 'a');
    const tmp = await svc.materialize(join(sd.root, 'media/a.pdf'));

    svc.wipeAllSync();

    expect(existsSync(tmp)).toBe(false);
    expect(await readdir(join(base, 'decrypted-tmp'))).toEqual([]);
  });

  it('wipeAll at startup clears leftovers from a previous run', async () => {
    const leftover = join(base, 'decrypted-tmp', 'deadbeef');
    await import('fs/promises').then((f) => f.mkdir(leftover, { recursive: true }));
    await writeFile(join(leftover, 'old.pdf'), 'stale');

    await svc.wipeAll();

    expect(await readdir(join(base, 'decrypted-tmp'))).toEqual([]);
  });

  it('refuses to materialize when the SD is locked', async () => {
    await sd.write('media/a.pdf', 'a');
    getSdKeyRegistry().lock(sd.root);
    await expect(svc.materialize(join(sd.root, 'media/a.pdf'))).rejects.toThrow();
  });

  async function createSecondSd(): Promise<{ root: string }> {
    const { NodeCryptoProvider } = await import('@shared/crypto/node-crypto-provider');
    const c = new NodeCryptoProvider();
    const root = await mkdtemp(join(tmpdir(), 'nc-enc-sd2-'));
    getSdKeyRegistry().registerUnlocked(root, c.randomBytes(16), c.randomBytes(32));
    await getSdFileSystem().writeFile(join(root, 'b.pdf'), new TextEncoder().encode('b'));
    return { root };
  }
});

describe('materializeForExternal', () => {
  it('returns plain paths untouched without constructing the service', async () => {
    const { materializeForExternal } = await import('../decrypted-temp-service');
    expect(await materializeForExternal('/not/in/any/sd/file.pdf')).toBe('/not/in/any/sd/file.pdf');
  });
});
