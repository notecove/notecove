/**
 * Tests for CRDT log compression on rollover
 *
 * @see Storage_Implementation_Tenets.md - "When rolling CRDT logs, compress old ones"
 */

import { LogWriter, type LogWriterOptions } from '../log-writer.js';
import { LogReader, type LogReadOptions } from '../log-reader.js';
import type { FileSystemAdapter, FileStats } from '../types.js';

/** Mock file system adapter */
function createMockFs(): FileSystemAdapter & {
  files: Map<string, Uint8Array>;
  directories: Set<string>;
} {
  const files = new Map<string, Uint8Array>();
  const directories = new Set<string>();

  const fs = {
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

    async listFiles(dir: string): Promise<string[]> {
      const prefix = dir.endsWith('/') ? dir : dir + '/';
      const result: string[] = [];
      for (const path of files.keys()) {
        if (path.startsWith(prefix)) {
          const relative = path.slice(prefix.length);
          if (!relative.includes('/')) {
            result.push(relative);
          }
        }
      }
      return result;
    },

    async stat(path: string): Promise<FileStats> {
      const data = files.get(path);
      if (!data) throw new Error(`ENOENT: ${path}`);
      return { size: data.length, mtime: Date.now() };
    },

    joinPath(...parts: string[]): string {
      return parts.join('/').replace(/\/+/g, '/');
    },

    basename(path: string): string {
      return path.split('/').pop() || '';
    },
  };

  return fs;
}

/** Simple fake "compression" for testing - just adds a marker prefix */
const FAKE_COMPRESSED_MARKER = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd]); // zstd magic

async function fakeCompress(data: Uint8Array): Promise<Uint8Array> {
  const result = new Uint8Array(FAKE_COMPRESSED_MARKER.length + data.length);
  result.set(FAKE_COMPRESSED_MARKER, 0);
  result.set(data, FAKE_COMPRESSED_MARKER.length);
  return result;
}

async function fakeDecompress(data: Uint8Array): Promise<Uint8Array> {
  // Check for marker
  if (
    data.length >= 4 &&
    data[0] === 0x28 &&
    data[1] === 0xb5 &&
    data[2] === 0x2f &&
    data[3] === 0xfd
  ) {
    return data.slice(4);
  }
  // Not compressed, return as-is
  return data;
}

