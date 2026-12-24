/**
 * Move Media Files Tests
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { moveMediaFiles, verifyMediaFileMove } from '../move-media-files';
import { saveMediaHashMapping } from '../test-helpers';
import { MigrationLog } from '../log';
import type { MediaHashMapping } from '../types';

describe('Move Media Files', () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'move-media-test-'));
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  describe('moveMediaFiles', () => {
    it('should move media files to new sharded structure', async () => {
      // Create legacy media files
      const mediaPath = path.join(testDir, 'media');
      await fs.mkdir(mediaPath, { recursive: true });
      await fs.writeFile(path.join(mediaPath, 'hash1.png'), 'fake image data 1');
      await fs.writeFile(path.join(mediaPath, 'hash2.jpg'), 'fake image data 2');

      // Create mapping
      const mapping: MediaHashMapping[] = [
        {
          hash: 'hash1',
          ext: 'png',
          noteId: 'abc123def456ghi789jklm01',
          ordinal: 0,
          originalFilename: 'hash1.png',
        },
        {
          hash: 'hash2',
          ext: 'jpg',
          noteId: 'abc123def456ghi789jklm01',
          ordinal: 1,
          originalFilename: 'hash2.jpg',
        },
      ];

      await saveMediaHashMapping(testDir, mapping);

      // Move files
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const result = await moveMediaFiles(testDir, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.mediaFilesMoved).toBe(2);
      expect(result.mediaFilesFailed).toBe(0);

      // Verify files in new co-located location
      const noteId = 'abc123def456ghi789jklm01';
      const newDir = path.join(
        testDir,
        'notes',
        noteId.charAt(0),
        noteId.charAt(1),
        noteId,
        'attachments'
      );

      const file1 = await fs.readFile(path.join(newDir, '0.png'), 'utf8');
      const file2 = await fs.readFile(path.join(newDir, '1.jpg'), 'utf8');

      expect(file1).toBe('fake image data 1');
      expect(file2).toBe('fake image data 2');

      // Verify metadata files exist
      const meta1 = await fs.readFile(path.join(newDir, '0.meta.json'), 'utf8');
      const meta2 = await fs.readFile(path.join(newDir, '1.meta.json'), 'utf8');

      const metadata1 = JSON.parse(meta1);
      const metadata2 = JSON.parse(meta2);

      expect(metadata1.filename).toBe('hash1.png');
      expect(metadata1.mimeType).toBe('image/png');
      expect(metadata2.filename).toBe('hash2.jpg');
      expect(metadata2.mimeType).toBe('image/jpeg');

      // Verify legacy files deleted
      const legacy1Exists = await fs
        .access(path.join(mediaPath, 'hash1.png'))
        .then(() => true)
        .catch(() => false);
      const legacy2Exists = await fs
        .access(path.join(mediaPath, 'hash2.jpg'))
        .then(() => true)
        .catch(() => false);

      expect(legacy1Exists).toBe(false);
      expect(legacy2Exists).toBe(false);
    });

    it('should skip already moved files', async () => {
      // Create legacy media file AND target file (simulating already moved)
      const mediaPath = path.join(testDir, 'media');
      await fs.mkdir(mediaPath, { recursive: true });
      await fs.writeFile(path.join(mediaPath, 'hash1.png'), 'fake image data');

      const noteId = 'abc123def456ghi789jklm01';
      const newDir = path.join(
        testDir,
        'notes',
        noteId.charAt(0),
        noteId.charAt(1),
        noteId,
        'attachments'
      );
      await fs.mkdir(newDir, { recursive: true });
      await fs.writeFile(path.join(newDir, '0.png'), 'fake image data');

      // Create mapping
      const mapping: MediaHashMapping[] = [
        {
          hash: 'hash1',
          ext: 'png',
          noteId,
          ordinal: 0,
          originalFilename: 'hash1.png',
        },
      ];

      await saveMediaHashMapping(testDir, mapping);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      // Run move (should skip because target exists)
      const result = await moveMediaFiles(testDir, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.mediaFilesMoved).toBe(0);
      expect(result.mediaFilesSkipped).toBe(1);

      // Verify legacy file still exists (not deleted because target existed before move)
      const legacyExists = await fs
        .access(path.join(mediaPath, 'hash1.png'))
        .then(() => true)
        .catch(() => false);
      expect(legacyExists).toBe(true);
    });

    it('should handle missing legacy files', async () => {
      // Create mapping but no actual files
      const mapping: MediaHashMapping[] = [
        {
          hash: 'missing',
          ext: 'png',
          noteId: 'abc123def456ghi789jklm01',
          ordinal: 0,
          originalFilename: 'missing.png',
        },
      ];

      await saveMediaHashMapping(testDir, mapping);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const result = await moveMediaFiles(testDir, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.mediaFilesMoved).toBe(0);
      expect(result.mediaFilesSkipped).toBe(1);
    });

    it('should not move files in dry-run mode', async () => {
      // Create legacy media file
      const mediaPath = path.join(testDir, 'media');
      await fs.mkdir(mediaPath, { recursive: true });
      await fs.writeFile(path.join(mediaPath, 'hash1.png'), 'fake image data');

      // Create mapping
      const mapping: MediaHashMapping[] = [
        {
          hash: 'hash1',
          ext: 'png',
          noteId: 'abc123def456ghi789jklm01',
          ordinal: 0,
          originalFilename: 'hash1.png',
        },
      ];

      await saveMediaHashMapping(testDir, mapping);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const result = await moveMediaFiles(testDir, log, {
        dryRun: true,
        verbose: false,
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.mediaFilesMoved).toBe(1);

      // Verify file NOT actually moved
      const legacyExists = await fs
        .access(path.join(mediaPath, 'hash1.png'))
        .then(() => true)
        .catch(() => false);

      expect(legacyExists).toBe(true);
    });

    it('should support resume', async () => {
      // Create legacy media files
      const mediaPath = path.join(testDir, 'media');
      await fs.mkdir(mediaPath, { recursive: true });
      await fs.writeFile(path.join(mediaPath, 'hash1.png'), 'fake image data');

      // Create mapping
      const mapping: MediaHashMapping[] = [
        {
          hash: 'hash1',
          ext: 'png',
          noteId: 'abc123def456ghi789jklm01',
          ordinal: 0,
          originalFilename: 'hash1.png',
        },
      ];

      await saveMediaHashMapping(testDir, mapping);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      // First run
      const result1 = await moveMediaFiles(testDir, log, {
        dryRun: false,
        verbose: false,
      });

      expect(result1.success).toBe(true);
      expect(result1.mediaFilesMoved).toBe(1);

      // Second run (should skip via log)
      const result2 = await moveMediaFiles(testDir, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(result2.success).toBe(true);
      expect(result2.mediaFilesMoved).toBe(0);
    });

    it('should handle no media mapping', async () => {
      // No mapping file created
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const result = await moveMediaFiles(testDir, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.mediaFilesMoved).toBe(0);
    });

    it('should verify file size after copy', async () => {
      // Create legacy media file
      const mediaPath = path.join(testDir, 'media');
      await fs.mkdir(mediaPath, { recursive: true });
      const testData = Buffer.from('test data with specific size');
      await fs.writeFile(path.join(mediaPath, 'hash1.png'), testData);

      // Create mapping
      const mapping: MediaHashMapping[] = [
        {
          hash: 'hash1',
          ext: 'png',
          noteId: 'abc123def456ghi789jklm01',
          ordinal: 0,
          originalFilename: 'hash1.png',
        },
      ];

      await saveMediaHashMapping(testDir, mapping);

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const result = await moveMediaFiles(testDir, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.mediaFilesMoved).toBe(1);

      // Verify file size matches
      const noteId = 'abc123def456ghi789jklm01';
      const newDir = path.join(
        testDir,
        'notes',
        noteId.charAt(0),
        noteId.charAt(1),
        noteId,
        'attachments'
      );
      const newFile = await fs.readFile(path.join(newDir, '0.png'));

      expect(newFile.length).toBe(testData.length);
      expect(Buffer.compare(newFile, testData)).toBe(0);
    });
  });

  describe('verifyMediaFileMove', () => {
    it('should pass when all files moved correctly', async () => {
      // Create media files in new co-located location
      const noteId = 'abc123def456ghi789jklm01';
      const newDir = path.join(
        testDir,
        'notes',
        noteId.charAt(0),
        noteId.charAt(1),
        noteId,
        'attachments'
      );
      await fs.mkdir(newDir, { recursive: true });
      await fs.writeFile(path.join(newDir, '0.png'), 'fake image data');
      await fs.writeFile(
        path.join(newDir, '0.meta.json'),
        JSON.stringify({
          filename: 'hash1.png',
          mimeType: 'image/png',
          size: 16,
          created: Date.now(),
        })
      );

      // Create mapping
      const mapping: MediaHashMapping[] = [
        {
          hash: 'hash1',
          ext: 'png',
          noteId,
          ordinal: 0,
          originalFilename: 'hash1.png',
        },
      ];

      await saveMediaHashMapping(testDir, mapping);

      const verification = await verifyMediaFileMove(testDir);

      expect(verification.valid).toBe(true);
      expect(verification.errors).toHaveLength(0);
    });

    it('should detect missing moved files', async () => {
      // Create mapping but no actual files
      const mapping: MediaHashMapping[] = [
        {
          hash: 'hash1',
          ext: 'png',
          noteId: 'abc123def456ghi789jklm01',
          ordinal: 0,
          originalFilename: 'hash1.png',
        },
      ];

      await saveMediaHashMapping(testDir, mapping);

      const verification = await verifyMediaFileMove(testDir);

      expect(verification.valid).toBe(false);
      expect(verification.errors.length).toBeGreaterThan(0);
      expect(verification.errors[0]).toContain('not found in new location');
    });

    it('should warn about missing metadata files', async () => {
      // Create media files but no metadata
      const noteId = 'abc123def456ghi789jklm01';
      const newDir = path.join(
        testDir,
        'notes',
        noteId.charAt(0),
        noteId.charAt(1),
        noteId,
        'attachments'
      );
      await fs.mkdir(newDir, { recursive: true });
      await fs.writeFile(path.join(newDir, '0.png'), 'fake image data');

      // Create mapping
      const mapping: MediaHashMapping[] = [
        {
          hash: 'hash1',
          ext: 'png',
          noteId,
          ordinal: 0,
          originalFilename: 'hash1.png',
        },
      ];

      await saveMediaHashMapping(testDir, mapping);

      const verification = await verifyMediaFileMove(testDir);

      expect(verification.valid).toBe(true);
      expect(verification.warnings.length).toBeGreaterThan(0);
      expect(verification.warnings[0]).toContain('Metadata file missing');
    });
  });
});
