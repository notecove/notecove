import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';
import { EventLogRepository } from '../event-log-repository';
import type { NotecoveEvent } from '../../events/event-types';

function event(overrides: Partial<NotecoveEvent> = {}): NotecoveEvent {
  return {
    id: `evt-${Math.random().toString(36).slice(2, 10)}`,
    type: 'task.created',
    timestamp: new Date().toISOString(),
    source: 'local',
    item: { type: 'task', id: 'task-1' },
    payload: {},
    ...overrides,
  };
}

describe('EventLogRepository', () => {
  let db: SqliteDatabase;
  let adapter: BetterSqliteAdapter;
  let dbPath: string;
  let repo: EventLogRepository;

  beforeEach(async () => {
    dbPath = join(tmpdir(), `test-event-log-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();
    repo = new EventLogRepository(adapter);
  });

  afterEach(async () => {
    await adapter.close();
    await rm(dbPath, { force: true });
  });

  describe('insert', () => {
    it('persists an event and returns it on query', async () => {
      const evt = event({ seq: 1, type: 'task.created' });
      await repo.insert(evt);

      const rows = await repo.query({});
      expect(rows).toHaveLength(1);
      expect(rows[0]?.id).toBe(evt.id);
      expect(rows[0]?.type).toBe('task.created');
      expect(rows[0]?.source).toBe('local');
      expect(rows[0]?.item).toEqual({ type: 'task', id: 'task-1' });
      expect(rows[0]?.payload).toEqual({});
    });

    it('preserves payload JSON round-trip', async () => {
      const payload = { title: 'Hello', tags: ['a', 'b'], nested: { n: 1 } };
      await repo.insert(event({ payload }));

      const rows = await repo.query({});
      expect(rows[0]?.payload).toEqual(payload);
    });

    it('preserves optional item.slug', async () => {
      await repo.insert(event({ item: { type: 'task', id: 'task-1', slug: 'proj-abc' } }));

      const rows = await repo.query({});
      expect(rows[0]?.item.slug).toBe('proj-abc');
    });

    it('is idempotent on duplicate id (INSERT OR IGNORE)', async () => {
      const evt = event({ id: 'dup-1' });
      await repo.insert(evt);
      await repo.insert(evt);

      const rows = await repo.query({});
      expect(rows).toHaveLength(1);
    });
  });

  describe('query filters', () => {
    beforeEach(async () => {
      const base = Date.parse('2026-04-10T00:00:00Z');
      await repo.insert(
        event({
          id: 'e1',
          type: 'task.created',
          timestamp: new Date(base).toISOString(),
          source: 'local',
          item: { type: 'task', id: 't1' },
        })
      );
      await repo.insert(
        event({
          id: 'e2',
          type: 'task.modified',
          timestamp: new Date(base + 60_000).toISOString(),
          source: 'local',
          item: { type: 'task', id: 't1' },
        })
      );
      await repo.insert(
        event({
          id: 'e3',
          type: 'note.created',
          timestamp: new Date(base + 120_000).toISOString(),
          source: 'sync',
          item: { type: 'note', id: 'n1' },
        })
      );
      await repo.insert(
        event({
          id: 'e4',
          type: 'note.modified',
          timestamp: new Date(base + 180_000).toISOString(),
          source: 'sync',
          item: { type: 'note', id: 'n2' },
        })
      );
    });

    it('returns newest first by default', async () => {
      const rows = await repo.query({});
      expect(rows.map((r) => r.id)).toEqual(['e4', 'e3', 'e2', 'e1']);
    });

    it('filters by exact type', async () => {
      const rows = await repo.query({ type: 'task.modified' });
      expect(rows.map((r) => r.id)).toEqual(['e2']);
    });

    it('filters by domain pattern (task.*)', async () => {
      const rows = await repo.query({ typePattern: 'task.*' });
      expect(rows.map((r) => r.id).sort()).toEqual(['e1', 'e2']);
    });

    it('filters by item (type + id)', async () => {
      const rows = await repo.query({ itemType: 'task', itemId: 't1' });
      expect(rows.map((r) => r.id).sort()).toEqual(['e1', 'e2']);
    });

    it('filters by source', async () => {
      const rows = await repo.query({ source: 'sync' });
      expect(rows.map((r) => r.id).sort()).toEqual(['e3', 'e4']);
    });

    it('filters by since/until time range', async () => {
      const base = Date.parse('2026-04-10T00:00:00Z');
      const rows = await repo.query({
        since: base + 30_000,
        until: base + 150_000,
      });
      expect(rows.map((r) => r.id).sort()).toEqual(['e2', 'e3']);
    });

    it('applies limit', async () => {
      const rows = await repo.query({ limit: 2 });
      expect(rows).toHaveLength(2);
      expect(rows.map((r) => r.id)).toEqual(['e4', 'e3']);
    });

    it('applies offset for pagination', async () => {
      const rows = await repo.query({ limit: 2, offset: 2 });
      expect(rows.map((r) => r.id)).toEqual(['e2', 'e1']);
    });
  });

  describe('purgeBefore', () => {
    it('deletes rows older than cutoff and reports count', async () => {
      const base = Date.parse('2026-04-01T00:00:00Z');
      await repo.insert(event({ id: 'old-1', timestamp: new Date(base).toISOString() }));
      await repo.insert(event({ id: 'old-2', timestamp: new Date(base + 60_000).toISOString() }));
      await repo.insert(
        event({ id: 'new-1', timestamp: new Date(base + 5 * 86_400_000).toISOString() })
      );

      const result = await repo.purgeBefore(base + 86_400_000);
      expect(result.deleted).toBe(2);

      const remaining = await repo.query({});
      expect(remaining.map((r) => r.id)).toEqual(['new-1']);
    });

    it('returns 0 when nothing to purge', async () => {
      const result = await repo.purgeBefore(0);
      expect(result.deleted).toBe(0);
    });
  });

  describe('getStats', () => {
    it('returns counts and time bounds', async () => {
      const base = Date.parse('2026-04-10T00:00:00Z');
      await repo.insert(
        event({ id: 'e1', type: 'task.created', timestamp: new Date(base).toISOString() })
      );
      await repo.insert(
        event({
          id: 'e2',
          type: 'task.created',
          timestamp: new Date(base + 60_000).toISOString(),
        })
      );
      await repo.insert(
        event({
          id: 'e3',
          type: 'note.modified',
          timestamp: new Date(base + 120_000).toISOString(),
        })
      );

      const stats = await repo.getStats();
      expect(stats.totalCount).toBe(3);
      expect(stats.byType['task.created']).toBe(2);
      expect(stats.byType['note.modified']).toBe(1);
      expect(stats.oldestTimestampMs).toBe(base);
      expect(stats.newestTimestampMs).toBe(base + 120_000);
    });

    it('returns empty stats for empty log', async () => {
      const stats = await repo.getStats();
      expect(stats.totalCount).toBe(0);
      expect(stats.byType).toEqual({});
      expect(stats.oldestTimestampMs).toBeNull();
      expect(stats.newestTimestampMs).toBeNull();
    });
  });
});