describe('log-compression', () => {
  describe('LogReader with compressed files', () => {
    it('should list both .crdtlog and .crdtlog.zst files', async () => {
      const fs = createMockFs();

      // Create uncompressed log
      const writer = new LogWriter('/logs', 'prof1', 'inst1', fs);
      await writer.appendRecord(Date.now(), 1, new Uint8Array([1, 2, 3]));
      await writer.finalize();

      // Manually create a compressed log file
      const uncompressedPath = writer.getCurrentFile()!;
      const uncompressedData = fs.files.get(uncompressedPath)!;
      const compressedData = await fakeCompress(uncompressedData);

      // Add compressed version with .zst extension
      const compressedFilename = 'prof1.inst1.1234567890.crdtlog.zst';
      fs.files.set(`/logs/${compressedFilename}`, compressedData);

      const logFiles = await LogReader.listLogFiles('/logs', fs);

      // Should find both files
      expect(logFiles.length).toBe(2);
      const filenames = logFiles.map((f) => f.filename);
      expect(filenames).toContain(compressedFilename);
    });

    it('should parse compressed filename correctly', async () => {
      const fs = createMockFs();

      // Create compressed log file
      const dummyData = new Uint8Array([1, 2, 3]);
      const compressed = await fakeCompress(dummyData);
      fs.files.set('/logs/profile123.instance456.9876543210.crdtlog.zst', compressed);

      const logFiles = await LogReader.listLogFiles('/logs', fs);

      expect(logFiles.length).toBe(1);
      expect(logFiles[0]!.profileId).toBe('profile123');
      expect(logFiles[0]!.instanceId).toBe('instance456');
      expect(logFiles[0]!.timestamp).toBe(9876543210);
      expect(logFiles[0]!.filename).toBe('profile123.instance456.9876543210.crdtlog.zst');
    });

    it('should read records from compressed file with decompress option', async () => {
      const fs = createMockFs();

      // Create an uncompressed log with records
      const writer = new LogWriter('/logs', 'prof1', 'inst1', fs, {
        rotationSizeBytes: 100 * 1024 * 1024, // Large to avoid rotation
      });
      const testData1 = new Uint8Array([10, 20, 30]);
      const testData2 = new Uint8Array([40, 50, 60]);

      await writer.appendRecord(1000, 1, testData1);
      await writer.appendRecord(2000, 2, testData2);
      await writer.finalize();

      // Get the uncompressed file
      const uncompressedPath = writer.getCurrentFile()!;
      const uncompressedData = fs.files.get(uncompressedPath)!;

      // Create compressed version
      const compressedData = await fakeCompress(uncompressedData);
      const compressedPath = uncompressedPath.replace('.crdtlog', '.crdtlog.zst');
      fs.files.set(compressedPath, compressedData);
      fs.files.delete(uncompressedPath); // Remove uncompressed

      // Read from compressed file
      const records = await LogReader.readAllRecords(compressedPath, fs, undefined, {
        decompress: fakeDecompress,
      });

      expect(records.length).toBe(2);
      expect(records[0]!.sequence).toBe(1);
      expect(Array.from(records[0]!.data)).toEqual([10, 20, 30]);
      expect(records[1]!.sequence).toBe(2);
      expect(Array.from(records[1]!.data)).toEqual([40, 50, 60]);
    });

    it('should handle startOffset with compressed file', async () => {
      const fs = createMockFs();

      // Create log with multiple records
      const writer = new LogWriter('/logs', 'prof1', 'inst1', fs);
      await writer.appendRecord(1000, 1, new Uint8Array([1]));
      const result2 = await writer.appendRecord(2000, 2, new Uint8Array([2]));
      await writer.appendRecord(3000, 3, new Uint8Array([3]));
      await writer.finalize();

      // Compress
      const uncompressedPath = writer.getCurrentFile()!;
      const uncompressedData = fs.files.get(uncompressedPath)!;
      const compressedData = await fakeCompress(uncompressedData);
      const compressedPath = uncompressedPath.replace('.crdtlog', '.crdtlog.zst');
      fs.files.set(compressedPath, compressedData);
      fs.files.delete(uncompressedPath);

      // Read starting from record 2
      const records = await LogReader.readAllRecords(compressedPath, fs, result2.offset, {
        decompress: fakeDecompress,
      });

      expect(records.length).toBe(2);
      expect(records[0]!.sequence).toBe(2);
      expect(records[1]!.sequence).toBe(3);
    });

    it('should fallback to reading uncompressed if no decompress provided', async () => {
      const fs = createMockFs();

      // Create uncompressed log
      const writer = new LogWriter('/logs', 'prof1', 'inst1', fs);
      await writer.appendRecord(1000, 1, new Uint8Array([1, 2, 3]));
      await writer.finalize();

      // Read without decompress option (should work for uncompressed files)
      const records = await LogReader.readAllRecords(writer.getCurrentFile()!, fs);

      expect(records.length).toBe(1);
      expect(records[0]!.sequence).toBe(1);
    });
  });

  describe('LogWriter rotation with compression callback', () => {
    it('should call onRotate with old file path', async () => {
      const fs = createMockFs();
      let capturedOldFilePath: string | undefined;

      const writer = new LogWriter('/logs', 'prof1', 'inst1', fs, {
        rotationSizeBytes: 100, // Small but enough for first record
        onRotate: async (oldFilePath) => {
          capturedOldFilePath = oldFilePath;
        },
      });

      // First write creates the file
      await writer.appendRecord(1000, 1, new Uint8Array(10));

      // Second write triggers rotation (file will exceed 100 bytes)
      await writer.appendRecord(2000, 2, new Uint8Array(100));

      expect(capturedOldFilePath).toBeDefined();
      expect(capturedOldFilePath).toContain('.crdtlog');
    });

    it('should allow compression callback to compress old file', async () => {
      const fs = createMockFs();

      const writer = new LogWriter('/logs', 'prof1', 'inst1', fs, {
        rotationSizeBytes: 100, // Small but enough for first record
        onRotate: async (oldFilePath) => {
          if (oldFilePath) {
            // Read, compress, write with .zst, delete original
            const data = await fs.readFile(oldFilePath);
            const compressed = await fakeCompress(data);
            const compressedPath = oldFilePath + '.zst';
            await fs.writeFile(compressedPath, compressed);
            await fs.deleteFile(oldFilePath);
          }
        },
      });

      // First write creates the file
      await writer.appendRecord(1000, 1, new Uint8Array(10));

      // Second write triggers rotation
      await writer.appendRecord(2000, 2, new Uint8Array(100));

      // Check that .zst file exists and original doesn't
      const files = await fs.listFiles('/logs');
      const zstFiles = files.filter((f) => f.endsWith('.crdtlog.zst'));
      const crdtlogFiles = files.filter((f) => f.endsWith('.crdtlog') && !f.endsWith('.zst'));

      expect(zstFiles.length).toBe(1);
      expect(crdtlogFiles.length).toBe(1); // The new current file
    });
  });

  describe('Mixed compressed/uncompressed logs', () => {
    it('should list mixed logs sorted by timestamp', async () => {
      const fs = createMockFs();

      // Create some uncompressed logs
      fs.files.set('/logs/prof1.inst1.1000.crdtlog', new Uint8Array([1]));
      fs.files.set('/logs/prof1.inst1.3000.crdtlog', new Uint8Array([1]));

      // Create some compressed logs
      const compressed = await fakeCompress(new Uint8Array([1]));
      fs.files.set('/logs/prof1.inst1.2000.crdtlog.zst', compressed);
      fs.files.set('/logs/prof1.inst1.4000.crdtlog.zst', compressed);

      const logFiles = await LogReader.listLogFiles('/logs', fs);

      expect(logFiles.length).toBe(4);
      // Should be sorted by timestamp ascending
      expect(logFiles[0]!.timestamp).toBe(1000);
      expect(logFiles[1]!.timestamp).toBe(2000);
      expect(logFiles[2]!.timestamp).toBe(3000);
      expect(logFiles[3]!.timestamp).toBe(4000);
    });
  });
});
