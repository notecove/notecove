/**
 * Tests for Phase 8: Base32 Attachment IDs
 *
 * Verifies that:
 * 1. New attachments get base32 IDs instead of ordinals
 * 2. Backward compatibility for reading ordinal-based attachments
 * 3. Both formats work in listing and discovery
 */

import {
  MediaStorage,
  type MediaMetadata,
  isOrdinalAttachmentId,
} from '../storage/media-storage.js';
import type { FileSystemAdapter } from '../storage/types.js';
import { SyncDirectoryStructure } from '../storage/sd-structure.js';
import { isValidBase32Id } from '../utils/id-generation.js';

// Mock file system adapter
class MockFileSystemAdapter implements FileSystemAdapter {
  private files: Map<string, Uint8Array> = new Map();
  private directories: Set<string> = new Set();

  async readFile(path: string): Promise<Uint8Array> {
    const data = this.files.get(path);
    if (!data) {
      throw new Error(`File not found: ${path}`);
    }
    return data;
  }

  async writeFile(path: string, data: Uint8Array): Promise<void> {
    this.files.set(path, data);
  }

  async deleteFile(path: string): Promise<void> {
    this.files.delete(path);
  }

  async exists(path: string): Promise<boolean> {
    return this.files.has(path) || this.directories.has(path);
  }

  async mkdir(path: string): Promise<void> {
    this.directories.add(path);
  }

  async listFiles(path: string): Promise<string[]> {
    const prefix = path.endsWith('/') ? path : path + '/';
    const result: string[] = [];

    for (const filePath of this.files.keys()) {
      if (filePath.startsWith(prefix)) {
        const relativePath = filePath.slice(prefix.length);
        // Only include direct children (no nested paths)
        if (!relativePath.includes('/')) {
          result.push(relativePath);
        }
      }
    }

    return result;
  }

  async stat(path: string): Promise<{ size: number; modifiedAt: number }> {
    const data = this.files.get(path);
    if (!data) {
      throw new Error(`File not found: ${path}`);
    }
    return { size: data.length, modifiedAt: Date.now() };
  }

  joinPath(...parts: string[]): string {
    return parts.join('/').replace(/\/+/g, '/');
  }

  // Test helpers
  addFile(path: string, data: Uint8Array): void {
    this.files.set(path, data);
  }

  getFile(path: string): Uint8Array | undefined {
    return this.files.get(path);
  }

  getAllFiles(): Map<string, Uint8Array> {
    return new Map(this.files);
  }

  clear(): void {
    this.files.clear();
    this.directories.clear();
  }
}

