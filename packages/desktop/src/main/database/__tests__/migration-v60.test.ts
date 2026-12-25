/**
 * Migration v59 -> v60 Tests
 *
 * Adds chat_messages.embedded_links (JSON array of EmbeddedLink, stamped at
 * send time) and the local-only chat_message_delivery_cache table, for
 * chat delivery gating (gh#131 Phase 3).
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v59 -> v60', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    await adapter.exec(
      `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'Test SD', 1000, 0)`
    );
    await adapter.exec(
      `INSERT INTO chat_channels (id, sd_id, name, participants_json, pinned_link_id, deleted, purged, created, modified)
       VALUES ('channel-1', 'sd-1', 'general', '[]', NULL, 0, 0, 1000, 1000)`
    );
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version 60', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(60);
  });

  it('allows inserting and reading chat_messages.embedded_links', async () => {
    await adapter.exec(
      `INSERT INTO chat_messages
         (id, channel_id, author_id, author_name, author_handle, content, content_json,
          created, modified, deleted, embedded_links)
       VALUES ('message-1', 'channel-1', 'user-1', 'Alice', '@alice', '', '{}', 1000, 1000, 0, ?)`,
      [JSON.stringify([{ itemType: 'task', itemId: 'task-1', vectorClock: { 'desktop-1': 2 } }])]
    );

    const row = await adapter.get<{ embedded_links: string | null }>(
      `SELECT embedded_links FROM chat_messages WHERE id = 'message-1'`
    );
    expect(row?.embedded_links).toBe(
      JSON.stringify([{ itemType: 'task', itemId: 'task-1', vectorClock: { 'desktop-1': 2 } }])
    );
  });

  it('defaults embedded_links to NULL for rows that do not set it', async () => {
    await adapter.exec(
      `INSERT INTO chat_messages
         (id, channel_id, author_id, author_name, author_handle, content, content_json,
          created, modified, deleted)
       VALUES ('message-2', 'channel-1', 'user-1', 'Alice', '@alice', '', '{}', 1000, 1000, 0)`
    );

    const row = await adapter.get<{ embedded_links: string | null }>(
      `SELECT embedded_links FROM chat_messages WHERE id = 'message-2'`
    );
    expect(row?.embedded_links).toBeNull();
  });

  it('creates the chat_message_delivery_cache table with message_id as primary key', async () => {
    await adapter.exec(
      `INSERT INTO chat_messages
         (id, channel_id, author_id, author_name, author_handle, content, content_json,
          created, modified, deleted)
       VALUES ('message-3', 'channel-1', 'user-1', 'Alice', '@alice', '', '{}', 1000, 1000, 0)`
    );

    await adapter.exec(
      `INSERT INTO chat_message_delivery_cache (message_id, delivered_at) VALUES ('message-3', 2000)`
    );

    const row = await adapter.get<{ message_id: string; delivered_at: number }>(
      `SELECT message_id, delivered_at FROM chat_message_delivery_cache WHERE message_id = 'message-3'`
    );
    expect(row).toEqual({ message_id: 'message-3', delivered_at: 2000 });
  });

  it('cascade-deletes chat_message_delivery_cache rows when their message is deleted', async () => {
    await adapter.exec(
      `INSERT INTO chat_messages
         (id, channel_id, author_id, author_name, author_handle, content, content_json,
          created, modified, deleted)
       VALUES ('message-4', 'channel-1', 'user-1', 'Alice', '@alice', '', '{}', 1000, 1000, 0)`
    );
    await adapter.exec(
      `INSERT INTO chat_message_delivery_cache (message_id, delivered_at) VALUES ('message-4', 2000)`
    );

    await adapter.exec(`DELETE FROM chat_messages WHERE id = 'message-4'`);

    const row = await adapter.get<{ message_id: string }>(
      `SELECT message_id FROM chat_message_delivery_cache WHERE message_id = 'message-4'`
    );
    expect(row).toBeNull();
  });

  it('preserves existing chat_messages rows when migrating from v59', async () => {
    await adapter.exec(
      `INSERT INTO chat_messages
         (id, channel_id, author_id, author_name, author_handle, content, content_json,
          created, modified, deleted)
       VALUES ('message-5', 'channel-1', 'user-1', 'Alice', '@alice', 'hello', NULL, 1000, 1000, 0)`
    );

    // Simulate a v59 database: drop the new column/table and roll schema_version back to 59.
    await adapter.exec('ALTER TABLE chat_messages RENAME TO chat_messages_v59');
    await adapter.exec(`
      CREATE TABLE chat_messages (
        id              TEXT PRIMARY KEY,
        channel_id      TEXT NOT NULL,
        author_id       TEXT NOT NULL,
        author_name     TEXT NOT NULL,
        author_handle   TEXT NOT NULL,
        content         TEXT NOT NULL,
        content_json    TEXT,
        created         INTEGER NOT NULL,
        modified        INTEGER NOT NULL,
        edited_at       INTEGER,
        deleted         INTEGER NOT NULL DEFAULT 0,
        deleted_at      INTEGER,
        FOREIGN KEY (channel_id) REFERENCES chat_channels(id) ON DELETE CASCADE
      )
    `);
    await adapter.exec(
      `INSERT INTO chat_messages (id, channel_id, author_id, author_name, author_handle, content,
         content_json, created, modified, edited_at, deleted, deleted_at)
       SELECT id, channel_id, author_id, author_name, author_handle, content,
         content_json, created, modified, edited_at, deleted, deleted_at
       FROM chat_messages_v59`
    );
    await adapter.exec('DROP TABLE chat_messages_v59');
    await adapter.exec('DROP TABLE IF EXISTS chat_message_delivery_cache');
    await adapter.exec('DELETE FROM schema_version WHERE version > 59');

    await ctx.db.close();
    const { BetterSqliteAdapter } = await import('../adapter');
    const { SqliteDatabase } = await import('../database');
    const reopenedAdapter = new BetterSqliteAdapter(ctx.dbPath);
    ctx.db = new SqliteDatabase(reopenedAdapter);
    await ctx.db.initialize();
    adapter = ctx.db.getAdapter();

    expect(await ctx.db.getCurrentVersion()).toBe(SCHEMA_VERSION);

    const row = await adapter.get<{ content: string; embedded_links: string | null }>(
      `SELECT content, embedded_links FROM chat_messages WHERE id = 'message-5'`
    );
    expect(row).toEqual({ content: 'hello', embedded_links: null });

    // and the new table is now present post-migration
    await adapter.exec(
      `INSERT INTO chat_message_delivery_cache (message_id, delivered_at) VALUES ('message-5', 3000)`
    );
    const cacheRow = await adapter.get<{ message_id: string }>(
      `SELECT message_id FROM chat_message_delivery_cache WHERE message_id = 'message-5'`
    );
    expect(cacheRow?.message_id).toBe('message-5');
  });
});
