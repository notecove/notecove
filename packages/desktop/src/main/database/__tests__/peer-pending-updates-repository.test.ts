/**
 * PeerPendingUpdatesRepository Tests
 *
 * Tests for the peer_pending_updates holding area used by MPC-received CRDT updates.
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import {
  PeerPendingUpdatesRepository,
  type PeerPendingUpdateItemType,
} from '../peer-pending-updates-repository';
import type { DatabaseAdapter } from '@notecove/shared';

describe('PeerPendingUpdatesRepository', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;
  let repo: PeerPendingUpdatesRepository;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    repo = new PeerPendingUpdatesRepository(adapter);
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  const makeRow = (
    overrides: Partial<{
      id: string;
      itemId: string;
      itemType: PeerPendingUpdateItemType;
      senderInstanceId: string;
      senderSequence: number;
      updateData: Uint8Array;
      receivedAt: number;
    }> = {}
  ) => ({
    id: 'row1',
    itemId: 'note-abc',
    itemType: 'note' as const,
    senderInstanceId: 'inst-xyz',
    senderSequence: 5,
    updateData: new Uint8Array([1, 2, 3, 4]),
    receivedAt: 1000000,
    ...overrides,
  });

  describe('insert', () => {
    it('should insert a row and retrieve it by item', async () => {
      await repo.insert(makeRow());
      const rows = await repo.getByItem('note-abc', 'note');
      expect(rows).toHaveLength(1);
      expect(rows[0]!.id).toBe('row1');
      expect(rows[0]!.senderInstanceId).toBe('inst-xyz');
      expect(rows[0]!.senderSequence).toBe(5);
    });

    it('should store and return update_data bytes correctly', async () => {
      const data = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
      await repo.insert(makeRow({ id: 'row2', updateData: data }));
      const rows = await repo.getByItem('note-abc', 'note');
      const row = rows.find((r) => r.id === 'row2');
      expect(row).toBeDefined();
      expect(row!.updateData).toEqual(data);
    });

    it('should support all five item types', async () => {
      for (const itemType of ['note', 'task', 'folder', 'project', 'chat_channel'] as const) {
        await repo.insert(makeRow({ id: `row-${itemType}`, itemId: `item-${itemType}`, itemType }));
        const rows = await repo.getByItem(`item-${itemType}`, itemType);
        expect(rows).toHaveLength(1);
        expect(rows[0]!.itemType).toBe(itemType);
      }
    });

    it('should allow multiple rows for the same item from different senders', async () => {
      await repo.insert(makeRow({ id: 'r1', senderInstanceId: 'inst-a', senderSequence: 1 }));
      await repo.insert(makeRow({ id: 'r2', senderInstanceId: 'inst-b', senderSequence: 1 }));
      const rows = await repo.getByItem('note-abc', 'note');
      expect(rows).toHaveLength(2);
    });
  });

  describe('getByItem', () => {
    it('should return empty array when no rows exist for item', async () => {
      const rows = await repo.getByItem('nonexistent', 'note');
      expect(rows).toHaveLength(0);
    });

    it('should not return rows for a different item', async () => {
      await repo.insert(makeRow({ itemId: 'note-other' }));
      const rows = await repo.getByItem('note-abc', 'note');
      expect(rows).toHaveLength(0);
    });

    it('should not return rows for a different item_type', async () => {
      await repo.insert(makeRow({ itemId: 'shared-id', itemType: 'note' }));
      const rows = await repo.getByItem('shared-id', 'task');
      expect(rows).toHaveLength(0);
    });
  });

  describe('deleteUpToSequence', () => {
    beforeEach(async () => {
      // Rows: seq 1, 3, 5, 7 from inst-a; seq 2, 4 from inst-b
      for (const seq of [1, 3, 5, 7]) {
        await repo.insert(
          makeRow({
            id: `a-${seq}`,
            senderInstanceId: 'inst-a',
            senderSequence: seq,
          })
        );
      }
      for (const seq of [2, 4]) {
        await repo.insert(
          makeRow({
            id: `b-${seq}`,
            senderInstanceId: 'inst-b',
            senderSequence: seq,
          })
        );
      }
    });

    it('should delete rows with sender_sequence <= threshold for matching instance+item', async () => {
      await repo.deleteUpToSequence('note-abc', 'note', 'inst-a', 3);
      const rows = await repo.getByItem('note-abc', 'note');
      const instARows = rows.filter((r) => r.senderInstanceId === 'inst-a');
      expect(instARows.map((r) => r.senderSequence).sort()).toEqual([5, 7]);
    });

    it('should not delete rows from a different sender', async () => {
      await repo.deleteUpToSequence('note-abc', 'note', 'inst-a', 10);
      const rows = await repo.getByItem('note-abc', 'note');
      const instBRows = rows.filter((r) => r.senderInstanceId === 'inst-b');
      expect(instBRows).toHaveLength(2);
    });

    it('should not delete rows for a different item', async () => {
      await repo.insert(
        makeRow({
          id: 'other-1',
          itemId: 'note-other',
          senderInstanceId: 'inst-a',
          senderSequence: 1,
        })
      );
      await repo.deleteUpToSequence('note-abc', 'note', 'inst-a', 10);
      const otherRows = await repo.getByItem('note-other', 'note');
      expect(otherRows).toHaveLength(1);
    });

    it('should be a no-op when threshold is below all sequences', async () => {
      await repo.deleteUpToSequence('note-abc', 'note', 'inst-a', 0);
      const rows = await repo.getByItem('note-abc', 'note');
      const instARows = rows.filter((r) => r.senderInstanceId === 'inst-a');
      expect(instARows).toHaveLength(4);
    });

    it('should delete all rows when threshold exceeds all sequences', async () => {
      await repo.deleteUpToSequence('note-abc', 'note', 'inst-a', 100);
      const rows = await repo.getByItem('note-abc', 'note');
      const instARows = rows.filter((r) => r.senderInstanceId === 'inst-a');
      expect(instARows).toHaveLength(0);
    });
  });

  describe('getAllPendingGroups', () => {
    it('returns empty array when table is empty', async () => {
      const groups = await repo.getAllPendingGroups();
      expect(groups).toHaveLength(0);
    });

    it('returns one group per distinct (itemId, itemType, senderInstanceId)', async () => {
      // Two rows for the same group
      await repo.insert(makeRow({ id: 'r1', senderSequence: 1 }));
      await repo.insert(makeRow({ id: 'r2', senderSequence: 2 }));
      // A different group (different sender)
      await repo.insert(makeRow({ id: 'r3', senderInstanceId: 'inst-other', senderSequence: 1 }));

      const groups = await repo.getAllPendingGroups();
      expect(groups).toHaveLength(2);
      const senders = groups.map((g) => g.senderInstanceId).sort();
      expect(senders).toEqual(['inst-other', 'inst-xyz']);
    });

    it('groups across different item types', async () => {
      await repo.insert(makeRow({ id: 'n1', itemType: 'note', itemId: 'item-1' }));
      await repo.insert(makeRow({ id: 't1', itemType: 'task', itemId: 'item-1' }));

      const groups = await repo.getAllPendingGroups();
      expect(groups).toHaveLength(2);
      const types = groups.map((g) => g.itemType).sort();
      expect(types).toEqual(['note', 'task']);
    });

    it('returns correct fields on each group', async () => {
      await repo.insert(makeRow());

      const groups = await repo.getAllPendingGroups();
      expect(groups).toHaveLength(1);
      expect(groups[0]).toMatchObject({
        itemId: 'note-abc',
        itemType: 'note',
        senderInstanceId: 'inst-xyz',
      });
    });
  });
});
