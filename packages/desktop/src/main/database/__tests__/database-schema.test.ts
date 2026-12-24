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

  describe('chat channel tables (v58)', () => {
    const chatTables = [
      'chat_channel_sync_state',
      'chat_channels',
      'chat_messages',
      'chat_message_replies',
      'chat_message_reactions',
    ];

    it('creates chat_channels with the expected columns on a fresh database', async () => {
      const columns = await ctx.db
        .getAdapter()
        .all<{ name: string }>("PRAGMA table_info('chat_channels')");

      expect(columns.map((c) => c.name)).toEqual(
        expect.arrayContaining([
          'id',
          'sd_id',
          'name',
          'participants_json',
          'pinned_link_id',
          'deleted',
          'purged',
          'created',
          'modified',
        ])
      );
    });

    it('creates chat_messages with the expected columns on a fresh database', async () => {
      const columns = await ctx.db
        .getAdapter()
        .all<{ name: string }>("PRAGMA table_info('chat_messages')");

      expect(columns.map((c) => c.name)).toEqual(
        expect.arrayContaining([
          'id',
          'channel_id',
          'author_id',
          'author_name',
          'author_handle',
          'content',
          'content_json',
          'created',
          'modified',
          'edited_at',
          'deleted',
          'deleted_at',
        ])
      );
    });

    it('creates chat_message_replies with the expected columns on a fresh database', async () => {
      const columns = await ctx.db
        .getAdapter()
        .all<{ name: string }>("PRAGMA table_info('chat_message_replies')");

      expect(columns.map((c) => c.name)).toEqual(
        expect.arrayContaining([
          'id',
          'message_id',
          'author_id',
          'author_name',
          'author_handle',
          'content',
          'content_json',
          'created',
          'modified',
        ])
      );
    });

    it('creates chat_message_reactions with the expected columns on a fresh database', async () => {
      const columns = await ctx.db
        .getAdapter()
        .all<{ name: string }>("PRAGMA table_info('chat_message_reactions')");

      expect(columns.map((c) => c.name)).toEqual(
        expect.arrayContaining([
          'id',
          'target_type',
          'target_id',
          'emoji',
          'author_id',
          'author_name',
          'created',
        ])
      );
    });

    it('creates chat_channel_sync_state with the expected columns on a fresh database', async () => {
      const columns = await ctx.db
        .getAdapter()
        .all<{ name: string }>("PRAGMA table_info('chat_channel_sync_state')");

      expect(columns.map((c) => c.name)).toEqual(
        expect.arrayContaining([
          'channel_id',
          'sd_id',
          'vector_clock',
          'document_state',
          'updated_at',
        ])
      );
    });

    it('adds the chat channel tables to a database recorded at v57, which predates them', async () => {
      const adapter = ctx.db.getAdapter();
      for (const table of chatTables) {
        await adapter.exec(`DROP TABLE ${table}`);
      }
      await adapter.exec('DELETE FROM schema_version WHERE version = 58');
      await ctx.db.close();

      const reopened = new SqliteDatabase(new BetterSqliteAdapter(ctx.dbPath));
      await reopened.initialize();
      ctx = { db: reopened, dbPath: ctx.dbPath };

      for (const table of chatTables) {
        const columns = await reopened
          .getAdapter()
          .all<{ name: string }>(`PRAGMA table_info('${table}')`);
        expect(columns.length).toBeGreaterThan(0);
      }

      const version = await reopened.getCurrentVersion();
      expect(version).toBeGreaterThanOrEqual(58);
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
