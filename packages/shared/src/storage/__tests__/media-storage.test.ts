import {
  MediaStorage,
  isValidLegacyMediaId,
  getMimeTypeFromExtension,
  getExtensionFromMimeType,
  isSupportedMimeType,
} from '../media-storage.js';
import type { FileSystemAdapter, SyncDirectoryConfig, FileStats } from '../types.js';
import { SyncDirectoryStructure } from '../sd-structure.js';

/**
 * Mock file system adapter for testing
 */
class MockFileSystemAdapter implements FileSystemAdapter {
  private files = new Map<string, Uint8Array>();
  private dirs = new Set<string>();

  /* eslint-disable @typescript-eslint/require-await */
  async exists(path: string): Promise<boolean> {
    return this.dirs.has(path) || this.files.has(path);
  }

  async mkdir(path: string): Promise<void> {
    // Create all parent directories as well
    const parts = path.split('/').filter((p) => p.length > 0);
    let currentPath = '';
    for (const part of parts) {
      currentPath = currentPath ? `${currentPath}/${part}` : `/${part}`;
      this.dirs.add(currentPath);
    }
  }

  async readFile(path: string): Promise<Uint8Array> {
    const storedData = this.files.get(path);
    if (!storedData) {
      throw new Error(`File not found: ${path}`);
    }
    return storedData;
  }

  async writeFile(path: string, data: Uint8Array): Promise<void> {
    this.files.set(path, data);
  }

  async appendFile(path: string, data: Uint8Array): Promise<void> {
    const existing = this.files.get(path) || new Uint8Array(0);
    const newData = new Uint8Array(existing.length + data.length);
    newData.set(existing, 0);
    newData.set(data, existing.length);
    this.files.set(path, newData);
  }

  async deleteFile(path: string): Promise<void> {
    this.files.delete(path);
  }

  async listFiles(path: string): Promise<string[]> {
    const result: string[] = [];
    const prefix = path + '/';

    // List files only (not directories)
    for (const file of this.files.keys()) {
      if (file.startsWith(prefix) && !file.slice(prefix.length).includes('/')) {
        result.push(file.slice(prefix.length));
      }
    }

    return result;
  }

  joinPath(...segments: string[]): string {
    return segments.join('/');
  }

  basename(path: string): string {
    const parts = path.split('/');
    return parts[parts.length - 1] || '';
  }

  async stat(path: string): Promise<FileStats> {
    const data = this.files.get(path);
    if (!data) {
      throw new Error(`File not found: ${path}`);
    }
    return {
      size: data.length,
      mtimeMs: Date.now(),
      ctimeMs: Date.now(),
    };
  }
  /* eslint-enable @typescript-eslint/require-await */

  // Test helpers
  reset() {
    this.files.clear();
    this.dirs.clear();
  }

  getDir(path: string): boolean {
    return this.dirs.has(path);
  }

  getFile(path: string): Uint8Array | undefined {
    return this.files.get(path);
  }

  setFile(path: string, data: Uint8Array): void {
    this.files.set(path, data);
  }
}

