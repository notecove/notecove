/**
 * Tests for ReferenceSyncStateRepository, including getReferenceSyncStatesBySd
 * (gh#131 code review Finding - activity-log-consumption ADR: references had no
 * bulk sync-state lookup, so their activity-log entries looked permanently "unmet"
 * at every app startup - the same gap found and fixed for chat-channel sync state).
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import type { DatabaseAdapter } from '@notecove/shared';
import { ReferenceSyncStateRepository } from '../reference-sync-state-repository';

describe('ReferenceSyncStateRepository', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;
  let repo: ReferenceSyncStateRepository;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    repo = new ReferenceSyncStateRepository(adapter);
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('round-trips a reference sync state', async () => {
    await repo.upsertReferenceSyncState({
      referenceId: 'reference-1',
      sdId: 'sd-1',
      vectorClock: JSON.stringify({ 'desktop-1': 5 }),
      documentState: new Uint8Array([1, 2, 3]),
      updatedAt: 1,
    });

    const state = await repo.getReferenceSyncState('reference-1', 'sd-1');
    expect(state?.vectorClock).toBe(JSON.stringify({ 'desktop-1': 5 }));

    await repo.deleteReferenceSyncState('reference-1', 'sd-1');
    expect(await repo.getReferenceSyncState('reference-1', 'sd-1')).toBeNull();
  });

  it('lists all reference sync states for an SD, excluding other SDs', async () => {
    await repo.upsertReferenceSyncState({
      referenceId: 'reference-1',
      sdId: 'sd-1',
      vectorClock: JSON.stringify({ 'desktop-1': 5 }),
      documentState: new Uint8Array([1]),
      updatedAt: 1,
    });
    await repo.upsertReferenceSyncState({
      referenceId: 'reference-2',
      sdId: 'sd-1',
      vectorClock: JSON.stringify({ 'desktop-1': 9 }),
      documentState: new Uint8Array([2]),
      updatedAt: 2,
    });
    await repo.upsertReferenceSyncState({
      referenceId: 'reference-other-sd',
      sdId: 'sd-2',
      vectorClock: JSON.stringify({ 'desktop-1': 1 }),
      documentState: new Uint8Array([3]),
      updatedAt: 3,
    });

    const states = await repo.getReferenceSyncStatesBySd('sd-1');
    expect(states).toHaveLength(2);
    expect(states.map((s) => s.referenceId).sort()).toEqual(['reference-1', 'reference-2']);
  });
});
