/**
 * Tests for CloudSyncDetector
 *
 * Tests path-based detection of iCloud, Google Drive, Dropbox, and OneDrive.
 * Also tests iCloud Desktop/Documents detection and eviction risk check.
 * All system calls are injected via deps for testability.
 */

import { join } from 'path';
import { detectCloudSync } from '../cloud-sync-detector';
import type { CloudSyncDetectorDeps } from '../cloud-sync-detector';

const HOME = '/Users/testuser';

function makeDeps(overrides?: Partial<CloudSyncDetectorDeps>): CloudSyncDetectorDeps {
  return {
    homedir: () => HOME,
    runDefaults: jest.fn().mockResolvedValue(null),
    pathExists: jest.fn().mockResolvedValue(false),
    ...overrides,
  };
}

describe('detectCloudSync', () => {
  describe('iCloud Drive', () => {
    it('detects SD under ~/Library/Mobile Documents/com~apple~CloudDocs/', async () => {
      const sdPath = `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/NoteCove`;
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result).not.toBeNull();
      expect(result!.provider).toBe('icloud');
      expect(result!.providerName).toBe('iCloud Drive');
      expect(result!.canAutoPin).toBe(true);
    });

    it('detects SD in nested subdirectory of iCloud', async () => {
      const sdPath = `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/Documents/Work/Notes`;
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result).not.toBeNull();
      expect(result!.provider).toBe('icloud');
    });

    it('marks eviction risk when optimize-storage is enabled', async () => {
      const sdPath = `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/NoteCove`;
      const deps = makeDeps({
        runDefaults: jest.fn().mockImplementation((_domain, key) => {
          if (key === 'optimize-storage') return Promise.resolve('1');
          return Promise.resolve(null);
        }),
      });
      const result = await detectCloudSync(sdPath, deps);
      expect(result!.isEvictionRisk).toBe(true);
    });

    it('does not mark eviction risk when optimize-storage is disabled', async () => {
      const sdPath = `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/NoteCove`;
      const deps = makeDeps({
        runDefaults: jest.fn().mockImplementation((_domain, key) => {
          if (key === 'optimize-storage') return Promise.resolve('0');
          return Promise.resolve(null);
        }),
      });
      const result = await detectCloudSync(sdPath, deps);
      expect(result!.isEvictionRisk).toBe(false);
    });

    it('does not mark eviction risk when optimize-storage key is absent', async () => {
      const sdPath = `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/NoteCove`;
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result!.isEvictionRisk).toBe(false);
    });
  });

  describe('iCloud Desktop & Documents Folders', () => {
    it('detects SD under ~/Desktop when iCloud Desktop sync is active', async () => {
      const sdPath = `${HOME}/Desktop/NoteCove`;
      const deps = makeDeps({
        pathExists: jest.fn().mockImplementation((p) => {
          // iCloud Desktop folder exists — sync is on
          return Promise.resolve(
            p === `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/Desktop`
          );
        }),
      });
      const result = await detectCloudSync(sdPath, deps);
      expect(result).not.toBeNull();
      expect(result!.provider).toBe('icloud');
    });

    it('does NOT detect iCloud for SD under ~/Desktop when Desktop sync is off', async () => {
      const sdPath = `${HOME}/Desktop/NoteCove`;
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result).toBeNull();
    });

    it('detects SD under ~/Documents when iCloud Documents sync is active', async () => {
      const sdPath = `${HOME}/Documents/NoteCove`;
      const deps = makeDeps({
        pathExists: jest.fn().mockImplementation((p) => {
          return Promise.resolve(
            p === `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/Documents`
          );
        }),
      });
      const result = await detectCloudSync(sdPath, deps);
      expect(result).not.toBeNull();
      expect(result!.provider).toBe('icloud');
    });

    it('marks eviction risk for iCloud Desktop SD when optimize-storage is on', async () => {
      const sdPath = `${HOME}/Desktop/NoteCove`;
      const deps = makeDeps({
        pathExists: jest.fn().mockImplementation((p) => {
          return Promise.resolve(
            p === `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/Desktop`
          );
        }),
        runDefaults: jest.fn().mockImplementation((_domain, key) => {
          if (key === 'optimize-storage') return Promise.resolve('1');
          return Promise.resolve(null);
        }),
      });
      const result = await detectCloudSync(sdPath, deps);
      expect(result!.isEvictionRisk).toBe(true);
    });
  });

  describe('Google Drive', () => {
    it('detects SD under ~/Library/CloudStorage/GoogleDrive-*/', async () => {
      const sdPath = `${HOME}/Library/CloudStorage/GoogleDrive-user@gmail.com/My Drive/NoteCove`;
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result).not.toBeNull();
      expect(result!.provider).toBe('gdrive');
      expect(result!.providerName).toBe('Google Drive');
      expect(result!.canAutoPin).toBe(true);
      expect(result!.isEvictionRisk).toBe(false);
    });
  });

  describe('Dropbox', () => {
    it('detects SD under ~/Dropbox/', async () => {
      const sdPath = `${HOME}/Dropbox/NoteCove`;
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result).not.toBeNull();
      expect(result!.provider).toBe('dropbox');
      expect(result!.providerName).toBe('Dropbox');
      expect(result!.canAutoPin).toBe(false);
      expect(result!.isEvictionRisk).toBe(false);
    });

    it('detects SD under ~/Library/CloudStorage/Dropbox-*/', async () => {
      const sdPath = `${HOME}/Library/CloudStorage/Dropbox-Personal/NoteCove`;
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result).not.toBeNull();
      expect(result!.provider).toBe('dropbox');
    });
  });

  describe('OneDrive', () => {
    it('detects SD under ~/OneDrive*/', async () => {
      const sdPath = `${HOME}/OneDrive - Contoso/NoteCove`;
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result).not.toBeNull();
      expect(result!.provider).toBe('onedrive');
      expect(result!.providerName).toBe('OneDrive');
      expect(result!.canAutoPin).toBe(false);
      expect(result!.isEvictionRisk).toBe(false);
    });

    it('detects SD under ~/Library/CloudStorage/OneDrive-*/', async () => {
      const sdPath = `${HOME}/Library/CloudStorage/OneDrive-Personal/NoteCove`;
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result).not.toBeNull();
      expect(result!.provider).toBe('onedrive');
    });
  });

  describe('host-native path separators', () => {
    // On Windows, SD paths arrive as C:\Users\...\OneDrive\... — build them the way the OS does.
    it('detects OneDrive when the SD path uses the host separator', async () => {
      const result = await detectCloudSync(
        join(HOME, 'OneDrive - Contoso', 'NoteCove'),
        makeDeps()
      );
      expect(result?.provider).toBe('onedrive');
    });

    it('detects Dropbox when the SD path uses the host separator', async () => {
      const result = await detectCloudSync(join(HOME, 'Dropbox', 'NoteCove'), makeDeps());
      expect(result?.provider).toBe('dropbox');
    });

    it('does not match a sibling folder that merely shares a prefix', async () => {
      const result = await detectCloudSync(join(HOME, 'Dropbox-old', 'NoteCove'), makeDeps());
      expect(result).toBeNull();
    });
  });

  describe('non-cloud paths', () => {
    it('returns null for SD in ~/Documents (no iCloud Desktop sync)', async () => {
      const sdPath = `${HOME}/Documents/NoteCove`;
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result).toBeNull();
    });

    it('returns null for SD in ~/NoteCove', async () => {
      const sdPath = `${HOME}/NoteCove`;
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result).toBeNull();
    });

    it('returns null for SD in /Volumes/ExternalDrive/NoteCove', async () => {
      const sdPath = '/Volumes/ExternalDrive/NoteCove';
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result).toBeNull();
    });

    it('returns null for SD under a path that merely contains CloudStorage in an unrelated segment', async () => {
      const sdPath = `${HOME}/Projects/CloudStorage/NoteCove`;
      const result = await detectCloudSync(sdPath, makeDeps());
      expect(result).toBeNull();
    });
  });

  describe('error handling', () => {
    it('returns detection result even if runDefaults throws', async () => {
      const sdPath = `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/NoteCove`;
      const deps = makeDeps({
        runDefaults: jest.fn().mockRejectedValue(new Error('defaults command failed')),
      });
      const result = await detectCloudSync(sdPath, deps);
      expect(result).not.toBeNull();
      expect(result!.provider).toBe('icloud');
      expect(result!.isEvictionRisk).toBe(false);
    });

    it('returns detection result even if pathExists throws', async () => {
      const sdPath = `${HOME}/Desktop/NoteCove`;
      const deps = makeDeps({
        pathExists: jest.fn().mockRejectedValue(new Error('fs error')),
      });
      // Should not throw; result should be null since we can't confirm Desktop sync
      const result = await detectCloudSync(sdPath, deps);
      expect(result).toBeNull();
    });
  });
});
