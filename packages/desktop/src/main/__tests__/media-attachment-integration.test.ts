/**
 * Phase 10: Integration Milestone 3 - Media Attachment
 *
 * Integration tests validating media attachment system:
 * - Media stored in {SD}/media/notes/{a}/{b}/{noteId}/{ordinal}.{ext}
 * - Metadata files: {ordinal}.meta.json with original filename
 * - Activity log format: media-note|{noteId}|{ordinal}
 * - Cross-instance media sync
 * - Cross-SD media copying for note moves
 */

import { join } from 'path';
import { tmpdir } from 'os';
import { mkdir, rm, readdir, readFile, access, copyFile, writeFile } from 'fs/promises';
import { BetterSqliteAdapter } from '../database/adapter';
import { SqliteDatabase } from '../database/database';
import { MediaStorage, SyncDirectoryStructure } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../storage/node-fs-adapter';

describe('Media Attachment Integration (Phase 10)', () => {
  let testDir: string;
  let sdPath1: string;
  let sdPath2: string;
  let database1: SqliteDatabase;
  let database2: SqliteDatabase;
  let mediaStorage1: MediaStorage;
  let mediaStorage2: MediaStorage;
  const sdId = 'test-sd-123';
  const folderId = 'test-folder-456';

  // Sample image data (1x1 red PNG)
  const sampleImageData = new Uint8Array(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
      'base64'
    )
  );

  beforeEach(async () => {
    // Create unique test directory
    testDir = join(tmpdir(), `media-attachment-test-${Date.now()}-${Math.random()}`);
    await mkdir(testDir, { recursive: true });

    // Instance 1 setup
    const userDataPath1 = join(testDir, 'instance1', 'user-data');
    sdPath1 = join(testDir, 'instance1', 'sd');
    await mkdir(userDataPath1, { recursive: true });
    await mkdir(sdPath1, { recursive: true });

    const dbPath1 = join(userDataPath1, 'notecove.db');
    const adapter1 = new BetterSqliteAdapter(dbPath1);
    database1 = new SqliteDatabase(adapter1);
    await database1.initialize();

    // Create MediaStorage for instance 1
    const fs1 = new NodeFileSystemAdapter();
    const sdStructure1 = new SyncDirectoryStructure(fs1, {
      path: sdPath1,
      id: sdId,
      label: 'Test SD 1',
    });
    mediaStorage1 = new MediaStorage(fs1, sdStructure1);

    // Create SD using direct SQL
    await database1.getAdapter().exec(
      `INSERT INTO storage_dirs (id, name, path, uuid, created, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sdId, 'Test SD', sdPath1, 'test-uuid-1', Date.now(), 1]
    );

    // Create folder
    await database1.upsertFolder({
      id: folderId,
      sdId,
      name: 'Test Folder',
      parentId: null,
      order: 0,
      deleted: false,
    });

    // Instance 2 setup (for cross-instance tests)
    const userDataPath2 = join(testDir, 'instance2', 'user-data');
    sdPath2 = join(testDir, 'instance2', 'sd');
    await mkdir(userDataPath2, { recursive: true });
    await mkdir(sdPath2, { recursive: true });

    const dbPath2 = join(userDataPath2, 'notecove.db');
    const adapter2 = new BetterSqliteAdapter(dbPath2);
    database2 = new SqliteDatabase(adapter2);
    await database2.initialize();

    // Create MediaStorage for instance 2
    const fs2 = new NodeFileSystemAdapter();
    const sdStructure2 = new SyncDirectoryStructure(fs2, {
      path: sdPath2,
      id: sdId,
      label: 'Test SD 2',
    });
    mediaStorage2 = new MediaStorage(fs2, sdStructure2);

    // Create SD using direct SQL
    await database2.getAdapter().exec(
      `INSERT INTO storage_dirs (id, name, path, uuid, created, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sdId, 'Test SD', sdPath2, 'test-uuid-2', Date.now(), 1]
    );

    // Create folder
    await database2.upsertFolder({
      id: folderId,
      sdId,
      name: 'Test Folder',
      parentId: null,
      order: 0,
      deleted: false,
    });
  });

  afterEach(async () => {
    // Clean up
    try {
      await database1.close();
      await database2.close();
      await rm(testDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  describe('Phase 10.1: Test media attachment to note', () => {
    it('should save media with correct sharded path and metadata', async () => {
      // Arrange
      const noteId = 'note-abc123def456ghi789jklm01'; // 26-char Base32 ID
      const firstChar = noteId[0]!;
      const secondChar = noteId[1]!;
      const timestamp = Date.now();

      // Create note record
      await database1.getAdapter().exec(
        `INSERT INTO notes (id, sd_id, folder_id, title, content_preview, content_text,
                           created, modified, deleted, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [noteId, sdId, folderId, 'Test Note', 'Note content', 'Note content', timestamp, timestamp]
      );

      // Act - Attach media to note (Phase 8: pass attachmentId as string)
      const attachmentId = '0';
      const originalFilename = 'vacation-photo.jpg';
      await mediaStorage1.saveMedia(
        'note',
        noteId,
        sampleImageData,
        'image/png',
        originalFilename,
        attachmentId
      );

      // Assert - Verify sharded path structure
      // Phase 19.5: Co-located at {SD}/notes/{shard}/{id}/attachments/
      const expectedMediaDir = join(sdPath1, 'notes', firstChar, secondChar, noteId, 'attachments');
      const expectedMediaFile = join(expectedMediaDir, '0.png');
      const expectedMetadataFile = join(expectedMediaDir, '0.meta.json');

      // Check media file exists
      await expect(access(expectedMediaFile)).resolves.toBeUndefined();

      // Check metadata file exists and has correct content
      await expect(access(expectedMetadataFile)).resolves.toBeUndefined();
      const metadataContent = await readFile(expectedMetadataFile, 'utf-8');
      const metadata = JSON.parse(metadataContent);
      // Phase 19.5: Changed from originalFilename/createdAt to filename/created
      expect(metadata.filename).toBe(originalFilename);
      expect(metadata.mimeType).toBe('image/png');
      expect(metadata.size).toBe(sampleImageData.length);
      expect(metadata.created).toBeDefined();

      // Check media file content
      const savedMediaData = await readFile(expectedMediaFile);
      expect(new Uint8Array(savedMediaData)).toEqual(sampleImageData);
    });

    it('should create activity log entry for media attachment', async () => {
      // Arrange
      const noteId = 'note-xyz789abc123def456ghi789'; // 26-char Base32 ID
      const timestamp = Date.now();

      // Create note record
      await database1.getAdapter().exec(
        `INSERT INTO notes (id, sd_id, folder_id, title, content_preview, content_text,
                           created, modified, deleted, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [noteId, sdId, folderId, 'Test Note', 'Note content', 'Note content', timestamp, timestamp]
      );

      // Act - Attach media and write activity log (Phase 8: pass attachmentId as string)
      const attachmentId = '0';
      await mediaStorage1.saveMedia(
        'note',
        noteId,
        sampleImageData,
        'image/png',
        'photo.jpg',
        attachmentId
      );

      // Write activity log entry manually (normally done by handlers)
      const activityLogDir = join(sdPath1, 'activity');
      await mkdir(activityLogDir, { recursive: true });
      const activityLogPath = join(activityLogDir, `${Date.now()}.log`);
      await writeFile(activityLogPath, `media-note|${noteId}|${attachmentId}\n`);

      // Assert - Verify activity log entry
      const activityLogContent = await readFile(activityLogPath, 'utf-8');
      expect(activityLogContent).toBe(`media-note|${noteId}|${attachmentId}\n`);
    });

    it('should handle multiple media attachments with incremental ordinals', async () => {
      // Arrange
      const noteId = 'note-multi123456789abcdefghi'; // 26-char Base32 ID
      const timestamp = Date.now();

      // Create note record
      await database1.getAdapter().exec(
        `INSERT INTO notes (id, sd_id, folder_id, title, content_preview, content_text,
                           created, modified, deleted, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [noteId, sdId, folderId, 'Test Note', 'Note content', 'Note content', timestamp, timestamp]
      );

      // Act - Attach multiple media files (Phase 8: pass attachmentId as string)
      await mediaStorage1.saveMedia(
        'note',
        noteId,
        sampleImageData,
        'image/png',
        'photo1.jpg',
        '0'
      );
      await mediaStorage1.saveMedia(
        'note',
        noteId,
        sampleImageData,
        'image/png',
        'photo2.jpg',
        '1'
      );
      await mediaStorage1.saveMedia(
        'note',
        noteId,
        sampleImageData,
        'image/png',
        'photo3.jpg',
        '2'
      );

      // Assert - Verify all files exist
      const firstChar = noteId[0]!;
      const secondChar = noteId[1]!;
      // Phase 19.5: Co-located at {SD}/notes/{shard}/{id}/attachments/
      const expectedMediaDir = join(sdPath1, 'notes', firstChar, secondChar, noteId, 'attachments');

      await expect(access(join(expectedMediaDir, '0.png'))).resolves.toBeUndefined();
      await expect(access(join(expectedMediaDir, '0.meta.json'))).resolves.toBeUndefined();
      await expect(access(join(expectedMediaDir, '1.png'))).resolves.toBeUndefined();
      await expect(access(join(expectedMediaDir, '1.meta.json'))).resolves.toBeUndefined();
      await expect(access(join(expectedMediaDir, '2.png'))).resolves.toBeUndefined();
      await expect(access(join(expectedMediaDir, '2.meta.json'))).resolves.toBeUndefined();

      // Verify metadata has correct filenames
      const metadata0 = JSON.parse(await readFile(join(expectedMediaDir, '0.meta.json'), 'utf-8'));
      const metadata1 = JSON.parse(await readFile(join(expectedMediaDir, '1.meta.json'), 'utf-8'));
      const metadata2 = JSON.parse(await readFile(join(expectedMediaDir, '2.meta.json'), 'utf-8'));

      // Phase 19.5: Changed from originalFilename to filename
      expect(metadata0.filename).toBe('photo1.jpg');
      expect(metadata1.filename).toBe('photo2.jpg');
      expect(metadata2.filename).toBe('photo3.jpg');
    });

    it('should list all media attachments for a note', async () => {
      // Arrange
      const noteId = 'note-list123456789abcdefghij'; // 26-char Base32 ID
      const timestamp = Date.now();

      // Create note record
      await database1.getAdapter().exec(
        `INSERT INTO notes (id, sd_id, folder_id, title, content_preview, content_text,
                           created, modified, deleted, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [noteId, sdId, folderId, 'Test Note', 'Note content', 'Note content', timestamp, timestamp]
      );

      // Act - Attach media files (Phase 8: pass attachmentId as string)
      await mediaStorage1.saveMedia(
        'note',
        noteId,
        sampleImageData,
        'image/png',
        'photo1.jpg',
        '0'
      );
      await mediaStorage1.saveMedia(
        'note',
        noteId,
        sampleImageData,
        'image/jpeg',
        'photo2.jpg',
        '1'
      );

      // List media
      const mediaList = await mediaStorage1.listMedia('note', noteId);

      // Assert - Phase 8: Added attachmentId field
      expect(mediaList).toHaveLength(2);
      expect(mediaList).toContainEqual({
        attachmentId: '0',
        ordinal: 0,
        filename: '0.png',
        mimeType: 'image/png',
        size: sampleImageData.length,
        metadata: {
          filename: 'photo1.jpg',
          mimeType: 'image/png',
          size: sampleImageData.length,
          created: expect.any(Number),
        },
      });
      expect(mediaList).toContainEqual({
        attachmentId: '1',
        ordinal: 1,
        filename: '1.jpg',
        mimeType: 'image/jpeg',
        size: sampleImageData.length,
        metadata: {
          filename: 'photo2.jpg',
          mimeType: 'image/jpeg',
          size: sampleImageData.length,
          created: expect.any(Number),
        },
      });
    });
  });

  describe('Phase 10.2: Test cross-instance media sync', () => {
    it('should sync media from instance 1 to instance 2', async () => {
      // Arrange
      const noteId = 'note-sync123456789abcdefghij'; // 26-char Base32 ID
      const timestamp = Date.now();
      const firstChar = noteId[0]!;
      const secondChar = noteId[1]!;

      // Create note in instance 1
      await database1.getAdapter().exec(
        `INSERT INTO notes (id, sd_id, folder_id, title, content_preview, content_text,
                           created, modified, deleted, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [noteId, sdId, folderId, 'Test Note', 'Note content', 'Note content', timestamp, timestamp]
      );

      // Attach media in instance 1 (Phase 8: pass attachmentId as string)
      await mediaStorage1.saveMedia('note', noteId, sampleImageData, 'image/png', 'photo.jpg', '0');

      // Write activity log in instance 1
      const activityLogDir1 = join(sdPath1, 'activity');
      await mkdir(activityLogDir1, { recursive: true });
      const activityLogPath1 = join(activityLogDir1, `${timestamp}.log`);
      await writeFile(activityLogPath1, `media-note|${noteId}|0\n`);

      // Act - Simulate cloud sync by copying files from instance 1 to instance 2
      // Phase 19.5: Co-located at {SD}/notes/{shard}/{id}/attachments/
      const mediaSourceDir = join(sdPath1, 'notes', firstChar, secondChar, noteId, 'attachments');
      const mediaTargetDir = join(sdPath2, 'notes', firstChar, secondChar, noteId, 'attachments');
      await mkdir(mediaTargetDir, { recursive: true });
      await copyFile(join(mediaSourceDir, '0.png'), join(mediaTargetDir, '0.png'));
      await copyFile(join(mediaSourceDir, '0.meta.json'), join(mediaTargetDir, '0.meta.json'));

      // Copy activity log
      const activityLogDir2 = join(sdPath2, 'activity');
      await mkdir(activityLogDir2, { recursive: true });
      const activityLogPath2 = join(activityLogDir2, `${timestamp}.log`);
      await copyFile(activityLogPath1, activityLogPath2);

      // Create note in instance 2
      await database2.getAdapter().exec(
        `INSERT INTO notes (id, sd_id, folder_id, title, content_preview, content_text,
                           created, modified, deleted, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [noteId, sdId, folderId, 'Test Note', 'Note content', 'Note content', timestamp, timestamp]
      );

      // Assert - Verify instance 2 can read the media
      const mediaData = await mediaStorage2.readMedia('note', noteId, 0, 'image/png');
      expect(mediaData).toEqual(sampleImageData);

      // Verify metadata
      const metadata = await mediaStorage2.readMediaMetadata('note', noteId, 0);
      expect(metadata).not.toBeNull();
      expect(metadata!.filename).toBe('photo.jpg');
      expect(metadata!.mimeType).toBe('image/png');

      // Verify activity log
      const activityLogContent = await readFile(activityLogPath2, 'utf-8');
      expect(activityLogContent).toBe(`media-note|${noteId}|0\n`);
    });

    it('should handle sync when media directory does not exist yet', async () => {
      // Arrange
      const noteId = 'note-nosync123456789abcdefgh'; // 26-char Base32 ID

      // Act & Assert - Reading non-existent media should return null
      const mediaData = await mediaStorage2.readMedia('note', noteId, 0, 'image/png');
      expect(mediaData).toBeNull();
    });
  });

  describe('Phase 10.3: Test media copying for cross-SD note move', () => {
    it('should copy media files when moving note to different SD', async () => {
      // Arrange
      const noteId = 'note-move123456789abcdefghij'; // 26-char Base32 ID
      const timestamp = Date.now();
      const firstChar = noteId[0]!;
      const secondChar = noteId[1]!;

      // Create note in SD1
      await database1.getAdapter().exec(
        `INSERT INTO notes (id, sd_id, folder_id, title, content_preview, content_text,
                           created, modified, deleted, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [noteId, sdId, folderId, 'Test Note', 'Note content', 'Note content', timestamp, timestamp]
      );

      // Attach media to note in SD1 (Phase 8: pass attachmentId as string)
      await mediaStorage1.saveMedia(
        'note',
        noteId,
        sampleImageData,
        'image/png',
        'photo1.jpg',
        '0'
      );
      await mediaStorage1.saveMedia(
        'note',
        noteId,
        sampleImageData,
        'image/jpeg',
        'photo2.jpg',
        '1'
      );

      // Act - Move note to SD2 (copy media files)
      // Phase 19.5: Co-located at {SD}/notes/{shard}/{id}/attachments/
      const sourceMediaDir = join(sdPath1, 'notes', firstChar, secondChar, noteId, 'attachments');
      const targetMediaDir = join(sdPath2, 'notes', firstChar, secondChar, noteId, 'attachments');
      await mkdir(targetMediaDir, { recursive: true });

      // Copy all media files and metadata
      const files = await readdir(sourceMediaDir);
      for (const file of files) {
        await copyFile(join(sourceMediaDir, file), join(targetMediaDir, file));
      }

      // Update note record in SD2
      await database2.getAdapter().exec(
        `INSERT INTO notes (id, sd_id, folder_id, title, content_preview, content_text,
                           created, modified, deleted, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [noteId, sdId, folderId, 'Test Note', 'Note content', 'Note content', timestamp, timestamp]
      );

      // Assert - Verify media exists in SD2
      await expect(access(join(targetMediaDir, '0.png'))).resolves.toBeUndefined();
      await expect(access(join(targetMediaDir, '0.meta.json'))).resolves.toBeUndefined();
      await expect(access(join(targetMediaDir, '1.jpg'))).resolves.toBeUndefined();
      await expect(access(join(targetMediaDir, '1.meta.json'))).resolves.toBeUndefined();

      // Verify media can be read from SD2
      const mediaData0 = await mediaStorage2.readMedia('note', noteId, 0, 'image/png');
      const mediaData1 = await mediaStorage2.readMedia('note', noteId, 1, 'image/jpeg');
      expect(mediaData0).toEqual(sampleImageData);
      expect(mediaData1).toEqual(sampleImageData);

      // Verify metadata preserved
      const metadata0 = await mediaStorage2.readMediaMetadata('note', noteId, 0);
      const metadata1 = await mediaStorage2.readMediaMetadata('note', noteId, 1);
      expect(metadata0).not.toBeNull();
      expect(metadata1).not.toBeNull();
      expect(metadata0!.filename).toBe('photo1.jpg');
      expect(metadata1!.filename).toBe('photo2.jpg');
    });

    it('should preserve ordinals when copying media', async () => {
      // Arrange
      const noteId = 'note-ordinal123456789abcdefg'; // 26-char Base32 ID
      const timestamp = Date.now();

      // Create note in SD1
      await database1.getAdapter().exec(
        `INSERT INTO notes (id, sd_id, folder_id, title, content_preview, content_text,
                           created, modified, deleted, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
        [noteId, sdId, folderId, 'Test Note', 'Note content', 'Note content', timestamp, timestamp]
      );

      // Attach media with specific attachment IDs (Phase 8: pass as strings)
      await mediaStorage1.saveMedia(
        'note',
        noteId,
        sampleImageData,
        'image/png',
        'photo0.jpg',
        '0'
      );
      await mediaStorage1.saveMedia(
        'note',
        noteId,
        sampleImageData,
        'image/png',
        'photo5.jpg',
        '5'
      );
      await mediaStorage1.saveMedia(
        'note',
        noteId,
        sampleImageData,
        'image/png',
        'photo10.jpg',
        '10'
      );

      // Act - Copy to SD2
      const firstChar = noteId[0]!;
      const secondChar = noteId[1]!;
      // Phase 19.5: Co-located at {SD}/notes/{shard}/{id}/attachments/
      const sourceMediaDir = join(sdPath1, 'notes', firstChar, secondChar, noteId, 'attachments');
      const targetMediaDir = join(sdPath2, 'notes', firstChar, secondChar, noteId, 'attachments');
      await mkdir(targetMediaDir, { recursive: true });

      const files = await readdir(sourceMediaDir);
      for (const file of files) {
        await copyFile(join(sourceMediaDir, file), join(targetMediaDir, file));
      }

      // Assert - Verify ordinals preserved
      await expect(access(join(targetMediaDir, '0.png'))).resolves.toBeUndefined();
      await expect(access(join(targetMediaDir, '5.png'))).resolves.toBeUndefined();
      await expect(access(join(targetMediaDir, '10.png'))).resolves.toBeUndefined();

      // Verify no extra ordinals created
      const targetFiles = await readdir(targetMediaDir);
      expect(targetFiles.sort()).toEqual([
        '0.meta.json',
        '0.png',
        '10.meta.json',
        '10.png',
        '5.meta.json',
        '5.png',
      ]);
    });
  });
});