describe('MediaStorage with Base32 Attachment IDs', () => {
  let fs: MockFileSystemAdapter;
  let sdStructure: SyncDirectoryStructure;
  let mediaStorage: MediaStorage;

  const testNoteId = 'abc123def456ghj789kmnpqrs0';
  const testData = new Uint8Array([0x89, 0x50, 0x4e, 0x47]); // PNG magic bytes
  const testMimeType = 'image/png';
  const testFilename = 'test-image.png';

  beforeEach(() => {
    fs = new MockFileSystemAdapter();
    sdStructure = new SyncDirectoryStructure(fs, {
      id: 'test-sd',
      path: '/test/sd',
      label: 'Test SD',
    });
    mediaStorage = new MediaStorage(fs, sdStructure);
  });

  describe('saveMedia - new attachments use base32 IDs', () => {
    it('should return a 26-character base32 attachment ID', async () => {
      const result = await mediaStorage.saveMedia(
        'note',
        testNoteId,
        testData,
        testMimeType,
        testFilename
      );

      expect(result.attachmentId).toBeDefined();
      expect(typeof result.attachmentId).toBe('string');
      expect(result.attachmentId.length).toBe(26);
      expect(isValidBase32Id(result.attachmentId)).toBe(true);
    });

    it('should create file with base32 ID in filename', async () => {
      const result = await mediaStorage.saveMedia(
        'note',
        testNoteId,
        testData,
        testMimeType,
        testFilename
      );

      expect(result.filename).toBe(`${result.attachmentId}.png`);
      expect(result.metadataFilename).toBe(`${result.attachmentId}.meta.json`);
    });

    it('should store file at correct path with base32 ID', async () => {
      const result = await mediaStorage.saveMedia(
        'note',
        testNoteId,
        testData,
        testMimeType,
        testFilename
      );

      const n1 = testNoteId[0];
      const n2 = testNoteId[1];
      const expectedPath = `/test/sd/notes/${n1}/${n2}/${testNoteId}/attachments/${result.attachmentId}.png`;

      const storedData = fs.getFile(expectedPath);
      expect(storedData).toBeDefined();
      expect(storedData).toEqual(testData);
    });

    it('should store metadata file with base32 ID', async () => {
      const result = await mediaStorage.saveMedia(
        'note',
        testNoteId,
        testData,
        testMimeType,
        testFilename
      );

      const n1 = testNoteId[0];
      const n2 = testNoteId[1];
      const metadataPath = `/test/sd/notes/${n1}/${n2}/${testNoteId}/attachments/${result.attachmentId}.meta.json`;

      const metadataData = fs.getFile(metadataPath);
      expect(metadataData).toBeDefined();

      const metadata = JSON.parse(new TextDecoder().decode(metadataData)) as MediaMetadata;
      expect(metadata.filename).toBe(testFilename);
      expect(metadata.mimeType).toBe(testMimeType);
      expect(metadata.size).toBe(testData.length);
    });

    it('should generate unique IDs for multiple attachments', async () => {
      const result1 = await mediaStorage.saveMedia(
        'note',
        testNoteId,
        testData,
        testMimeType,
        'image1.png'
      );

      const result2 = await mediaStorage.saveMedia(
        'note',
        testNoteId,
        testData,
        testMimeType,
        'image2.png'
      );

      expect(result1.attachmentId).not.toBe(result2.attachmentId);
      expect(isValidBase32Id(result1.attachmentId)).toBe(true);
      expect(isValidBase32Id(result2.attachmentId)).toBe(true);
    });
  });

  describe('backward compatibility - reading ordinal-based attachments', () => {
    const ordinalAttachmentId = '0';

    beforeEach(() => {
      // Set up ordinal-based attachment files (legacy format)
      const n1 = testNoteId[0];
      const n2 = testNoteId[1];
      const basePath = `/test/sd/notes/${n1}/${n2}/${testNoteId}/attachments`;

      fs.addFile(`${basePath}/${ordinalAttachmentId}.png`, testData);

      const metadata: MediaMetadata = {
        filename: 'legacy-image.png',
        mimeType: testMimeType,
        size: testData.length,
        created: Date.now(),
      };
      fs.addFile(
        `${basePath}/${ordinalAttachmentId}.meta.json`,
        new TextEncoder().encode(JSON.stringify(metadata))
      );
    });

    it('should read ordinal-based attachment by ID', async () => {
      const data = await mediaStorage.readMedia(
        'note',
        testNoteId,
        ordinalAttachmentId,
        testMimeType
      );

      expect(data).toBeDefined();
      expect(data).toEqual(testData);
    });

    it('should read metadata for ordinal-based attachment', async () => {
      const metadata = await mediaStorage.readMediaMetadata(
        'note',
        testNoteId,
        ordinalAttachmentId
      );

      expect(metadata).toBeDefined();
      expect(metadata?.filename).toBe('legacy-image.png');
    });

    it('should check existence of ordinal-based attachment', async () => {
      const exists = await mediaStorage.mediaExists(
        'note',
        testNoteId,
        ordinalAttachmentId,
        testMimeType
      );

      expect(exists).toBe(true);
    });
  });

  describe('listMedia - mixed ordinal and base32 attachments', () => {
    beforeEach(async () => {
      const n1 = testNoteId[0];
      const n2 = testNoteId[1];
      const basePath = `/test/sd/notes/${n1}/${n2}/${testNoteId}/attachments`;

      // Add ordinal-based attachment (legacy)
      fs.addFile(`${basePath}/0.png`, testData);
      const ordinalMetadata: MediaMetadata = {
        filename: 'ordinal-image.png',
        mimeType: testMimeType,
        size: testData.length,
        created: Date.now() - 1000,
      };
      fs.addFile(
        `${basePath}/0.meta.json`,
        new TextEncoder().encode(JSON.stringify(ordinalMetadata))
      );

      // Add base32 attachment (new format) - simulate by adding directly
      const base32Id = '0123456789abcdefghjkmnpqrs';
      fs.addFile(`${basePath}/${base32Id}.png`, testData);
      const base32Metadata: MediaMetadata = {
        filename: 'base32-image.png',
        mimeType: testMimeType,
        size: testData.length,
        created: Date.now(),
      };
      fs.addFile(
        `${basePath}/${base32Id}.meta.json`,
        new TextEncoder().encode(JSON.stringify(base32Metadata))
      );

      // Mark directory as existing
      await fs.mkdir(basePath);
    });

    it('should list both ordinal and base32 attachments', async () => {
      const media = await mediaStorage.listMedia('note', testNoteId);

      expect(media.length).toBe(2);

      // Find ordinal-based
      const ordinalMedia = media.find((m) => m.attachmentId === '0');
      expect(ordinalMedia).toBeDefined();
      expect(ordinalMedia?.metadata?.filename).toBe('ordinal-image.png');

      // Find base32-based
      const base32Media = media.find((m) => m.attachmentId === '0123456789abcdefghjkmnpqrs');
      expect(base32Media).toBeDefined();
      expect(base32Media?.metadata?.filename).toBe('base32-image.png');
    });
  });

  describe('discoverMediaOnDisk - both formats', () => {
    const ordinalId = '5';
    const base32Id = 'abc123def456ghj789kmnpqrs0';

    beforeEach(async () => {
      const n1 = testNoteId[0];
      const n2 = testNoteId[1];
      const basePath = `/test/sd/notes/${n1}/${n2}/${testNoteId}/attachments`;

      // Add ordinal-based file
      fs.addFile(`${basePath}/${ordinalId}.jpg`, testData);

      // Add base32-based file
      fs.addFile(`${basePath}/${base32Id}.png`, testData);

      await fs.mkdir(basePath);
    });

    it('should discover ordinal-based attachment', async () => {
      const discovered = await mediaStorage.discoverMediaOnDisk('note', testNoteId, ordinalId);

      expect(discovered).toBeDefined();
      expect(discovered?.attachmentId).toBe(ordinalId);
      expect(discovered?.mimeType).toBe('image/jpeg');
    });

    it('should discover base32-based attachment', async () => {
      const discovered = await mediaStorage.discoverMediaOnDisk('note', testNoteId, base32Id);

      expect(discovered).toBeDefined();
      expect(discovered?.attachmentId).toBe(base32Id);
      expect(discovered?.mimeType).toBe('image/png');
    });
  });

  describe('deleteMedia - both formats', () => {
    beforeEach(async () => {
      const n1 = testNoteId[0];
      const n2 = testNoteId[1];
      const basePath = `/test/sd/notes/${n1}/${n2}/${testNoteId}/attachments`;

      // Add both types
      fs.addFile(`${basePath}/0.png`, testData);
      fs.addFile(`${basePath}/0.meta.json`, new TextEncoder().encode('{}'));

      const base32Id = 'xyz789abc123def456ghjkmnpq';
      fs.addFile(`${basePath}/${base32Id}.png`, testData);
      fs.addFile(`${basePath}/${base32Id}.meta.json`, new TextEncoder().encode('{}'));

      await fs.mkdir(basePath);
    });

    it('should delete ordinal-based attachment', async () => {
      await mediaStorage.deleteMedia('note', testNoteId, '0', testMimeType);

      const n1 = testNoteId[0];
      const n2 = testNoteId[1];
      const basePath = `/test/sd/notes/${n1}/${n2}/${testNoteId}/attachments`;

      expect(await fs.exists(`${basePath}/0.png`)).toBe(false);
      expect(await fs.exists(`${basePath}/0.meta.json`)).toBe(false);
    });

    it('should delete base32-based attachment', async () => {
      const base32Id = 'xyz789abc123def456ghjkmnpq';
      await mediaStorage.deleteMedia('note', testNoteId, base32Id, testMimeType);

      const n1 = testNoteId[0];
      const n2 = testNoteId[1];
      const basePath = `/test/sd/notes/${n1}/${n2}/${testNoteId}/attachments`;

      expect(await fs.exists(`${basePath}/${base32Id}.png`)).toBe(false);
      expect(await fs.exists(`${basePath}/${base32Id}.meta.json`)).toBe(false);
    });
  });

  describe('task attachments - base32 IDs', () => {
    const testTaskId = 'task123def456ghj789kmnpqrs0';

    it('should save task attachment with base32 ID', async () => {
      const result = await mediaStorage.saveMedia(
        'task',
        testTaskId,
        testData,
        testMimeType,
        testFilename
      );

      expect(result.attachmentId.length).toBe(26);
      expect(isValidBase32Id(result.attachmentId)).toBe(true);

      const t1 = testTaskId[0];
      const t2 = testTaskId[1];
      const expectedPath = `/test/sd/tasks/${t1}/${t2}/${testTaskId}/attachments/${result.attachmentId}.png`;

      const storedData = fs.getFile(expectedPath);
      expect(storedData).toBeDefined();
    });
  });
});

describe('Attachment ID validation', () => {
  it('should recognize ordinal IDs', () => {
    // Ordinals are numeric strings
    expect(isOrdinalId('0')).toBe(true);
    expect(isOrdinalId('1')).toBe(true);
    expect(isOrdinalId('42')).toBe(true);
    expect(isOrdinalId('999')).toBe(true);
  });

  it('should recognize base32 IDs', () => {
    expect(isValidBase32Id('0123456789abcdefghjkmnpqrs')).toBe(true);
    expect(isValidBase32Id('abc123def456ghj789kmnpqrs0')).toBe(true);
  });

  it('should distinguish between ordinal and base32', () => {
    // Ordinals are short numeric strings
    expect(isOrdinalId('0')).toBe(true);
    expect(isValidBase32Id('0')).toBe(false); // Too short for base32

    // Base32 IDs are 26 chars
    const base32Id = '0123456789abcdefghjkmnpqrs';
    expect(isValidBase32Id(base32Id)).toBe(true);
    expect(isOrdinalId(base32Id)).toBe(false); // Not a number
  });
});

/**
 * Check if an attachment ID is an ordinal (legacy format)
 */
function isOrdinalId(id: string): boolean {
  return /^\d+$/.test(id);
}
