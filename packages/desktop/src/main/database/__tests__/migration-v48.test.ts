/**
 * Migration v47 -> v48 Tests
 *
 * Tests that:
 * - peer_pending_updates table is created with correct columns and types
 * - correct indexes are created (by_item and by_sender)
 * - schema version is bumped to 48
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v47 -> v48', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version 48', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(48);
  });

  describe('peer_pending_updates table', () => {
    it('should exist', async () => {
      const table = await adapter.get<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type='table' AND name='peer_pending_updates'`
      );
      expect(table).not.toBeNull();
    });

    it('should have all required columns with correct types', async () => {
      const columns = await adapter.all<{
        name: string;
        type: string;
        notnull: number;
        pk: number;
      }>("PRAGMA table_info('peer_pending_updates')");

      const byName = Object.fromEntries(columns.map((c) => [c.name, c]));

      expect(byName['id']).toBeDefined();
      expect(byName['id']!.type).toBe('TEXT');
      expect(byName['id']!.pk).toBe(1);

      expect(byName['item_id']).toBeDefined();
      expect(byName['item_id']!.type).toBe('TEXT');
      expect(byName['item_id']!.notnull).toBe(1);

      expect(byName['item_type']).toBeDefined();
      expect(byName['item_type']!.type).toBe('TEXT');
      expect(byName['item_type']!.notnull).toBe(1);

      expect(byName['sender_instance_id']).toBeDefined();
      expect(byName['sender_instance_id']!.type).toBe('TEXT');
      expect(byName['sender_instance_id']!.notnull).toBe(1);

      expect(byName['sender_sequence']).toBeDefined();
      expect(byName['sender_sequence']!.type).toBe('INTEGER');
      expect(byName['sender_sequence']!.notnull).toBe(1);

      expect(byName['update_data']).toBeDefined();
      expect(byName['update_data']!.type).toBe('BLOB');
      expect(byName['update_data']!.notnull).toBe(1);

      expect(byName['received_at']).toBeDefined();
      expect(byName['received_at']!.type).toBe('INTEGER');
      expect(byName['received_at']!.notnull).toBe(1);
    });

    it('should have peer_pending_updates_by_item index', async () => {
      const index = await adapter.get<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type='index' AND name='peer_pending_updates_by_item'`
      );
      expect(index).not.toBeNull();
    });

    it('should have peer_pending_updates_by_sender index', async () => {
      const index = await adapter.get<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type='index' AND name='peer_pending_updates_by_sender'`
      );
      expect(index).not.toBeNull();
    });

    it('should allow inserting and querying rows', async () => {
      await adapter.exec(
        `INSERT INTO peer_pending_updates
           (id, item_id, item_type, sender_instance_id, sender_sequence, update_data, received_at)
         VALUES ('row1', 'note-abc', 'note', 'inst-xyz', 5, X'deadbeef', 1000000)`
      );
      const row = await adapter.get<{
        id: string;
        item_id: string;
        item_type: string;
        sender_instance_id: string;
        sender_sequence: number;
        received_at: number;
      }>(`SELECT id, item_id, item_type, sender_instance_id, sender_sequence, received_at
          FROM peer_pending_updates WHERE id = 'row1'`);
      expect(row).not.toBeNull();
      expect(row!.id).toBe('row1');
      expect(row!.item_id).toBe('note-abc');
      expect(row!.item_type).toBe('note');
      expect(row!.sender_instance_id).toBe('inst-xyz');
      expect(row!.sender_sequence).toBe(5);
      expect(row!.received_at).toBe(1000000);
    });
  });
});
