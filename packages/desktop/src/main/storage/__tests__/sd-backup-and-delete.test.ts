jest.mock('fs/promises', () => ({
  ...jest.requireActual('fs/promises'),
  cp: jest.fn(jest.requireActual('fs/promises').cp),
}));

import { mkdtemp, rm, mkdir, writeFile, readFile, readlink, symlink, cp } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { backupAndDeleteSd, SdBackupDeleteError } from '../sd-backup-and-delete';

const cpMock = cp as jest.Mock;

describe('backupAndDeleteSd', () => {
  const roots: string[] = [];

  const makeDir = async (): Promise<string> => {
    const dir = await mkdtemp(join(tmpdir(), 'nc-sdbackup-'));
    roots.push(dir);
    return dir;
  };

  const pathExists = async (path: string): Promise<boolean> => {
    try {
      await readFile(path);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EISDIR') return true;
      return false;
    }
  };

  beforeEach(() => {
    cpMock.mockImplementation(jest.requireActual('fs/promises').cp);
  });

  afterEach(async () => {
    for (const r of roots.splice(0)) {
      await rm(r, { recursive: true, force: true });
    }
  });

  it('copies the full directory tree to the destination, then deletes the source', async () => {
    const parent = await makeDir();
    const src = join(parent, 'old-sd');
    const dest = join(parent, 'backup-dest');
    await mkdir(join(src, 'notes/ab/cd'), { recursive: true });
    await writeFile(join(src, 'SD_ID'), 'sd-old-123');
    await writeFile(join(src, 'notes/ab/cd/n1.crdtlog'), 'note-content');

    await backupAndDeleteSd(src, dest);

    expect(await pathExists(src)).toBe(false);
    expect((await readFile(join(dest, 'SD_ID'))).toString()).toBe('sd-old-123');
    expect((await readFile(join(dest, 'notes/ab/cd/n1.crdtlog'))).toString()).toBe('note-content');
  });

  it('copies bytes as-is, without decrypting or re-encrypting', async () => {
    const parent = await makeDir();
    const src = join(parent, 'old-sd');
    const dest = join(parent, 'backup-dest');
    await mkdir(join(src, 'keys'), { recursive: true });
    const ciphertext = Buffer.from([0x01, 0x02, 0xff, 0xde, 0xad, 0xbe, 0xef]);
    await writeFile(join(src, 'keys/k1.enc'), ciphertext);

    await backupAndDeleteSd(src, dest);

    const copied = await readFile(join(dest, 'keys/k1.enc'));
    expect(Buffer.compare(copied, ciphertext)).toBe(0);
  });

  it('throws source-missing and does nothing when the source directory does not exist', async () => {
    const parent = await makeDir();
    const src = join(parent, 'does-not-exist');
    const dest = join(parent, 'backup-dest');

    await expect(backupAndDeleteSd(src, dest)).rejects.toMatchObject({
      kind: 'source-missing',
    });
    expect(await pathExists(dest)).toBe(false);
  });

  it('throws destination-exists and does not merge/overwrite when the destination already exists', async () => {
    const parent = await makeDir();
    const src = join(parent, 'old-sd');
    const dest = join(parent, 'backup-dest');
    await mkdir(src, { recursive: true });
    await writeFile(join(src, 'SD_ID'), 'sd-old-123');
    await mkdir(dest, { recursive: true });
    await writeFile(join(dest, 'existing-file.txt'), 'pre-existing');

    await expect(backupAndDeleteSd(src, dest)).rejects.toMatchObject({
      kind: 'destination-exists',
    });

    // Source untouched
    expect((await readFile(join(src, 'SD_ID'))).toString()).toBe('sd-old-123');
    // Destination not merged/overwritten
    expect((await readFile(join(dest, 'existing-file.txt'))).toString()).toBe('pre-existing');
    expect(await pathExists(join(dest, 'SD_ID'))).toBe(false);
  });

  it('on a mid-copy failure, leaves no partial backup directory and leaves the source untouched', async () => {
    const parent = await makeDir();
    const src = join(parent, 'old-sd');
    const dest = join(parent, 'backup-dest');
    await mkdir(src, { recursive: true });
    await writeFile(join(src, 'SD_ID'), 'sd-old-123');

    cpMock.mockImplementation(async (_src: string, destArg: string) => {
      // Simulate a partial copy having landed before the disk-full/permission error hit.
      await mkdir(destArg, { recursive: true });
      await writeFile(join(destArg, 'partial.txt'), 'partial-data');
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    });

    await expect(backupAndDeleteSd(src, dest)).rejects.toMatchObject({
      kind: 'copy-failed',
    });

    expect(await pathExists(dest)).toBe(false);
    expect((await readFile(join(src, 'SD_ID'))).toString()).toBe('sd-old-123');
  });

  it('on a verification failure (size mismatch), deletes the partial backup and leaves the source untouched', async () => {
    const parent = await makeDir();
    const src = join(parent, 'old-sd');
    const dest = join(parent, 'backup-dest');
    await mkdir(src, { recursive: true });
    await writeFile(join(src, 'note.crdtlog'), 'full-content-here');

    cpMock.mockImplementation(async (_src: string, destArg: string) => {
      // Simulate a copy that "succeeds" but truncates a file (byte-size mismatch).
      await mkdir(destArg, { recursive: true });
      await writeFile(join(destArg, 'note.crdtlog'), 'trunc');
    });

    await expect(backupAndDeleteSd(src, dest)).rejects.toMatchObject({
      kind: 'verification-failed',
    });

    expect(await pathExists(dest)).toBe(false);
    expect((await readFile(join(src, 'note.crdtlog'))).toString()).toBe('full-content-here');
  });

  it('copies a symlink as a symlink with a matching target, and verification passes', async () => {
    const parent = await makeDir();
    const src = join(parent, 'old-sd');
    const dest = join(parent, 'backup-dest');
    await mkdir(src, { recursive: true });
    await writeFile(join(src, 'real-file.txt'), 'target-content');
    await symlink('real-file.txt', join(src, 'link-to-file'));

    await backupAndDeleteSd(src, dest);

    expect(await readlink(join(dest, 'link-to-file'))).toBe('real-file.txt');
  });

  it('on a symlink target mismatch between source and backup, fails verification and leaves the source untouched', async () => {
    const parent = await makeDir();
    const src = join(parent, 'old-sd');
    const dest = join(parent, 'backup-dest');
    await mkdir(src, { recursive: true });
    await symlink('real-target', join(src, 'link-to-file'));

    cpMock.mockImplementation(async (_src: string, destArg: string) => {
      // Simulate a copy that recreates the symlink pointing at the wrong target.
      await mkdir(destArg, { recursive: true });
      await symlink('wrong-target', join(destArg, 'link-to-file'));
    });

    await expect(backupAndDeleteSd(src, dest)).rejects.toMatchObject({
      kind: 'verification-failed',
    });

    expect(await pathExists(dest)).toBe(false);
    expect(await readlink(join(src, 'link-to-file'))).toBe('real-target');
  });

  it('SdBackupDeleteError instances carry their kind and a message', async () => {
    const parent = await makeDir();
    const src = join(parent, 'nope');
    const dest = join(parent, 'backup-dest');

    try {
      await backupAndDeleteSd(src, dest);
      throw new Error('expected backupAndDeleteSd to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(SdBackupDeleteError);
      expect((err as SdBackupDeleteError).kind).toBe('source-missing');
      expect((err as Error).message).toContain(src);
    }
  });
});
