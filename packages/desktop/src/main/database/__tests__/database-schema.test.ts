/**
 * Database Schema Tests
 *
 * Tests for schema initialization, migrations, and version handling.
 * Extracted from database.test.ts for modularity.
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';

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

  describe('Schema repair', () => {
    it('adds storage_dirs encryption columns to a database whose recorded version already says 52', async () => {
      // Another branch can use the same version number for a different migration, so a
      // profile opened by it is at v52 without our columns and the v52 migration never runs.
      const adapter = ctx.db.getAdapter();
      await adapter.exec('ALTER TABLE storage_dirs DROP COLUMN encrypted');
      await adapter.exec('ALTER TABLE storage_dirs DROP COLUMN key_id');
      await ctx.db.close();

      const reopened = new SqliteDatabase(new BetterSqliteAdapter(ctx.dbPath));
      await reopened.initialize();
      ctx = { db: reopened, dbPath: ctx.dbPath };

      const columns = await reopened
        .getAdapter()
        .all<{ name: string }>("PRAGMA table_info('storage_dirs')");
      expect(columns.map((c) => c.name)).toEqual(expect.arrayContaining(['encrypted', 'key_id']));
    });
  });

  describe('notification_rules table (v56)', () => {
    it('creates notification_rules with the expected columns on a fresh database', async () => {
      const columns = await ctx.db
        .getAdapter()
        .all<{ name: string }>("PRAGMA table_info('notification_rules')");

      expect(columns.map((c) => c.name)).toEqual(
        expect.arrayContaining([
          'id',
          'project_id',
          'name',
          'from_filter_json',
          'to_filter_json',
          'notify_on_catchup',
          'enabled',
          'created_at',
          'updated_at',
        ])
      );
    });

    it('adds notification_rules to a database recorded at v55, which predates it', async () => {
      const adapter = ctx.db.getAdapter();
      await adapter.exec('DROP TABLE notification_rules');
      await adapter.exec('DELETE FROM schema_version WHERE version = 56');
      await ctx.db.close();

      const reopened = new SqliteDatabase(new BetterSqliteAdapter(ctx.dbPath));
      await reopened.initialize();
      ctx = { db: reopened, dbPath: ctx.dbPath };

      const columns = await reopened
        .getAdapter()
        .all<{ name: string }>("PRAGMA table_info('notification_rules')");
      expect(columns.map((c) => c.name)).toEqual(expect.arrayContaining(['id', 'project_id']));

      const version = await reopened.getCurrentVersion();
      expect(version).toBeGreaterThanOrEqual(56);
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
