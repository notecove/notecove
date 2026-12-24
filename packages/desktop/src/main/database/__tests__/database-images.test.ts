/**
 * Database Image Cache Tests
 *
 * Tests for image cache operations.
 * Extracted from database.test.ts for modularity.
 */

import {
  createTestDatabase,
  cleanupTestDatabase,
  createTestImage,
  type TestDatabaseContext,
  type EntityId,
} from './test-utils';

describe('SqliteDatabase Image Cache', () => {
  let ctx: TestDatabaseContext;

  beforeEach(async () => {
    ctx = await createTestDatabase();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  describe('Image Cache Operations', () => {
    const testSdId = 'test-sd-for-images';

    beforeEach(async () => {
      // Create a storage directory for foreign key constraints
      await ctx.db.createStorageDir(testSdId, 'Test SD', '/tmp/test-sd');
    });

    it('should insert and retrieve an image', async () => {
      const image = createTestImage({
        id: 'img-001' as EntityId,
        sdId: testSdId,
        filename: 'img-001.png',
        mimeType: 'image/png',
        width: 1920,
        height: 1080,
        size: 1024000,
      });

      await ctx.db.upsertImage(image);
      const retrieved = await ctx.db.getImage('img-001' as EntityId);

      expect(retrieved).not.toBeNull();
      expect(retrieved?.id).toBe('img-001');
      expect(retrieved?.filename).toBe('img-001.png');
      expect(retrieved?.mimeType).toBe('image/png');
      expect(retrieved?.width).toBe(1920);
      expect(retrieved?.height).toBe(1080);
    });

    it('should handle null dimensions', async () => {
      const image = createTestImage({
        id: 'img-002' as EntityId,
        sdId: testSdId,
        filename: 'img-002.jpg',
        mimeType: 'image/jpeg',
        width: null,
        height: null,
        size: 512000,
      });

      await ctx.db.upsertImage(image);
      const retrieved = await ctx.db.getImage('img-002' as EntityId);

      expect(retrieved?.width).toBeNull();
      expect(retrieved?.height).toBeNull();
    });

    it('should update existing image on upsert', async () => {
      const image = createTestImage({
        id: 'img-003' as EntityId,
        sdId: testSdId,
        filename: 'img-003.png',
        width: 800,
        height: 600,
        size: 100000,
      });

      await ctx.db.upsertImage(image);

      // Update with new dimensions
      const updated = {
        ...image,
        width: 1600,
        height: 1200,
        size: 200000,
      };

      await ctx.db.upsertImage(updated);
      const retrieved = await ctx.db.getImage('img-003' as EntityId);

      expect(retrieved?.width).toBe(1600);
      expect(retrieved?.height).toBe(1200);
    });

    it('should get all images by SD', async () => {
      const images = [
        createTestImage({
          id: 'img-a' as EntityId,
          sdId: testSdId,
          filename: 'img-a.png',
          created: Date.now() - 2000,
        }),
        createTestImage({
          id: 'img-b' as EntityId,
          sdId: testSdId,
          filename: 'img-b.jpg',
          mimeType: 'image/jpeg',
          created: Date.now() - 1000,
        }),
        createTestImage({
          id: 'img-c' as EntityId,
          sdId: testSdId,
          filename: 'img-c.gif',
          mimeType: 'image/gif',
          created: Date.now(),
        }),
      ];

      for (const img of images) {
        await ctx.db.upsertImage(img);
      }

      const retrieved = await ctx.db.getImagesBySd(testSdId);
      expect(retrieved).toHaveLength(3);
      // Should be ordered by created DESC (newest first)
      expect(retrieved[0]?.id).toBe('img-c');
      expect(retrieved[1]?.id).toBe('img-b');
      expect(retrieved[2]?.id).toBe('img-a');
    });

    it('should delete an image', async () => {
      const image = createTestImage({
        id: 'img-delete' as EntityId,
        sdId: testSdId,
        filename: 'img-delete.png',
      });

      await ctx.db.upsertImage(image);
      expect(await ctx.db.getImage('img-delete' as EntityId)).not.toBeNull();

      await ctx.db.deleteImage('img-delete' as EntityId);
      expect(await ctx.db.getImage('img-delete' as EntityId)).toBeNull();
    });

    it('should check if image exists', async () => {
      const image = createTestImage({
        id: 'img-exists' as EntityId,
        sdId: testSdId,
        filename: 'img-exists.png',
      });

      expect(await ctx.db.imageExists('img-exists' as EntityId)).toBe(false);

      await ctx.db.upsertImage(image);
      expect(await ctx.db.imageExists('img-exists' as EntityId)).toBe(true);

      await ctx.db.deleteImage('img-exists' as EntityId);
      expect(await ctx.db.imageExists('img-exists' as EntityId)).toBe(false);
    });

    it('should get image storage size', async () => {
      const images = [
        createTestImage({
          id: 'img-size-1' as EntityId,
          sdId: testSdId,
          filename: 'img-size-1.png',
          size: 1000,
        }),
        createTestImage({
          id: 'img-size-2' as EntityId,
          sdId: testSdId,
          filename: 'img-size-2.png',
          size: 2000,
        }),
        createTestImage({
          id: 'img-size-3' as EntityId,
          sdId: testSdId,
          filename: 'img-size-3.png',
          size: 3000,
        }),
      ];

      for (const img of images) {
        await ctx.db.upsertImage(img);
      }

      const totalSize = await ctx.db.getImageStorageSize(testSdId);
      expect(totalSize).toBe(6000); // 1000 + 2000 + 3000
    });

    it('should get image count', async () => {
      expect(await ctx.db.getImageCount(testSdId)).toBe(0);

      const images = [
        createTestImage({
          id: 'img-count-1' as EntityId,
          sdId: testSdId,
          filename: 'img-count-1.png',
        }),
        createTestImage({
          id: 'img-count-2' as EntityId,
          sdId: testSdId,
          filename: 'img-count-2.png',
        }),
      ];

      for (const img of images) {
        await ctx.db.upsertImage(img);
      }

      expect(await ctx.db.getImageCount(testSdId)).toBe(2);
    });

    it('should return 0 for storage size of SD with no images', async () => {
      const size = await ctx.db.getImageStorageSize('empty-sd');
      expect(size).toBe(0);
    });

    it('should return null for non-existent image', async () => {
      const image = await ctx.db.getImage('non-existent' as EntityId);
      expect(image).toBeNull();
    });
  });
});
