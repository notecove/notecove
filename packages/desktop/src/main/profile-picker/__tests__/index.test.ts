/**
 * @jest-environment node
 */
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { getProfileStorage } from '../index';

describe('getProfileStorage', () => {
  it('scopes storage per appDataDir, instead of a single shared instance', async () => {
    const dataDirA = await mkdtemp(join(tmpdir(), 'nc-profile-storage-a-'));
    const dataDirB = await mkdtemp(join(tmpdir(), 'nc-profile-storage-b-'));
    try {
      const storageA = getProfileStorage(dataDirA);
      await storageA.createProfile('Profile A', false);

      // A second, distinct appDataDir must get its own storage, not the first one's
      // cached instance (the bug: a module-level singleton ignored appDataDir after
      // its first call, so every later call returned the first call's instance).
      const storageB = getProfileStorage(dataDirB);
      const configB = await storageB.loadProfiles();
      expect(configB.profiles).toHaveLength(0);
    } finally {
      await rm(dataDirA, { recursive: true, force: true });
      await rm(dataDirB, { recursive: true, force: true });
    }
  });

  it('returns the same storage instance for repeated calls with the same appDataDir', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'nc-profile-storage-same-'));
    try {
      expect(getProfileStorage(dataDir)).toBe(getProfileStorage(dataDir));
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});
