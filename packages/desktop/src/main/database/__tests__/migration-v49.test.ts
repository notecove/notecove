/**
 * Migration v48 -> v49 Tests
 *
 * Tests that:
 * - trusted_peers table is created with correct columns and types
 * - schema version is bumped to 49
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v48 -> v49', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version 49', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(49);
  });

  describe('trusted_peers table', () => {
    it('should exist', async () => {
      const table = await adapter.get<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type='table' AND name='trusted_peers'`
      );
      expect(table).not.toBeNull();
    });

    it('should have all required columns with correct types', async () => {
      const columns = await adapter.all<{
        name: string;
        type: string;
        notnull: number;
        pk: number;
      }>("PRAGMA table_info('trusted_peers')");

      const byName = Object.fromEntries(columns.map((c) => [c.name, c]));

      expect(byName['instance_id']).toBeDefined();
      expect(byName['instance_id']!.type).toBe('TEXT');
      expect(byName['instance_id']!.pk).toBe(1);

      expect(byName['device_name']).toBeDefined();
      expect(byName['device_name']!.type).toBe('TEXT');
      expect(byName['device_name']!.notnull).toBe(1);

      expect(byName['shared_sd_keys']).toBeDefined();
      expect(byName['shared_sd_keys']!.type).toBe('TEXT');
      expect(byName['shared_sd_keys']!.notnull).toBe(1);

      expect(byName['approved_at']).toBeDefined();
      expect(byName['approved_at']!.type).toBe('INTEGER');
      expect(byName['approved_at']!.notnull).toBe(1);
    });

    it('should allow inserting and querying rows', async () => {
      await adapter.exec(
        `INSERT INTO trusted_peers (instance_id, device_name, shared_sd_keys, approved_at)
         VALUES ('inst-abc', 'iPhone', '["sd-key-1"]', 1700000000000)`
      );
      const row = await adapter.get<{
        instance_id: string;
        device_name: string;
        shared_sd_keys: string;
        approved_at: number;
      }>(`SELECT * FROM trusted_peers WHERE instance_id = 'inst-abc'`);
      expect(row).not.toBeNull();
      expect(row!.instance_id).toBe('inst-abc');
      expect(row!.device_name).toBe('iPhone');
      expect(JSON.parse(row!.shared_sd_keys)).toEqual(['sd-key-1']);
      expect(row!.approved_at).toBe(1700000000000);
    });
  });
});
