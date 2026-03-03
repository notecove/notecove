/**
 * SnapshotReader Tests
 *
 * Tests for reading and listing snapshot files.
 */

import { SnapshotReader } from '../snapshot-reader.js';
import { createSnapshotFile } from '../binary-format.js';
import type { FileSystemAdapter, FileStats } from '../types.js';
import type { VectorClockEntry } from '../binary-format.js';

// Mock FileSystemAdapter for testing
function createMockFs(): FileSystemAdapter & {
  files: Map<string, Uint8Array>;
  directories: Set<string>;
} {
  const files = new Map<string, Uint8Array>();
  const directories = new Set<string>();

  return {
    files,
    directories,

    async exists(path: string): Promise<boolean> {
      return files.has(path) || directories.has(path);
    },

    async mkdir(path: string): Promise<void> {
      directories.add(path);
    },

    async readFile(path: string): Promise<Uint8Array> {
      const data = files.get(path);
      if (!data) throw new Error(`ENOENT: ${path}`);
      return data;
    },

    async writeFile(path: string, data: Uint8Array): Promise<void> {
      files.set(path, data);
    },

    async appendFile(path: string, data: Uint8Array): Promise<void> {
      const existing = files.get(path) || new Uint8Array(0);
      const newData = new Uint8Array(existing.length + data.length);
      newData.set(existing, 0);
      newData.set(data, existing.length);
      files.set(path, newData);
    },

    async deleteFile(path: string): Promise<void> {
      files.delete(path);
    },

    async listFiles(path: string): Promise<string[]> {
      const result: string[] = [];
      for (const filePath of files.keys()) {
        if (filePath.startsWith(path + '/')) {
          const filename = filePath.substring(path.length + 1);
          if (!filename.includes('/')) {
            result.push(filename);
          }
        }
      }
      return result;
    },

    joinPath(...segments: string[]): string {
      return segments.join('/');
    },

    basename(path: string): string {
      return path.split('/').pop() || '';
    },

    async stat(path: string): Promise<FileStats> {
      const data = files.get(path);
      if (!data) throw new Error(`ENOENT: ${path}`);
      return {
        size: data.length,
        mtimeMs: Date.now(),
        ctimeMs: Date.now(),
      };
    },
  };
}

