import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { NodeFileSystemAdapter } from '../node-fs-adapter';
import { verifyOrphanSd, OrphanSdVerificationError } from '../sd-orphan-verify';

describe('verifyOrphanSd', () => {
  const roots: string[] = [];
  const fs = new NodeFileSystemAdapter();

  const makeDir = async (): Promise<string> => {
    const dir = await mkdtemp(join(tmpdir(), 'nc-orphan-verify-'));
    roots.push(dir);
    return dir;
  };

  const notRegistered = async (): Promise<boolean> => false;

  afterEach(async () => {
    for (const r of roots.splice(0)) {
      await rm(r, { recursive: true, force: true });
    }
  });

  it('accepts a path with SD_ID and MIGRATED_TO whose id is not registered', async () => {
    const sdPath = await makeDir();
    await writeFile(join(sdPath, 'SD_ID'), 'old-sd-123');
    await writeFile(
      join(sdPath, 'MIGRATED_TO'),
      JSON.stringify({ version: 1, targetSdId: 'new-sd-456', direction: 'encrypt', at: 123 })
    );

    const info = await verifyOrphanSd(fs, notRegistered, sdPath);

    expect(info).toEqual({ sdId: 'old-sd-123', targetSdId: 'new-sd-456', direction: 'encrypt' });
  });

  it('defaults direction to decrypt only when explicitly recorded', async () => {
    const sdPath = await makeDir();
    await writeFile(join(sdPath, 'SD_ID'), 'old-sd-789');
    await writeFile(
      join(sdPath, 'MIGRATED_TO'),
      JSON.stringify({ version: 1, targetSdId: 'new-sd-999', direction: 'decrypt', at: 1 })
    );

    const info = await verifyOrphanSd(fs, notRegistered, sdPath);

    expect(info.direction).toBe('decrypt');
  });

  it('rejects a path with no SD_ID file', async () => {
    const sdPath = await makeDir();
    await mkdir(sdPath, { recursive: true });

    await expect(verifyOrphanSd(fs, notRegistered, sdPath)).rejects.toMatchObject({
      reason: 'not-a-storage-directory',
    });
  });

  it('rejects a path with SD_ID but no MIGRATED_TO marker', async () => {
    const sdPath = await makeDir();
    await writeFile(join(sdPath, 'SD_ID'), 'some-sd-id');

    await expect(verifyOrphanSd(fs, notRegistered, sdPath)).rejects.toMatchObject({
      reason: 'not-migrated',
    });
  });

  it('rejects when the SD_ID is currently registered as an active SD', async () => {
    const sdPath = await makeDir();
    await writeFile(join(sdPath, 'SD_ID'), 'still-active-id');
    await writeFile(
      join(sdPath, 'MIGRATED_TO'),
      JSON.stringify({ version: 1, targetSdId: 'new-sd-456', direction: 'encrypt', at: 1 })
    );
    const isRegistered = jest.fn(async (sdId: string) => sdId === 'still-active-id');

    await expect(verifyOrphanSd(fs, isRegistered, sdPath)).rejects.toMatchObject({
      reason: 'still-registered',
    });
    expect(isRegistered).toHaveBeenCalledWith('still-active-id');
  });

  it('throws OrphanSdVerificationError instances with a human-readable message', async () => {
    const sdPath = await makeDir();

    try {
      await verifyOrphanSd(fs, notRegistered, sdPath);
      throw new Error('expected verifyOrphanSd to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(OrphanSdVerificationError);
      expect((err as Error).message.length).toBeGreaterThan(0);
    }
  });
});