describe('MediaStorage', () => {
  let fs: MockFileSystemAdapter;
  let config: SyncDirectoryConfig;
  let sdStructure: SyncDirectoryStructure;
  let mediaStorage: MediaStorage;

  beforeEach(async () => {
    fs = new MockFileSystemAdapter();
    config = {
      id: 'sd-test',
      path: '/test/sd',
      label: 'Test SD',
    };
    sdStructure = new SyncDirectoryStructure(fs, config);
    await sdStructure.initialize();
    mediaStorage = new MediaStorage(fs, sdStructure);
  });

  describe('getMediaBasePath', () => {
    it('should return correct media directory path', () => {
      const mediaPath = mediaStorage.getMediaBasePath();
      expect(mediaPath).toBe('/test/sd/media');
    });
  });

  describe('getItemMediaPath', () => {
    // Phase 19.5: Media is now co-located with items at {SD}/notes/{shard}/{id}/attachments/
    it('should return sharded path for note media', () => {
      const path = mediaStorage.getItemMediaPath('note', 'abc123-def456');
      expect(path).toBe('/test/sd/notes/a/b/abc123-def456/attachments');
    });

    it('should return sharded path for task media', () => {
      const path = mediaStorage.getItemMediaPath('task', 'xyz789-uvw012');
      expect(path).toBe('/test/sd/tasks/x/y/xyz789-uvw012/attachments');
    });

    it('should lowercase first two chars for sharding', () => {
      const path = mediaStorage.getItemMediaPath('note', 'AB123');
      expect(path).toBe('/test/sd/notes/a/b/AB123/attachments');
    });
  });

  describe('getMediaFilePath', () => {
    // Phase 19.5: Media files at {SD}/notes/{shard}/{id}/attachments/{ordinal}.{ext}
    it('should return correct file path for note media', () => {
      const path = mediaStorage.getMediaFilePath('note', 'abc123', 0, 'image/png');
      expect(path).toBe('/test/sd/notes/a/b/abc123/attachments/0.png');
    });

    it('should return correct file path for task media', () => {
      const path = mediaStorage.getMediaFilePath('task', 'xyz789', 5, 'image/jpeg');
      expect(path).toBe('/test/sd/tasks/x/y/xyz789/attachments/5.jpg');
    });

    it('should throw for unsupported MIME type', () => {
      expect(() => mediaStorage.getMediaFilePath('note', 'abc', 0, 'application/pdf')).toThrow(
        'Unsupported media MIME type: application/pdf'
      );
    });
  });

  describe('getMediaMetadataPath', () => {
    // Phase 19.5: Metadata at {SD}/notes/{shard}/{id}/attachments/{ordinal}.meta.json
    it('should return correct metadata path', () => {
      const path = mediaStorage.getMediaMetadataPath('note', 'abc123', 2);
      expect(path).toBe('/test/sd/notes/a/b/abc123/attachments/2.meta.json');
    });
  });

  describe('getNextOrdinal', () => {
    it('should return 0 when no media exists', async () => {
      const ordinal = await mediaStorage.getNextOrdinal('note', 'abc123');
      expect(ordinal).toBe(0);
    });

    it('should return max + 1 when media exists', async () => {
      // Create some media files
      const itemPath = mediaStorage.getItemMediaPath('note', 'abc123');
      await fs.mkdir(itemPath);
      fs.setFile(`${itemPath}/0.png`, new Uint8Array([1, 2, 3]));
      fs.setFile(`${itemPath}/0.meta.json`, new Uint8Array([1]));
      fs.setFile(`${itemPath}/3.jpg`, new Uint8Array([4, 5, 6]));
      fs.setFile(`${itemPath}/3.meta.json`, new Uint8Array([1]));

      const ordinal = await mediaStorage.getNextOrdinal('note', 'abc123');
      expect(ordinal).toBe(4); // max is 3, so next is 4
    });

    it('should skip metadata files when calculating ordinal', async () => {
      const itemPath = mediaStorage.getItemMediaPath('note', 'abc123');
      await fs.mkdir(itemPath);
      fs.setFile(`${itemPath}/0.meta.json`, new Uint8Array([1]));
      fs.setFile(`${itemPath}/1.meta.json`, new Uint8Array([1]));

      const ordinal = await mediaStorage.getNextOrdinal('note', 'abc123');
      expect(ordinal).toBe(0); // No actual media files
    });
  });

  describe('saveMedia', () => {
    const testImageData = new Uint8Array([0x89, 0x50, 0x4e, 0x47]); // PNG magic bytes

    it('should save media with auto-generated base32 ID', async () => {
      // Phase 8: Default behavior is to generate base32 IDs
      const result = await mediaStorage.saveMedia(
        'note',
        'abc123',
        testImageData,
        'image/png',
        'photo.png'
      );

      // Phase 8: attachmentId is now a 26-char base32 ID
      expect(result.attachmentId).toBeDefined();
      expect(result.attachmentId.length).toBe(26);
      expect(result.filename).toBe(`${result.attachmentId}.png`);
      expect(result.metadataFilename).toBe(`${result.attachmentId}.meta.json`);
      // ordinal is -1 for base32 IDs
      expect(result.ordinal).toBe(-1);

      // Verify file was written
      const filePath = mediaStorage.getMediaFilePath(
        'note',
        'abc123',
        result.attachmentId,
        'image/png'
      );
      expect(fs.getFile(filePath)).toEqual(testImageData);
    });

    it('should save media with specified attachmentId (ordinal-style)', async () => {
      // Phase 8: Can still pass explicit ordinal-style IDs for backward compatibility
      const result = await mediaStorage.saveMedia(
        'note',
        'abc123',
        testImageData,
        'image/jpeg',
        'vacation.jpg',
        '5'
      );

      expect(result.attachmentId).toBe('5');
      expect(result.ordinal).toBe(5);
      expect(result.filename).toBe('5.jpg');
    });

    it('should write metadata file', async () => {
      // Pass explicit attachmentId for predictable test
      await mediaStorage.saveMedia(
        'note',
        'abc123',
        testImageData,
        'image/png',
        'my-photo.png',
        '0'
      );

      const metadataPath = mediaStorage.getMediaMetadataPath('note', 'abc123', '0');
      const metadataData = fs.getFile(metadataPath);
      expect(metadataData).toBeDefined();

      const metadata = JSON.parse(new TextDecoder().decode(metadataData!));
      // Phase 19.5: Changed from originalFilename/createdAt to filename/created
      expect(metadata.filename).toBe('my-photo.png');
      expect(metadata.mimeType).toBe('image/png');
      expect(metadata.size).toBe(testImageData.length);
      expect(typeof metadata.created).toBe('number');
    });

    it('should create sharded directory structure', async () => {
      await mediaStorage.saveMedia('note', 'abc123', testImageData, 'image/png', 'photo.png');

      // Phase 19.5: Co-located at {SD}/notes/{shard}/{id}/attachments/
      expect(fs.getDir('/test/sd/notes/a/b/abc123/attachments')).toBe(true);
    });

    it('should reject unsupported MIME types', async () => {
      await expect(
        mediaStorage.saveMedia('note', 'abc123', testImageData, 'application/pdf', 'doc.pdf')
      ).rejects.toThrow('Unsupported media MIME type: application/pdf');
    });

    it('should reject empty data', async () => {
      await expect(
        mediaStorage.saveMedia('note', 'abc123', new Uint8Array(0), 'image/png', 'empty.png')
      ).rejects.toThrow('Cannot save empty media data');
    });

    it('should generate unique base32 IDs for multiple saves', async () => {
      // Phase 8: Multiple saves get unique base32 IDs
      const result1 = await mediaStorage.saveMedia(
        'note',
        'abc123',
        testImageData,
        'image/png',
        'first.png'
      );
      const result2 = await mediaStorage.saveMedia(
        'note',
        'abc123',
        testImageData,
        'image/jpeg',
        'second.jpg'
      );
      const result3 = await mediaStorage.saveMedia(
        'note',
        'abc123',
        testImageData,
        'image/gif',
        'third.gif'
      );

      // All should be unique 26-char base32 IDs
      expect(result1.attachmentId.length).toBe(26);
      expect(result2.attachmentId.length).toBe(26);
      expect(result3.attachmentId.length).toBe(26);
      expect(result1.attachmentId).not.toBe(result2.attachmentId);
      expect(result2.attachmentId).not.toBe(result3.attachmentId);
    });

    it('should work for task media', async () => {
      const result = await mediaStorage.saveMedia(
        'task',
        'task-xyz',
        testImageData,
        'image/webp',
        'attachment.webp'
      );

      // Phase 8: Gets base32 ID
      expect(result.attachmentId.length).toBe(26);
      // Phase 19.5: Co-located at {SD}/tasks/{shard}/{id}/attachments/
      expect(fs.getDir('/test/sd/tasks/t/a/task-xyz/attachments')).toBe(true);
    });
  });

  describe('readMedia', () => {
    const testImageData = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

    beforeEach(async () => {
      // Use explicit attachmentId for predictable tests
      await mediaStorage.saveMedia('note', 'abc123', testImageData, 'image/png', 'photo.png', '0');
    });

    it('should read existing media', async () => {
      const data = await mediaStorage.readMedia('note', 'abc123', '0', 'image/png');
      expect(data).toEqual(testImageData);
    });

    it('should return null for non-existent media', async () => {
      const data = await mediaStorage.readMedia('note', 'abc123', '99', 'image/png');
      expect(data).toBeNull();
    });

    it('should return null for non-existent item', async () => {
      const data = await mediaStorage.readMedia('note', 'nonexistent', '0', 'image/png');
      expect(data).toBeNull();
    });
  });

  describe('readMediaMetadata', () => {
    beforeEach(async () => {
      // Use explicit attachmentId for predictable tests
      await mediaStorage.saveMedia(
        'note',
        'abc123',
        new Uint8Array([1, 2, 3]),
        'image/png',
        'my-photo.png',
        '0'
      );
    });

    it('should read existing metadata', async () => {
      const metadata = await mediaStorage.readMediaMetadata('note', 'abc123', '0');

      expect(metadata).not.toBeNull();
      // Phase 19.5: Changed from originalFilename to filename
      expect(metadata!.filename).toBe('my-photo.png');
      expect(metadata!.mimeType).toBe('image/png');
      expect(metadata!.size).toBe(3);
    });

    it('should return null for non-existent metadata', async () => {
      const metadata = await mediaStorage.readMediaMetadata('note', 'abc123', '99');
      expect(metadata).toBeNull();
    });
  });

  describe('deleteMedia', () => {
    const testImageData = new Uint8Array([1, 2, 3]);

    beforeEach(async () => {
      // Use explicit attachmentId for predictable tests
      await mediaStorage.saveMedia('note', 'abc123', testImageData, 'image/png', 'photo.png', '0');
    });

    it('should delete media file and metadata', async () => {
      await mediaStorage.deleteMedia('note', 'abc123', '0', 'image/png');

      const exists = await mediaStorage.mediaExists('note', 'abc123', '0', 'image/png');
      expect(exists).toBe(false);

      const metadata = await mediaStorage.readMediaMetadata('note', 'abc123', '0');
      expect(metadata).toBeNull();
    });

    it('should not throw for non-existent media', async () => {
      await expect(
        mediaStorage.deleteMedia('note', 'nonexistent', '99', 'image/png')
      ).resolves.not.toThrow();
    });
  });

  describe('mediaExists', () => {
    const testImageData = new Uint8Array([1, 2, 3]);

    beforeEach(async () => {
      // Use explicit attachmentId for predictable tests
      await mediaStorage.saveMedia('note', 'abc123', testImageData, 'image/png', 'photo.png', '0');
    });

    it('should return true for existing media', async () => {
      const exists = await mediaStorage.mediaExists('note', 'abc123', '0', 'image/png');
      expect(exists).toBe(true);
    });

    it('should return false for non-existent media', async () => {
      const exists = await mediaStorage.mediaExists('note', 'abc123', '99', 'image/png');
      expect(exists).toBe(false);
    });
  });

  describe('listMedia', () => {
    const testImageData = new Uint8Array([1, 2, 3, 4]);

    it('should return empty array when no media exists', async () => {
      const list = await mediaStorage.listMedia('note', 'abc123');
      expect(list).toEqual([]);
    });

    it('should list all media with metadata', async () => {
      // Use explicit attachment IDs for predictable test
      await mediaStorage.saveMedia('note', 'abc123', testImageData, 'image/png', 'first.png', '0');
      await mediaStorage.saveMedia(
        'note',
        'abc123',
        testImageData,
        'image/jpeg',
        'second.jpg',
        '1'
      );

      const list = await mediaStorage.listMedia('note', 'abc123');

      expect(list).toHaveLength(2);
      // Phase 8: Check attachmentId instead of ordinal
      expect(list[0].attachmentId).toBe('0');
      expect(list[0].ordinal).toBe(0);
      expect(list[0].filename).toBe('0.png');
      expect(list[0].mimeType).toBe('image/png');
      expect(list[0].metadata?.filename).toBe('first.png');

      expect(list[1].attachmentId).toBe('1');
      expect(list[1].ordinal).toBe(1);
      expect(list[1].filename).toBe('1.jpg');
      expect(list[1].mimeType).toBe('image/jpeg');
      expect(list[1].metadata?.filename).toBe('second.jpg');
    });

    it('should sort by ordinal', async () => {
      // Save in non-sequential order using explicit attachment IDs
      await mediaStorage.saveMedia('note', 'abc123', testImageData, 'image/png', 'zero.png', '0');
      await mediaStorage.saveMedia('note', 'abc123', testImageData, 'image/png', 'five.png', '5');
      await mediaStorage.saveMedia('note', 'abc123', testImageData, 'image/png', 'two.png', '2');

      const list = await mediaStorage.listMedia('note', 'abc123');

      expect(list[0].attachmentId).toBe('0');
      expect(list[0].ordinal).toBe(0);
      expect(list[1].attachmentId).toBe('2');
      expect(list[1].ordinal).toBe(2);
      expect(list[2].attachmentId).toBe('5');
      expect(list[2].ordinal).toBe(5);
    });
  });

  describe('discoverMediaOnDisk', () => {
    const testImageData = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

    it('should discover existing media with correct attachmentId', async () => {
      // Manually place media file (simulating cloud sync)
      const itemPath = mediaStorage.getItemMediaPath('note', 'abc123');
      await fs.mkdir(itemPath);
      fs.setFile(`${itemPath}/3.jpg`, testImageData);

      const result = await mediaStorage.discoverMediaOnDisk('note', 'abc123', '3');

      expect(result).not.toBeNull();
      expect(result!.attachmentId).toBe('3');
      expect(result!.ordinal).toBe(3);
      expect(result!.filename).toBe('3.jpg');
      expect(result!.mimeType).toBe('image/jpeg');
      expect(result!.size).toBe(testImageData.length);
    });

    it('should return null for non-existent attachmentId', async () => {
      const result = await mediaStorage.discoverMediaOnDisk('note', 'abc123', '99');
      expect(result).toBeNull();
    });

    it('should return null for non-existent item', async () => {
      const result = await mediaStorage.discoverMediaOnDisk('note', 'nonexistent', '0');
      expect(result).toBeNull();
    });

    it('should try multiple extensions', async () => {
      const itemPath = mediaStorage.getItemMediaPath('note', 'abc123');
      await fs.mkdir(itemPath);
      fs.setFile(`${itemPath}/0.gif`, testImageData);

      const result = await mediaStorage.discoverMediaOnDisk('note', 'abc123', '0');

      expect(result).not.toBeNull();
      expect(result!.mimeType).toBe('image/gif');
    });
  });

  // Legacy support tests
  describe('Legacy hash-based media support', () => {
    const testImageData = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

    describe('getLegacyMediaPath', () => {
      it('should return flat path in media directory', () => {
        const path = mediaStorage.getLegacyMediaPath(
          'a1b2c3d4e5f67890abcdef1234567890',
          'image/png'
        );
        expect(path).toBe('/test/sd/media/a1b2c3d4e5f67890abcdef1234567890.png');
      });
    });

    describe('readLegacyMedia', () => {
      it('should read existing legacy media', async () => {
        // Place legacy file
        fs.setFile('/test/sd/media/a1b2c3d4e5f67890abcdef1234567890.png', testImageData);

        const data = await mediaStorage.readLegacyMedia(
          'a1b2c3d4e5f67890abcdef1234567890',
          'image/png'
        );
        expect(data).toEqual(testImageData);
      });

      it('should return null for invalid media ID', async () => {
        const data = await mediaStorage.readLegacyMedia('invalid', 'image/png');
        expect(data).toBeNull();
      });

      it('should return null for non-existent file', async () => {
        const data = await mediaStorage.readLegacyMedia(
          'a1b2c3d4e5f67890abcdef1234567890',
          'image/png'
        );
        expect(data).toBeNull();
      });
    });

    describe('legacyMediaExists', () => {
      it('should return true for existing legacy media', async () => {
        fs.setFile('/test/sd/media/a1b2c3d4e5f67890abcdef1234567890.png', testImageData);

        const exists = await mediaStorage.legacyMediaExists(
          'a1b2c3d4e5f67890abcdef1234567890',
          'image/png'
        );
        expect(exists).toBe(true);
      });

      it('should return false for invalid media ID', async () => {
        const exists = await mediaStorage.legacyMediaExists('invalid', 'image/png');
        expect(exists).toBe(false);
      });
    });

    describe('discoverLegacyMediaOnDisk', () => {
      it('should discover existing legacy media', async () => {
        const mediaId = 'a1b2c3d4e5f67890abcdef1234567890';
        fs.setFile(`/test/sd/media/${mediaId}.jpg`, testImageData);

        const result = await mediaStorage.discoverLegacyMediaOnDisk(mediaId);

        expect(result).not.toBeNull();
        expect(result!.filename).toBe(`${mediaId}.jpg`);
        expect(result!.mimeType).toBe('image/jpeg');
      });

      it('should return null for invalid media ID', async () => {
        const result = await mediaStorage.discoverLegacyMediaOnDisk('../../../etc/passwd');
        expect(result).toBeNull();
      });
    });
  });

  describe('static methods', () => {
    it('getExtensionFromMimeType should return correct extensions', () => {
      expect(MediaStorage.getExtensionFromMimeType('image/png')).toBe('png');
      expect(MediaStorage.getExtensionFromMimeType('image/jpeg')).toBe('jpg');
      expect(MediaStorage.getExtensionFromMimeType('image/gif')).toBe('gif');
      expect(MediaStorage.getExtensionFromMimeType('application/pdf')).toBeNull();
    });

    it('getMimeTypeFromExtension should return correct MIME types', () => {
      expect(MediaStorage.getMimeTypeFromExtension('png')).toBe('image/png');
      expect(MediaStorage.getMimeTypeFromExtension('JPG')).toBe('image/jpeg');
      expect(MediaStorage.getMimeTypeFromExtension('pdf')).toBeNull();
    });

    it('isSupportedMimeType should correctly identify supported types', () => {
      expect(MediaStorage.isSupportedMimeType('image/png')).toBe(true);
      expect(MediaStorage.isSupportedMimeType('image/jpeg')).toBe(true);
      expect(MediaStorage.isSupportedMimeType('application/pdf')).toBe(false);
    });
  });
});