describe('SnapshotReader', () => {
  describe('listSnapshotFiles', () => {
    it('should return empty array for empty directory', async () => {
      const fs = createMockFs();
      fs.directories.add('/snapshots');

      const files = await SnapshotReader.listSnapshotFiles('/snapshots', fs);

      expect(files).toEqual([]);
    });

    it('should list .snapshot files', async () => {
      const fs = createMockFs();
      const snapshotData = createSnapshotFile([], new Uint8Array([0x01]), true);

      fs.files.set('/snapshots/inst-abc_1699028345000.snapshot', snapshotData);
      fs.files.set('/snapshots/inst-xyz_1699028346000.snapshot', snapshotData);
      fs.files.set('/snapshots/other.txt', new Uint8Array([0x00]));

      const files = await SnapshotReader.listSnapshotFiles('/snapshots', fs);

      expect(files.length).toBe(2);
    });

    it('should extract instanceId and timestamp from filename', async () => {
      const fs = createMockFs();
      const snapshotData = createSnapshotFile([], new Uint8Array([0x01]), true);

      fs.files.set('/snapshots/inst-abc_1699028345000.snapshot', snapshotData);

      const files = await SnapshotReader.listSnapshotFiles('/snapshots', fs);

      expect(files[0].instanceId).toBe('inst-abc');
      expect(files[0].timestamp).toBe(1699028345000);
    });

    it('should sort by timestamp descending (newest first)', async () => {
      const fs = createMockFs();
      const snapshotData = createSnapshotFile([], new Uint8Array([0x01]), true);

      fs.files.set('/snapshots/inst-abc_1000.snapshot', snapshotData);
      fs.files.set('/snapshots/inst-abc_3000.snapshot', snapshotData);
      fs.files.set('/snapshots/inst-abc_2000.snapshot', snapshotData);

      const files = await SnapshotReader.listSnapshotFiles('/snapshots', fs);

      expect(files[0].timestamp).toBe(3000); // newest first
      expect(files[1].timestamp).toBe(2000);
      expect(files[2].timestamp).toBe(1000);
    });
  });

  describe('findBestSnapshot', () => {
    it('should return null for empty directory', async () => {
      const fs = createMockFs();
      fs.directories.add('/snapshots');

      const best = await SnapshotReader.findBestSnapshot('/snapshots', fs);

      expect(best).toBeNull();
    });

    it('should return most recent complete snapshot', async () => {
      const fs = createMockFs();
      const completeSnapshot = createSnapshotFile([], new Uint8Array([0x01]), true);

      fs.files.set('/snapshots/inst-abc_1000.snapshot', completeSnapshot);
      fs.files.set('/snapshots/inst-abc_2000.snapshot', completeSnapshot);
      fs.files.set('/snapshots/inst-abc_3000.snapshot', completeSnapshot);

      const best = await SnapshotReader.findBestSnapshot('/snapshots', fs);

      expect(best).not.toBeNull();
      expect(best!.timestamp).toBe(3000);
    });

    it('should skip incomplete snapshots', async () => {
      const fs = createMockFs();
      const completeSnapshot = createSnapshotFile([], new Uint8Array([0x01]), true);
      const incompleteSnapshot = createSnapshotFile([], new Uint8Array([0x01]), false);

      fs.files.set('/snapshots/inst-abc_1000.snapshot', completeSnapshot); // older but complete
      fs.files.set('/snapshots/inst-abc_2000.snapshot', incompleteSnapshot); // newer but incomplete

      const best = await SnapshotReader.findBestSnapshot('/snapshots', fs);

      expect(best).not.toBeNull();
      expect(best!.timestamp).toBe(1000); // Should pick older complete one
    });

    it('should return null if all snapshots are incomplete', async () => {
      const fs = createMockFs();
      const incompleteSnapshot = createSnapshotFile([], new Uint8Array([0x01]), false);

      fs.files.set('/snapshots/inst-abc_1000.snapshot', incompleteSnapshot);
      fs.files.set('/snapshots/inst-abc_2000.snapshot', incompleteSnapshot);

      const best = await SnapshotReader.findBestSnapshot('/snapshots', fs);

      expect(best).toBeNull();
    });
  });

  describe('readSnapshot', () => {
    it('should read complete snapshot', async () => {
      const fs = createMockFs();
      const vectorClock: VectorClockEntry[] = [
        {
          instanceId: 'inst-abc',
          sequence: 100,
          offset: 5000,
          filename: 'inst-abc_1699028345123.crdtlog',
        },
      ];
      const documentState = new Uint8Array([0x01, 0x02, 0x03]);
      const snapshotData = createSnapshotFile(vectorClock, documentState, true);

      fs.files.set('/snapshots/test.snapshot', snapshotData);

      const snapshot = await SnapshotReader.readSnapshot('/snapshots/test.snapshot', fs);

      expect(snapshot.complete).toBe(true);
      expect(snapshot.vectorClock.length).toBe(1);
      expect(snapshot.vectorClock[0].instanceId).toBe('inst-abc');
      expect(snapshot.documentState).toEqual(documentState);
    });

    it('should read incomplete snapshot', async () => {
      const fs = createMockFs();
      const snapshotData = createSnapshotFile([], new Uint8Array([0x01]), false);

      fs.files.set('/snapshots/test.snapshot', snapshotData);

      const snapshot = await SnapshotReader.readSnapshot('/snapshots/test.snapshot', fs);

      expect(snapshot.complete).toBe(false);
    });

    it('should throw for invalid snapshot', async () => {
      const fs = createMockFs();
      fs.files.set('/snapshots/bad.snapshot', new Uint8Array([0x00, 0x00, 0x00, 0x00, 0x01, 0x01]));

      await expect(SnapshotReader.readSnapshot('/snapshots/bad.snapshot', fs)).rejects.toThrow(
        /invalid/i
      );
    });
  });

  describe('isComplete', () => {
    it('should return true for complete snapshot', async () => {
      const fs = createMockFs();
      const snapshotData = createSnapshotFile([], new Uint8Array([0x01]), true);
      fs.files.set('/snapshots/test.snapshot', snapshotData);

      const isComplete = await SnapshotReader.isComplete('/snapshots/test.snapshot', fs);

      expect(isComplete).toBe(true);
    });

    it('should return false for incomplete snapshot', async () => {
      const fs = createMockFs();
      const snapshotData = createSnapshotFile([], new Uint8Array([0x01]), false);
      fs.files.set('/snapshots/test.snapshot', snapshotData);

      const isComplete = await SnapshotReader.isComplete('/snapshots/test.snapshot', fs);

      expect(isComplete).toBe(false);
    });
  });

  describe('compressed snapshot handling', () => {
    /** Prepend zstd magic bytes to simulate compression */
    function fakeCompress(data: Uint8Array): Uint8Array {
      const compressed = new Uint8Array(4 + data.length);
      compressed.set([0x28, 0xb5, 0x2f, 0xfd], 0);
      compressed.set(data, 4);
      return compressed;
    }

    /** Mock decompress: strips fake zstd header */
    const mockDecompress = async (data: Uint8Array): Promise<Uint8Array> => {
      if (
        data.length >= 4 &&
        data[0] === 0x28 &&
        data[1] === 0xb5 &&
        data[2] === 0x2f &&
        data[3] === 0xfd
      ) {
        return data.slice(4);
      }
      return data;
    };

    describe('isComplete with compressed snapshots', () => {
      it('should return false for compressed snapshot without decompress option', async () => {
        const fs = createMockFs();
        const snapshot = createSnapshotFile([], new Uint8Array([0x01]), true);
        fs.files.set('/snapshots/prof.inst.1000.snapshot.zst', fakeCompress(snapshot));

        const result = await SnapshotReader.isComplete(
          '/snapshots/prof.inst.1000.snapshot.zst',
          fs
        );
        expect(result).toBe(false);
      });

      it('should return true for compressed complete snapshot with decompress', async () => {
        const fs = createMockFs();
        const snapshot = createSnapshotFile([], new Uint8Array([0x01]), true);
        fs.files.set('/snapshots/prof.inst.1000.snapshot.zst', fakeCompress(snapshot));

        const result = await SnapshotReader.isComplete(
          '/snapshots/prof.inst.1000.snapshot.zst',
          fs,
          { decompress: mockDecompress }
        );
        expect(result).toBe(true);
      });

      it('should return false for compressed incomplete snapshot with decompress', async () => {
        const fs = createMockFs();
        const snapshot = createSnapshotFile([], new Uint8Array([0x01]), false);
        fs.files.set('/snapshots/prof.inst.1000.snapshot.zst', fakeCompress(snapshot));

        const result = await SnapshotReader.isComplete(
          '/snapshots/prof.inst.1000.snapshot.zst',
          fs,
          { decompress: mockDecompress }
        );
        expect(result).toBe(false);
      });
    });

    describe('findBestSnapshot with compressed snapshots', () => {
      it('should return null when only compressed snapshots and no decompress', async () => {
        const fs = createMockFs();
        const snapshot = createSnapshotFile([], new Uint8Array([0x01]), true);
        fs.files.set('/snapshots/prof.inst.1000.snapshot.zst', fakeCompress(snapshot));

        const result = await SnapshotReader.findBestSnapshot('/snapshots', fs);
        expect(result).toBeNull();
      });

      it('should find compressed snapshot when decompress provided', async () => {
        const fs = createMockFs();
        const snapshot = createSnapshotFile([], new Uint8Array([0x01]), true);
        fs.files.set('/snapshots/prof.inst.1000.snapshot.zst', fakeCompress(snapshot));

        const result = await SnapshotReader.findBestSnapshot('/snapshots', fs, {
          decompress: mockDecompress,
        });
        expect(result).not.toBeNull();
        expect(result!.filename).toBe('prof.inst.1000.snapshot.zst');
      });

      it('should prefer newest complete among mixed compressed/uncompressed', async () => {
        const fs = createMockFs();
        const snapshot = createSnapshotFile([], new Uint8Array([0x01]), true);

        // Older uncompressed at t=1000
        fs.files.set('/snapshots/inst-a_1000.snapshot', snapshot);
        // Newer compressed at t=2000
        fs.files.set('/snapshots/prof.inst.2000.snapshot.zst', fakeCompress(snapshot));

        const result = await SnapshotReader.findBestSnapshot('/snapshots', fs, {
          decompress: mockDecompress,
        });
        expect(result).not.toBeNull();
        expect(result!.timestamp).toBe(2000);
      });
    });
  });

  describe('Phase 6: New filename format support', () => {
    it('should parse new format filenames with profileId', async () => {
      const fs = createMockFs();
      const snapshotData = createSnapshotFile([], new Uint8Array([0x01]), true);

      // New format: {profile_id}.{instance_id}.{timestamp}.snapshot.zst
      fs.files.set('/snapshots/profile-123.inst-abc.1699028345000.snapshot.zst', snapshotData);

      const files = await SnapshotReader.listSnapshotFiles('/snapshots', fs);

      expect(files.length).toBe(1);
      expect(files[0].profileId).toBe('profile-123');
      expect(files[0].instanceId).toBe('inst-abc');
      expect(files[0].timestamp).toBe(1699028345000);
    });

    it('should parse old format filenames with profileId = null', async () => {
      const fs = createMockFs();
      const snapshotData = createSnapshotFile([], new Uint8Array([0x01]), true);

      // Old format: {instanceId}_{timestamp}.snapshot
      fs.files.set('/snapshots/inst-abc_1699028345000.snapshot', snapshotData);

      const files = await SnapshotReader.listSnapshotFiles('/snapshots', fs);

      expect(files.length).toBe(1);
      expect(files[0].profileId).toBeNull();
      expect(files[0].instanceId).toBe('inst-abc');
      expect(files[0].timestamp).toBe(1699028345000);
    });

    it('should list both old and new format files', async () => {
      const fs = createMockFs();
      const snapshotData = createSnapshotFile([], new Uint8Array([0x01]), true);

      // Old format
      fs.files.set('/snapshots/inst-abc_1000.snapshot', snapshotData);
      // New format
      fs.files.set('/snapshots/profile-123.inst-xyz.2000.snapshot.zst', snapshotData);

      const files = await SnapshotReader.listSnapshotFiles('/snapshots', fs);

      expect(files.length).toBe(2);
      // Should be sorted by timestamp descending (newest first)
      expect(files[0].timestamp).toBe(2000);
      expect(files[0].profileId).toBe('profile-123');
      expect(files[1].timestamp).toBe(1000);
      expect(files[1].profileId).toBeNull();
    });

    it('should decompress zstd compressed snapshots', async () => {
      const fs = createMockFs();
      const vectorClock: VectorClockEntry[] = [
        {
          instanceId: 'inst-abc',
          sequence: 100,
          offset: 5000,
          filename: 'inst-abc_1699028345123.crdtlog',
        },
      ];
      const documentState = new Uint8Array([0x01, 0x02, 0x03]);
      const snapshotData = createSnapshotFile(vectorClock, documentState, true);

      // Simulate compressed data with zstd magic
      const compressedData = new Uint8Array(4 + snapshotData.length);
      compressedData.set([0x28, 0xb5, 0x2f, 0xfd], 0); // zstd magic
      compressedData.set(snapshotData, 4);

      fs.files.set('/snapshots/test.snapshot.zst', compressedData);

      // Mock decompress function that strips zstd magic
      const mockDecompress = async (data: Uint8Array): Promise<Uint8Array> => {
        // Check for zstd magic and strip it
        if (
          data.length >= 4 &&
          data[0] === 0x28 &&
          data[1] === 0xb5 &&
          data[2] === 0x2f &&
          data[3] === 0xfd
        ) {
          return data.slice(4);
        }
        return data;
      };

      const snapshot = await SnapshotReader.readSnapshot('/snapshots/test.snapshot.zst', fs, {
        decompress: mockDecompress,
      });

      expect(snapshot.complete).toBe(true);
      expect(snapshot.vectorClock.length).toBe(1);
      expect(snapshot.documentState).toEqual(documentState);
    });

    it('should read uncompressed snapshots without decompress function', async () => {
      const fs = createMockFs();
      const documentState = new Uint8Array([0x01, 0x02, 0x03]);
      const snapshotData = createSnapshotFile([], documentState, true);

      // Old format uncompressed
      fs.files.set('/snapshots/inst-abc_1000.snapshot', snapshotData);

      const snapshot = await SnapshotReader.readSnapshot('/snapshots/inst-abc_1000.snapshot', fs);

      expect(snapshot.complete).toBe(true);
      expect(snapshot.documentState).toEqual(documentState);
    });

    it('should find best snapshot from mixed formats', async () => {
      const fs = createMockFs();
      const completeSnapshot = createSnapshotFile([], new Uint8Array([0x01]), true);

      // Old format (oldest)
      fs.files.set('/snapshots/inst-abc_1000.snapshot', completeSnapshot);
      // New format (newest)
      fs.files.set('/snapshots/profile-123.inst-xyz.3000.snapshot.zst', completeSnapshot);
      // New format (middle)
      fs.files.set('/snapshots/profile-456.inst-def.2000.snapshot.zst', completeSnapshot);

      const best = await SnapshotReader.findBestSnapshot('/snapshots', fs);

      expect(best).not.toBeNull();
      expect(best!.timestamp).toBe(3000);
      expect(best!.profileId).toBe('profile-123');
    });
  });
});
