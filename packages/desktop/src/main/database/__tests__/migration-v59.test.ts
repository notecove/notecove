/**
 * Migration v58 -> v59 Tests
 *
 * Widens pending_item_sync.item_type's CHECK constraint to allow 'chat-channel'
 * (gh#131). ActivitySync tracks in-flight chat-channel catchup via this table the
 * same way it tracks notes/tasks/etc, but inserting a 'chat-channel' row failed
 * with a CHECK constraint violation until this migration ran.
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v58 -> v59', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    await adapter.exec(
      `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'Test SD', 1000, 0)`
    );
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version 59', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(59);
  });

  it('allows chatChannel as a pending_item_sync item_type', async () => {
    await adapter.exec(
      `INSERT INTO pending_item_sync
         (sd_id, item_id, item_type, source_instance_id, expected_sequence, first_seen_ts)
       VALUES ('sd-1', 'channel-1', 'chat-channel', 'instance-a', 1, 1000)`
    );

    const row = await adapter.get<{ item_type: string }>(
      `SELECT item_type FROM pending_item_sync WHERE item_id = 'channel-1'`
    );
    expect(row?.item_type).toBe('chat-channel');
  });

  it('still rejects an unrecognized item_type', async () => {
    await expect(
      adapter.exec(
        `INSERT INTO pending_item_sync
           (sd_id, item_id, item_type, source_instance_id, expected_sequence, first_seen_ts)
         VALUES ('sd-1', 'bogus-1', 'bogus-type', 'instance-a', 1, 1000)`
      )
    ).rejects.toThrow();
  });

  it('preserves existing pending_item_sync rows when migrating from v58', async () => {
    await adapter.exec(
      `INSERT INTO pending_item_sync
         (sd_id, item_id, item_type, source_instance_id, expected_sequence,
          expected_profile_seq, first_seen_ts, last_attempt_ts, attempt_count)
       VALUES ('sd-1', 'note-1', 'note', 'instance-a', 3, 'seq-abc', 1000, 2000, 2)`
    );

    // Simulate a v58 database: rebuild the table with the pre-migration CHECK
    // constraint (no 'chat-channel'), then roll schema_version back to 58.
    await adapter.exec('ALTER TABLE pending_item_sync RENAME TO pending_item_sync_v58');
    await adapter.exec(`
      CREATE TABLE pending_item_sync (
        sd_id               TEXT NOT NULL,
        item_id             TEXT NOT NULL,
        item_type           TEXT NOT NULL
                              CHECK (item_type IN
                                ('note','task','folder','project','virtual-folder','reference')),
        source_instance_id  TEXT NOT NULL,
        expected_sequence   INTEGER NOT NULL,
        expected_profile_seq TEXT NOT NULL DEFAULT '',
        first_seen_ts       INTEGER NOT NULL,
        last_attempt_ts     INTEGER,
        attempt_count       INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (sd_id, item_id, source_instance_id)
      )
    `);
    await adapter.exec('INSERT INTO pending_item_sync SELECT * FROM pending_item_sync_v58');
    await adapter.exec('DROP TABLE pending_item_sync_v58');
    await adapter.exec('DELETE FROM schema_version WHERE version > 58');

    await ctx.db.close();
    const { BetterSqliteAdapter } = await import('../adapter');
    const { SqliteDatabase } = await import('../database');
    const reopenedAdapter = new BetterSqliteAdapter(ctx.dbPath);
    ctx.db = new SqliteDatabase(reopenedAdapter);
    await ctx.db.initialize();
    adapter = ctx.db.getAdapter();

    expect(await ctx.db.getCurrentVersion()).toBe(SCHEMA_VERSION);

    const row = await adapter.get<{
      item_type: string;
      expected_sequence: number;
      expected_profile_seq: string;
      attempt_count: number;
    }>(
      `SELECT item_type, expected_sequence, expected_profile_seq, attempt_count
       FROM pending_item_sync WHERE item_id = 'note-1'`
    );
    expect(row).toEqual({
      item_type: 'note',
      expected_sequence: 3,
      expected_profile_seq: 'seq-abc',
      attempt_count: 2,
    });

    // and the new item_type is now accepted post-migration
    await adapter.exec(
      `INSERT INTO pending_item_sync
         (sd_id, item_id, item_type, source_instance_id, expected_sequence, first_seen_ts)
       VALUES ('sd-1', 'channel-1', 'chat-channel', 'instance-a', 1, 1000)`
    );
    const channelRow = await adapter.get<{ item_type: string }>(
      `SELECT item_type FROM pending_item_sync WHERE item_id = 'channel-1'`
    );
    expect(channelRow?.item_type).toBe('chat-channel');
  });
});
