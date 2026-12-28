/**
 * Migration v60 -> v61 -> v62 Tests
 *
 * v61 adds the local-only chat_channel_read_state table (per-device unread
 * tracking for chat channels, gh#131). v62 adds chat_channels.description
 * (user-settable channel description, gh#131).
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v60 -> v61 -> v62', () => {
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

  it('should have schema version 62', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(62);
  });

  it('creates the chat_channel_read_state table keyed by channel_id', async () => {
    await adapter.exec(
      `INSERT INTO chat_channel_read_state (channel_id, last_read_created, last_read_message_id)
       VALUES ('channel-1', 5000, 'message-1')`
    );

    const row = await adapter.get<{
      channel_id: string;
      last_read_created: number;
      last_read_message_id: string | null;
    }>(
      `SELECT channel_id, last_read_created, last_read_message_id FROM chat_channel_read_state WHERE channel_id = 'channel-1'`
    );
    expect(row).toEqual({
      channel_id: 'channel-1',
      last_read_created: 5000,
      last_read_message_id: 'message-1',
    });
  });

  it('defaults last_read_created to 0 when not provided', async () => {
    await adapter.exec(`INSERT INTO chat_channel_read_state (channel_id) VALUES ('channel-1')`);

    const row = await adapter.get<{ last_read_created: number }>(
      `SELECT last_read_created FROM chat_channel_read_state WHERE channel_id = 'channel-1'`
    );
    expect(row?.last_read_created).toBe(0);
  });

  it('cascade-deletes chat_channel_read_state rows when their channel is deleted', async () => {
    await adapter.exec(
      `INSERT INTO chat_channel_read_state (channel_id, last_read_created) VALUES ('channel-1', 5000)`
    );

    await adapter.exec(`DELETE FROM chat_channels WHERE id = 'channel-1'`);

    const row = await adapter.get<{ channel_id: string }>(
      `SELECT channel_id FROM chat_channel_read_state WHERE channel_id = 'channel-1'`
    );
    expect(row).toBeNull();
  });

  it('allows setting and reading chat_channels.description', async () => {
    await adapter.exec(
      `UPDATE chat_channels SET description = 'Where we talk' WHERE id = 'channel-1'`
    );

    const row = await adapter.get<{ description: string | null }>(
      `SELECT description FROM chat_channels WHERE id = 'channel-1'`
    );
    expect(row?.description).toBe('Where we talk');
  });

  it('defaults chat_channels.description to NULL for existing rows', async () => {
    const row = await adapter.get<{ description: string | null }>(
      `SELECT description FROM chat_channels WHERE id = 'channel-1'`
    );
    expect(row?.description).toBeNull();
  });

  it('preserves existing chat_channels and chat_messages rows when migrating from v60', async () => {
    await adapter.exec(
      `INSERT INTO chat_messages
         (id, channel_id, author_id, author_name, author_handle, content, content_json,
          created, modified, deleted)
       VALUES ('message-1', 'channel-1', 'user-1', 'Alice', '@alice', 'hello', NULL, 1000, 1000, 0)`
    );

    // Simulate a v60 database: v61/v62 are purely additive (a new standalone
    // table and a nullable column), so unlike v59's CHECK-constraint rebuild,
    // rolling back doesn't require recreating chat_channels/chat_messages -
    // just undo the two additions and roll schema_version back to 60.
    await adapter.exec('DROP TABLE IF EXISTS chat_channel_read_state');
    await adapter.exec('ALTER TABLE chat_channels DROP COLUMN description');
    await adapter.exec('DELETE FROM schema_version WHERE version > 60');

    await ctx.db.close();
    const { BetterSqliteAdapter } = await import('../adapter');
    const { SqliteDatabase } = await import('../database');
    const reopenedAdapter = new BetterSqliteAdapter(ctx.dbPath);
    ctx.db = new SqliteDatabase(reopenedAdapter);
    await ctx.db.initialize();
    adapter = ctx.db.getAdapter();

    expect(await ctx.db.getCurrentVersion()).toBe(SCHEMA_VERSION);

    const channelRow = await adapter.get<{ name: string; description: string | null }>(
      `SELECT name, description FROM chat_channels WHERE id = 'channel-1'`
    );
    expect(channelRow).toEqual({ name: 'general', description: null });

    const messageRow = await adapter.get<{ content: string }>(
      `SELECT content FROM chat_messages WHERE id = 'message-1'`
    );
    expect(messageRow?.content).toBe('hello');

    // and the new read-state table is now present post-migration
    await adapter.exec(
      `INSERT INTO chat_channel_read_state (channel_id, last_read_created) VALUES ('channel-1', 9000)`
    );
    const readStateRow = await adapter.get<{ channel_id: string }>(
      `SELECT channel_id FROM chat_channel_read_state WHERE channel_id = 'channel-1'`
    );
    expect(readStateRow?.channel_id).toBe('channel-1');
  });
});