describe('isValidLegacyMediaId', () => {
  it('should accept valid UUID format', () => {
    expect(isValidLegacyMediaId('a1b2c3d4-e5f6-7890-abcd-ef1234567890')).toBe(true);
    expect(isValidLegacyMediaId('A1B2C3D4-E5F6-7890-ABCD-EF1234567890')).toBe(true); // uppercase
    expect(isValidLegacyMediaId('00000000-0000-0000-0000-000000000000')).toBe(true);
  });

  it('should accept valid hex format (32 chars)', () => {
    expect(isValidLegacyMediaId('a1b2c3d4e5f67890abcdef1234567890')).toBe(true);
    expect(isValidLegacyMediaId('A1B2C3D4E5F67890ABCDEF1234567890')).toBe(true); // uppercase
  });

  it('should reject invalid formats', () => {
    expect(isValidLegacyMediaId('')).toBe(false);
    expect(isValidLegacyMediaId('invalid')).toBe(false);
    expect(isValidLegacyMediaId('../../../etc/passwd')).toBe(false);
    expect(isValidLegacyMediaId('a1b2c3d4-e5f6-7890-abcd')).toBe(false); // incomplete UUID
    expect(isValidLegacyMediaId('a1b2c3d4e5f67890abcdef123456789')).toBe(false); // 31 chars
  });
});

