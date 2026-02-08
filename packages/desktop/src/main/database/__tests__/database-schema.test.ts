/**
 * Database Schema Tests
 *
 * Tests for schema initialization, migrations, and version handling.
 * Extracted from database.test.ts for modularity.
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';

describe('SqliteDatabase - Schema', () => {
  let ctx: TestDatabaseContext;

  beforeEach(async () => {
    ctx = await createTestDatabase();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  describe('Schema initialization', () => {
    it('should initialize database schema', async () => {
      const version = await ctx.db.getCurrentVersion();
      expect(version).toBeGreaterThanOrEqual(18); // At least version 18 (emoji support)
    });

    it('should create all required tables', async () => {
      // Try to query each table to verify it exists
      await expect(ctx.db.getActiveNotes()).resolves.toEqual([]);
      await expect(ctx.db.getFoldersBySd('test-sd')).resolves.toEqual([]);
      await expect(ctx.db.getAllTags()).resolves.toEqual([]);
      await expect(ctx.db.getAllState()).resolves.toEqual([]);
      await expect(ctx.db.getAllUsers()).resolves.toEqual([]);
    });
  });

  describe('Schema Version', () => {
    it('should track schema version correctly', async () => {
      const version = await ctx.db.getCurrentVersion();
      expect(typeof version).toBe('number');
      expect(version).toBeGreaterThan(0);
    });
  });

  describe('Transactions', () => {
    it('should commit transaction on success', async () => {
      await ctx.db.transaction(async () => {
        await ctx.db.upsertNote({
          id: 'tx-note-1' as any,
          title: 'Transaction Test',
          sdId: 'sd-1',
          folderId: null,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Test',
          contentText: 'Test content',
        });
      });

      const note = await ctx.db.getNote('tx-note-1' as any);
      expect(note).toBeDefined();
      expect(note!.title).toBe('Transaction Test');
    });

    it('should rollback transaction on error', async () => {
      await expect(
        ctx.db.transaction(async () => {
          await ctx.db.upsertNote({
            id: 'tx-note-2' as any,
            title: 'Should Rollback',
            sdId: 'sd-1',
            folderId: null,
            created: Date.now(),
            modified: Date.now(),
            deleted: false,
            pinned: false,
            contentPreview: 'Test',
            contentText: 'Test content',
          });
          throw new Error('Simulated error');
        })
      ).rejects.toThrow('Simulated error');

      const note = await ctx.db.getNote('tx-note-2' as any);
      expect(note).toBeNull();
    });
  });
});
