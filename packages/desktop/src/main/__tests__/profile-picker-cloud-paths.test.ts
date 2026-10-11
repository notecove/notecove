/**
 * Tests for cloud storage path detection
 *
 * Verifies that getCloudStoragePaths correctly detects Google Drive paths
 * including the My Drive subdirectory for both old and modern GDrive clients.
 */

import { getCloudStoragePaths as getNativeCloudStoragePaths } from '../profile-picker/cloud-storage-paths';
import type { CloudStoragePathsDeps } from '../profile-picker/cloud-storage-paths';

const HOME = '/Users/testuser';

// The module joins paths with the host's separator while these tests simulate macOS with POSIX
// fixtures, so compare everything as forward-slash paths.
const posix = (p: string): string => p.replace(/\\/g, '/');

async function getCloudStoragePaths(deps: CloudStoragePathsDeps): Promise<Record<string, string>> {
  const paths = await getNativeCloudStoragePaths(deps);
  return Object.fromEntries(Object.entries(paths).map(([k, v]) => [k, posix(v)]));
}

function makeStats(isDir: boolean) {
  return { isDirectory: () => isDir } as import('fs').Stats;
}

function makeDeps(
  existingDirs: string[],
  platform: string = 'darwin',
  cloudStorageDirEntries: string[] = []
): CloudStoragePathsDeps {
  const existingSet = new Set(existingDirs.map(posix));
  return {
    homedir: () => HOME,
    platform: () => platform,
    stat: jest.fn().mockImplementation((p: string) => {
      if (existingSet.has(posix(p))) return Promise.resolve(makeStats(true));
      return Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
    }),
    readdir: jest.fn().mockImplementation((p: string) => {
      if (posix(p) === `${HOME}/Library/CloudStorage`) {
        return Promise.resolve(cloudStorageDirEntries);
      }
      return Promise.resolve([]);
    }),
  };
}

describe('getCloudStoragePaths', () => {
  describe('Google Drive — legacy Backup and Sync client', () => {
    it('returns Google Drive root when My Drive subdir does not exist', async () => {
      const deps = makeDeps([`${HOME}/Google Drive`]);
      const paths = await getCloudStoragePaths(deps);
      expect(paths['Google Drive']).toBe(`${HOME}/Google Drive`);
      expect(paths['Google Drive (My Drive)']).toBeUndefined();
    });

    it('returns My Drive subdir when it exists, with "(My Drive)" in the name', async () => {
      const deps = makeDeps([`${HOME}/Google Drive`, `${HOME}/Google Drive/My Drive`]);
      const paths = await getCloudStoragePaths(deps);
      expect(paths['Google Drive (My Drive)']).toBe(`${HOME}/Google Drive/My Drive`);
      expect(paths['Google Drive']).toBeUndefined();
    });
  });

  describe('Google Drive — modern Drive for Desktop (macOS)', () => {
    it('detects single Drive for Desktop account', async () => {
      const deps = makeDeps(
        [`${HOME}/Library/CloudStorage/GoogleDrive-user@gmail.com/My Drive`],
        'darwin',
        ['GoogleDrive-user@gmail.com']
      );
      const paths = await getCloudStoragePaths(deps);
      expect(paths['Google Drive (My Drive)']).toBe(
        `${HOME}/Library/CloudStorage/GoogleDrive-user@gmail.com/My Drive`
      );
    });

    it('uses email in name when multiple Drive for Desktop accounts exist', async () => {
      const deps = makeDeps(
        [
          `${HOME}/Library/CloudStorage/GoogleDrive-alice@gmail.com/My Drive`,
          `${HOME}/Library/CloudStorage/GoogleDrive-bob@work.com/My Drive`,
        ],
        'darwin',
        ['GoogleDrive-alice@gmail.com', 'GoogleDrive-bob@work.com']
      );
      const paths = await getCloudStoragePaths(deps);
      expect(paths['Google Drive (alice@gmail.com)']).toBe(
        `${HOME}/Library/CloudStorage/GoogleDrive-alice@gmail.com/My Drive`
      );
      expect(paths['Google Drive (bob@work.com)']).toBe(
        `${HOME}/Library/CloudStorage/GoogleDrive-bob@work.com/My Drive`
      );
    });

    it('skips Drive for Desktop entries where My Drive subdir does not exist', async () => {
      // Entry exists in readdir but My Drive subdir is absent
      const deps = makeDeps(
        [], // no dirs exist
        'darwin',
        ['GoogleDrive-user@gmail.com']
      );
      const paths = await getCloudStoragePaths(deps);
      expect(Object.keys(paths).some((k) => k.includes('Google Drive'))).toBe(false);
    });

    it('handles missing ~/Library/CloudStorage gracefully', async () => {
      const deps = makeDeps([`${HOME}/Google Drive`], 'darwin', []);
      // Override readdir to throw (as if directory doesn't exist)
      deps.readdir = jest
        .fn()
        .mockRejectedValue(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
      const paths = await getCloudStoragePaths(deps);
      // Should still return the legacy path, not throw
      expect(paths['Google Drive']).toBe(`${HOME}/Google Drive`);
    });
  });

  describe('Google Drive — Windows', () => {
    // Note: path.join uses the host OS separator, so Windows-style tests use
    // Unix paths (since CI runs on macOS/Linux). The important invariant being
    // tested is the My Drive detection logic on win32 platform, not path format.
    it('returns My Drive subdir on Windows when it exists', async () => {
      const deps = makeDeps([`${HOME}/Google Drive`, `${HOME}/Google Drive/My Drive`], 'win32');
      const paths = await getCloudStoragePaths(deps);
      expect(paths['Google Drive (My Drive)']).toBe(`${HOME}/Google Drive/My Drive`);
      expect(paths['Google Drive']).toBeUndefined();
    });

    it('returns Google Drive root on Windows when My Drive does not exist', async () => {
      const deps = makeDeps([`${HOME}/Google Drive`], 'win32');
      const paths = await getCloudStoragePaths(deps);
      expect(paths['Google Drive']).toBe(`${HOME}/Google Drive`);
    });
  });

  describe('no Google Drive present', () => {
    it('returns empty object when no cloud storage paths exist', async () => {
      const deps = makeDeps([]);
      const paths = await getCloudStoragePaths(deps);
      expect(Object.keys(paths).some((k) => k.includes('Google Drive'))).toBe(false);
    });
  });

  describe('other providers', () => {
    it('includes iCloud Drive when present on macOS', async () => {
      const icloudPath = `${HOME}/Library/Mobile Documents/com~apple~CloudDocs`;
      const deps = makeDeps([icloudPath]);
      const paths = await getCloudStoragePaths(deps);
      expect(paths['iCloud Drive']).toBe(icloudPath);
    });

    it('includes Dropbox when present', async () => {
      const deps = makeDeps([`${HOME}/Dropbox`]);
      const paths = await getCloudStoragePaths(deps);
      expect(paths['Dropbox']).toBe(`${HOME}/Dropbox`);
    });

    it('includes OneDrive when present on macOS', async () => {
      const deps = makeDeps([`${HOME}/OneDrive`]);
      const paths = await getCloudStoragePaths(deps);
      expect(paths['OneDrive']).toBe(`${HOME}/OneDrive`);
    });
  });
});
