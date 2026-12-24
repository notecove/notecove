import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { TrustedPeersRepository } from '../trusted-peers-repository';
import type { DatabaseAdapter } from '@notecove/shared';

describe('TrustedPeersRepository', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;
  let repo: TrustedPeersRepository;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    repo = new TrustedPeersRepository(adapter);
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  const makePeer = (
    overrides: Partial<{
      instanceId: string;
      deviceName: string;
      sharedSdKeys: string[];
      approvedAt: number;
    }> = {}
  ) => ({
    instanceId: 'inst-abc',
    deviceName: 'MacBook Pro',
    sharedSdKeys: ['sd-key-1', 'sd-key-2'],
    approvedAt: 1700000000000,
    ...overrides,
  });

  describe('add', () => {
    it('inserts a trusted peer and can find it by instanceId', async () => {
      await repo.add(makePeer());
      const found = await repo.findByInstanceId('inst-abc');
      expect(found).not.toBeNull();
      expect(found!.instanceId).toBe('inst-abc');
      expect(found!.deviceName).toBe('MacBook Pro');
      expect(found!.sharedSdKeys).toEqual(['sd-key-1', 'sd-key-2']);
      expect(found!.approvedAt).toBe(1700000000000);
    });

    it('stores multiple peers independently', async () => {
      await repo.add(makePeer({ instanceId: 'inst-1', deviceName: 'Device 1' }));
      await repo.add(makePeer({ instanceId: 'inst-2', deviceName: 'Device 2' }));
      const found1 = await repo.findByInstanceId('inst-1');
      const found2 = await repo.findByInstanceId('inst-2');
      expect(found1!.deviceName).toBe('Device 1');
      expect(found2!.deviceName).toBe('Device 2');
    });

    it('updates existing peer on re-add (upsert semantics)', async () => {
      await repo.add(makePeer({ deviceName: 'Old Name', sharedSdKeys: ['sd-1'] }));
      await repo.add(makePeer({ deviceName: 'New Name', sharedSdKeys: ['sd-1', 'sd-2'] }));
      const found = await repo.findByInstanceId('inst-abc');
      expect(found!.deviceName).toBe('New Name');
      expect(found!.sharedSdKeys).toEqual(['sd-1', 'sd-2']);
    });

    it('correctly round-trips an empty sharedSdKeys array', async () => {
      await repo.add(makePeer({ sharedSdKeys: [] }));
      const found = await repo.findByInstanceId('inst-abc');
      expect(found!.sharedSdKeys).toEqual([]);
    });
  });

  describe('findByInstanceId', () => {
    it('returns null when no peer exists with that instanceId', async () => {
      const found = await repo.findByInstanceId('nonexistent');
      expect(found).toBeNull();
    });

    it('returns null for a different instanceId', async () => {
      await repo.add(makePeer({ instanceId: 'inst-other' }));
      const found = await repo.findByInstanceId('inst-abc');
      expect(found).toBeNull();
    });
  });

  describe('listAll', () => {
    it('returns empty array when no peers exist', async () => {
      const peers = await repo.listAll();
      expect(peers).toEqual([]);
    });

    it('returns all inserted peers', async () => {
      await repo.add(makePeer({ instanceId: 'inst-1' }));
      await repo.add(makePeer({ instanceId: 'inst-2' }));
      await repo.add(makePeer({ instanceId: 'inst-3' }));
      const peers = await repo.listAll();
      expect(peers).toHaveLength(3);
      const ids = peers.map((p) => p.instanceId).sort();
      expect(ids).toEqual(['inst-1', 'inst-2', 'inst-3']);
    });
  });

  describe('remove', () => {
    it('removes a peer by instanceId', async () => {
      await repo.add(makePeer());
      await repo.remove('inst-abc');
      const found = await repo.findByInstanceId('inst-abc');
      expect(found).toBeNull();
    });

    it('is a no-op when peer does not exist', async () => {
      await expect(repo.remove('nonexistent')).resolves.not.toThrow();
    });

    it('does not remove other peers', async () => {
      await repo.add(makePeer({ instanceId: 'inst-1' }));
      await repo.add(makePeer({ instanceId: 'inst-2' }));
      await repo.remove('inst-1');
      const found = await repo.findByInstanceId('inst-2');
      expect(found).not.toBeNull();
    });
  });
});
