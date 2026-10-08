/**
 * Migration v51 -> v52 Tests
 *
 * Tests that storage_dirs gains `encrypted` (default 0) and `key_id` (nullable),
 * that StorageDirRepository exposes them, and the schema version is bumped to 52.
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';
import { StorageDirRepository } from '../storage-dir-repository';

describe('Migration v51 -> v52', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version 52', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(52);
  });

  it('adds encrypted and key_id columns to storage_dirs', async () => {
    const cols = await adapter.all<{ name: string; dflt_value: string | null }>(
      `PRAGMA table_info(storage_dirs)`
    );
    const names = cols.map((c) => c.name);
    expect(names).toContain('encrypted');
    expect(names).toContain('key_id');
    expect(cols.find((c) => c.name === 'encrypted')?.dflt_value).toBe('0');
  });

  it('defaults existing rows to unencrypted', async () => {
    await adapter.exec(
      `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'SD', 1000, 0)`
    );
    const repo = new StorageDirRepository(adapter);
    const sd = await repo.getStorageDir('sd-1');
    expect(sd?.encrypted).toBe(false);
    expect(sd?.keyId).toBeNull();
  });

  it('setStorageDirEncryption round-trips encrypted and keyId', async () => {
    await adapter.exec(
      `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'SD', 1000, 0)`
    );
    const repo = new StorageDirRepository(adapter);
    await repo.setStorageDirEncryption('sd-1', true, 'KEYID123');
    expect(await repo.getStorageDir('sd-1')).toMatchObject({ encrypted: true, keyId: 'KEYID123' });

    await repo.setStorageDirEncryption('sd-1', false, null);
    expect(await repo.getStorageDir('sd-1')).toMatchObject({ encrypted: false, keyId: null });
  });
});