describe('getMimeTypeFromExtension', () => {
  it('should return correct MIME types', () => {
    expect(getMimeTypeFromExtension('png')).toBe('image/png');
    expect(getMimeTypeFromExtension('jpg')).toBe('image/jpeg');
    expect(getMimeTypeFromExtension('jpeg')).toBe('image/jpeg');
    expect(getMimeTypeFromExtension('gif')).toBe('image/gif');
    expect(getMimeTypeFromExtension('webp')).toBe('image/webp');
    expect(getMimeTypeFromExtension('svg')).toBe('image/svg+xml');
    expect(getMimeTypeFromExtension('heic')).toBe('image/heic');
    expect(getMimeTypeFromExtension('heif')).toBe('image/heif');
  });

  it('should be case-insensitive', () => {
    expect(getMimeTypeFromExtension('PNG')).toBe('image/png');
    expect(getMimeTypeFromExtension('Jpg')).toBe('image/jpeg');
  });

  it('should return null for unsupported extensions', () => {
    expect(getMimeTypeFromExtension('pdf')).toBeNull();
    expect(getMimeTypeFromExtension('txt')).toBeNull();
  });
});

describe('getExtensionFromMimeType', () => {
  it('should return correct extensions', () => {
    expect(getExtensionFromMimeType('image/png')).toBe('png');
    expect(getExtensionFromMimeType('image/jpeg')).toBe('jpg');
    expect(getExtensionFromMimeType('image/gif')).toBe('gif');
    expect(getExtensionFromMimeType('image/webp')).toBe('webp');
    expect(getExtensionFromMimeType('image/svg+xml')).toBe('svg');
    expect(getExtensionFromMimeType('image/heic')).toBe('heic');
    expect(getExtensionFromMimeType('image/heif')).toBe('heif');
  });

  it('should return null for unsupported types', () => {
    expect(getExtensionFromMimeType('application/pdf')).toBeNull();
    expect(getExtensionFromMimeType('video/mp4')).toBeNull();
  });
});

describe('isSupportedMimeType', () => {
  it('should return true for supported types', () => {
    expect(isSupportedMimeType('image/png')).toBe(true);
    expect(isSupportedMimeType('image/jpeg')).toBe(true);
    expect(isSupportedMimeType('image/gif')).toBe(true);
    expect(isSupportedMimeType('image/webp')).toBe(true);
    expect(isSupportedMimeType('image/svg+xml')).toBe(true);
    expect(isSupportedMimeType('image/heic')).toBe(true);
    expect(isSupportedMimeType('image/heif')).toBe(true);
  });

  it('should return false for unsupported types', () => {
    expect(isSupportedMimeType('application/pdf')).toBe(false);
    expect(isSupportedMimeType('text/plain')).toBe(false);
    expect(isSupportedMimeType('video/mp4')).toBe(false);
    expect(isSupportedMimeType('image/bmp')).toBe(false);
  });
});
