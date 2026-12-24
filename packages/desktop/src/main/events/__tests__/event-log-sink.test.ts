/**
 * EventLogSink unit tests (TDD)
 *
 * Verifies that a sink subscribed to an EventBus:
 *   - Persists events whose type is in the PERSISTED_EVENT_TYPES allowlist
 *   - Skips disallowed event types (smart_folder.*, sync.completed)
 *   - Does not prevent other subscribers from receiving events when repo throws
 *   - Copies the `source` field through to the repo
 *   - Passes the payload through (the repo handles JSON serialization)
 */

import { EventBus } from '../event-bus';
import type { NotecoveEvent } from '../event-types';
import { EventLogSink, PERSISTED_EVENT_TYPES } from '../event-log-sink';

type RepoLike = { insert: jest.Mock };

function makeEvent(type: string, overrides: Partial<NotecoveEvent> = {}): NotecoveEvent {
  return {
    id: `evt-${type}`,
    type,
    timestamp: '2026-04-16T00:00:00.000Z',
    source: 'local',
    item: { type: 'task', id: 'task-1' },
    payload: { foo: 'bar' },
    ...overrides,
  };
}

function makeRepo(): RepoLike {
  return { insert: jest.fn().mockResolvedValue(undefined) };
}

describe('EventLogSink', () => {
  describe('PERSISTED_EVENT_TYPES allowlist', () => {
    it('includes core note/task/folder/project events', () => {
      const expected = [
        'note.created',
        'note.modified',
        'note.deleted',
        'note.opened',
        'task.created',
        'task.modified',
        'task.deleted',
        'task.state_changed',
        'task.opened',
        'folder.updated',
        'project.created',
        'project.modified',
        'project.deleted',
        'comment.thread_added',
        'comment.reply_added',
        'comment.thread_updated',
        'storage_dir.updated',
      ];
      for (const t of expected) {
        expect(PERSISTED_EVENT_TYPES.has(t)).toBe(true);
      }
    });

    it('excludes smart_folder.* and sync.completed', () => {
      expect(PERSISTED_EVENT_TYPES.has('smart_folder.created')).toBe(false);
      expect(PERSISTED_EVENT_TYPES.has('smart_folder.modified')).toBe(false);
      expect(PERSISTED_EVENT_TYPES.has('smart_folder.deleted')).toBe(false);
      expect(PERSISTED_EVENT_TYPES.has('sync.completed')).toBe(false);
    });
  });

  describe('subscribe', () => {
    it('persists an allowed event when emitted on the bus', async () => {
      const bus = new EventBus();
      const repo = makeRepo();
      const sink = new EventLogSink(repo as never);
      sink.subscribe(bus);

      const evt = makeEvent('task.created');
      bus.emit(evt);

      // allow any microtasks (async insert) to flush
      await Promise.resolve();

      expect(repo.insert).toHaveBeenCalledTimes(1);
      const stored = repo.insert.mock.calls[0]![0] as NotecoveEvent;
      expect(stored.id).toBe(evt.id);
      expect(stored.type).toBe('task.created');
      expect(stored.source).toBe('local');
      expect(stored.payload).toEqual({ foo: 'bar' });
      expect(stored.item).toEqual({ type: 'task', id: 'task-1' });
    });

    it('skips events not on the allowlist (smart_folder.*)', async () => {
      const bus = new EventBus();
      const repo = makeRepo();
      new EventLogSink(repo as never).subscribe(bus);

      bus.emit(makeEvent('smart_folder.created', { item: { type: 'smart_folder', id: 'sf-1' } }));
      bus.emit(makeEvent('smart_folder.modified', { item: { type: 'smart_folder', id: 'sf-1' } }));
      bus.emit(makeEvent('smart_folder.deleted', { item: { type: 'smart_folder', id: 'sf-1' } }));

      await Promise.resolve();
      expect(repo.insert).not.toHaveBeenCalled();
    });

    it('skips sync.completed events', async () => {
      const bus = new EventBus();
      const repo = makeRepo();
      new EventLogSink(repo as never).subscribe(bus);

      bus.emit(makeEvent('sync.completed'));

      await Promise.resolve();
      expect(repo.insert).not.toHaveBeenCalled();
    });

    it('copies the source field through for sync-originated events', async () => {
      const bus = new EventBus();
      const repo = makeRepo();
      new EventLogSink(repo as never).subscribe(bus);

      bus.emit(
        makeEvent('folder.updated', { source: 'sync', item: { type: 'folder', id: 'f-1' } })
      );

      await Promise.resolve();
      expect(repo.insert).toHaveBeenCalledTimes(1);
      const stored = repo.insert.mock.calls[0]![0] as NotecoveEvent;
      expect(stored.source).toBe('sync');
    });

    it('does not prevent other subscribers from receiving events when repo throws', async () => {
      const bus = new EventBus();
      const repo: RepoLike = { insert: jest.fn().mockRejectedValue(new Error('db fail')) };
      new EventLogSink(repo as never).subscribe(bus);

      const other = jest.fn();
      bus.on('task.*', other);

      bus.emit(makeEvent('task.created'));
      await Promise.resolve();
      await Promise.resolve();

      expect(other).toHaveBeenCalledTimes(1);
      expect(repo.insert).toHaveBeenCalledTimes(1);
    });

    it('returns an unsubscribe function that stops persisting', async () => {
      const bus = new EventBus();
      const repo = makeRepo();
      const unsubscribe = new EventLogSink(repo as never).subscribe(bus);

      bus.emit(makeEvent('task.created'));
      await Promise.resolve();
      expect(repo.insert).toHaveBeenCalledTimes(1);

      unsubscribe();
      bus.emit(makeEvent('task.modified'));
      await Promise.resolve();
      expect(repo.insert).toHaveBeenCalledTimes(1);
    });
  });
});
