/**
 * Tests for the startup check of storage directories (GH #42): a path that is gone or that was
 * migrated to an encrypted copy must be detected without touching it.
 */

import { mkdtemp, mkdir, writeFile, rm, readdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { NodeFileSystemAdapter } from '../storage/node-fs-adapter';
import { checkSdPath, findEncryptedSibling } from '../sd-startup-check';

const fs = new NodeFileSystemAdapter();

async function makeSd(dir: string, id: string, version: number): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'SD_ID'), id);
  await writeFile(join(dir, 'SD_VERSION'), String(version));
}

describe('sd-startup-check', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'nc-sd-check-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  describe('checkSdPath', () => {
    it('is ok for an ordinary SD', async () => {
      const sd = join(root, 'Notes');
      await makeSd(sd, 'a', 1);
      expect(await checkSdPath(fs, sd)).toBe('ok');
    });

    it('is missing when the path does not exist, and does not create it', async () => {
      const sd = join(root, 'Gone');
      expect(await checkSdPath(fs, sd)).toBe('missing');
      expect(await readdir(root)).toEqual([]);
    });

    it('is frozen when MIGRATED_TO is present', async () => {
      const sd = join(root, 'Notes');
      await makeSd(sd, 'a', 1);
      await writeFile(
        join(sd, 'MIGRATED_TO'),
        JSON.stringify({ version: 1, targetSdId: 'b', direction: 'encrypt', at: 1 })
      );
      expect(await checkSdPath(fs, sd)).toBe('frozen');
    });
  });

  describe('findEncryptedSibling', () => {
    it('finds "<name> (encrypted)" next to the SD when it is an encrypted SD', async () => {
      const sd = join(root, 'Notes');
      await makeSd(sd, 'a', 1);
      await makeSd(join(root, 'Notes (encrypted)'), 'b', 2);
      expect(await findEncryptedSibling(fs, sd)).toBe(join(root, 'Notes (encrypted)'));
    });

    it('works when the old SD no longer exists', async () => {
      await makeSd(join(root, 'Notes (encrypted)'), 'b', 2);
      expect(await findEncryptedSibling(fs, join(root, 'Notes'))).toBe(
        join(root, 'Notes (encrypted)')
      );
    });

    it('is null when there is no such folder', async () => {
      expect(await findEncryptedSibling(fs, join(root, 'Notes'))).toBeNull();
    });

    it('is null when the sibling is not an SD', async () => {
      await mkdir(join(root, 'Notes (encrypted)'));
      expect(await findEncryptedSibling(fs, join(root, 'Notes'))).toBeNull();
    });

    it('is null when the sibling is an unencrypted SD', async () => {
      await makeSd(join(root, 'Notes (encrypted)'), 'b', 1);
      expect(await findEncryptedSibling(fs, join(root, 'Notes'))).toBeNull();
    });
  });
});
