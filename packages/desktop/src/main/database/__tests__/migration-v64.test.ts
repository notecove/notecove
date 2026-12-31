/**
 * Migration v63 -> v64 Tests
 *
 * v64 adds a composite index on chat_messages(channel_id, created, id), so
 * the keyset-pagination query in getMessagesForChannel can be satisfied by
 * an index scan instead of a full table scan + sort (gh#131 code review
 * Finding #8).
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v63 -> v64', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version 64', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(64);
  });

  it('creates a composite index on chat_messages(channel_id, created, id)', async () => {
    const row = await adapter.get<{ sql: string }>(
      `SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'chat_messages' AND name = 'idx_chat_messages_channel_created_id'`
    );
    expect(row?.sql).toContain('chat_messages');
    expect(row?.sql).toContain('channel_id');
    expect(row?.sql).toContain('created');
  });
});
