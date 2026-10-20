import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { PendingSdDeletionsRepository } from '../pending-sd-deletions-repository';
import type { DatabaseAdapter } from '@notecove/shared';

describe('PendingSdDeletionsRepository', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;
  let repo: PendingSdDeletionsRepository;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    repo = new PendingSdDeletionsRepository(adapter);
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  const makeEntry = (
    overrides: Partial<{
      sdId: string;
      path: string;
      name: string;
      wasEncrypted: boolean;
      newSdId: string;
      recordedAt: number;
    }> = {}
  ) => ({
    sdId: 'sd-old-abc',
    path: '/Users/test/NoteCove Data',
    name: 'My Storage',
    wasEncrypted: false,
    newSdId: 'sd-new-xyz',
    recordedAt: 1700000000000,
    ...overrides,
  });

  describe('record', () => {
    it('inserts an entry and can find it by sdId', async () => {
      await repo.record(makeEntry());
      const found = await repo.findBySdId('sd-old-abc');
      expect(found).not.toBeNull();
      expect(found!.sdId).toBe('sd-old-abc');
      expect(found!.path).toBe('/Users/test/NoteCove Data');
      expect(found!.name).toBe('My Storage');
      expect(found!.wasEncrypted).toBe(false);
      expect(found!.newSdId).toBe('sd-new-xyz');
      expect(found!.recordedAt).toBe(1700000000000);
    });

    it('stores wasEncrypted=true correctly (decrypt direction)', async () => {
      await repo.record(makeEntry({ sdId: 'sd-old-enc', wasEncrypted: true }));
      const found = await repo.findBySdId('sd-old-enc');
      expect(found!.wasEncrypted).toBe(true);
    });

    it('stores multiple entries independently', async () => {
      await repo.record(makeEntry({ sdId: 'sd-1', name: 'First' }));
      await repo.record(makeEntry({ sdId: 'sd-2', name: 'Second' }));
      const found1 = await repo.findBySdId('sd-1');
      const found2 = await repo.findBySdId('sd-2');
      expect(found1!.name).toBe('First');
      expect(found2!.name).toBe('Second');
    });

    it('updates an existing entry on re-record for the same sdId (upsert semantics)', async () => {
      await repo.record(makeEntry({ path: '/old/path' }));
      await repo.record(makeEntry({ path: '/new/path' }));
      const found = await repo.findBySdId('sd-old-abc');
      expect(found!.path).toBe('/new/path');
      const all = await repo.listAll();
      expect(all).toHaveLength(1);
    });
  });

  describe('findBySdId', () => {
    it('returns null when no entry exists for that sdId', async () => {
      const found = await repo.findBySdId('nonexistent');
      expect(found).toBeNull();
    });

    it('returns null for a different sdId', async () => {
      await repo.record(makeEntry({ sdId: 'sd-other' }));
      const found = await repo.findBySdId('sd-old-abc');
      expect(found).toBeNull();
    });
  });

  describe('listAll', () => {
    it('returns empty array when no entries exist', async () => {
      const all = await repo.listAll();
      expect(all).toEqual([]);
    });

    it('returns all recorded entries', async () => {
      await repo.record(makeEntry({ sdId: 'sd-1' }));
      await repo.record(makeEntry({ sdId: 'sd-2' }));
      await repo.record(makeEntry({ sdId: 'sd-3' }));
      const all = await repo.listAll();
      expect(all).toHaveLength(3);
      const ids = all.map((e) => e.sdId).sort();
      expect(ids).toEqual(['sd-1', 'sd-2', 'sd-3']);
    });

    it('orders entries oldest-first by recordedAt', async () => {
      await repo.record(makeEntry({ sdId: 'sd-newer', recordedAt: 2000 }));
      await repo.record(makeEntry({ sdId: 'sd-older', recordedAt: 1000 }));
      const all = await repo.listAll();
      expect(all.map((e) => e.sdId)).toEqual(['sd-older', 'sd-newer']);
    });
  });

  describe('remove', () => {
    it('removes an entry by sdId', async () => {
      await repo.record(makeEntry());
      await repo.remove('sd-old-abc');
      const found = await repo.findBySdId('sd-old-abc');
      expect(found).toBeNull();
    });

    it('is a no-op when entry does not exist', async () => {
      await expect(repo.remove('nonexistent')).resolves.not.toThrow();
    });

    it('does not remove other entries', async () => {
      await repo.record(makeEntry({ sdId: 'sd-1' }));
      await repo.record(makeEntry({ sdId: 'sd-2' }));
      await repo.remove('sd-1');
      const found = await repo.findBySdId('sd-2');
      expect(found).not.toBeNull();
    });
  });
});
