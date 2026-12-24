/**
 * EventBus unit tests
 *
 * Tests typed emission, pattern matching (exact, wildcard, global),
 * unsubscribe, and subscriber isolation.
 */

import { EventBus } from '../event-bus';
import type { NotecoveEvent } from '../event-types';

function makeEvent(type: string, overrides?: Partial<NotecoveEvent>): NotecoveEvent {
  return {
    id: 'evt-1',
    type,
    timestamp: '2026-01-01T00:00:00.000Z',
    source: 'local',
    item: { type: 'task', id: 'task-1' },
    payload: {},
    ...overrides,
  };
}

describe('EventBus', () => {
  let bus: EventBus;

  beforeEach(() => {
    bus = new EventBus();
  });

  describe('exact type subscription', () => {
    it('delivers event to exact-match subscriber', () => {
      const handler = jest.fn();
      bus.on('task.created', handler);
      const event = makeEvent('task.created');
      bus.emit(event);
      // Handler receives a stamped copy with seq assigned (not the original object)
      expect(handler).toHaveBeenCalledWith(
        expect.objectContaining({ id: event.id, type: event.type })
      );
    });

    it('does not deliver event to non-matching subscriber', () => {
      const handler = jest.fn();
      bus.on('note.created', handler);
      bus.emit(makeEvent('task.created'));
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('wildcard subscriptions', () => {
    it('delivers event to domain wildcard (task.*)', () => {
      const handler = jest.fn();
      bus.on('task.*', handler);
      bus.emit(makeEvent('task.state_changed'));
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('delivers multiple task events to task.* subscriber', () => {
      const handler = jest.fn();
      bus.on('task.*', handler);
      bus.emit(makeEvent('task.created'));
      bus.emit(makeEvent('task.modified'));
      bus.emit(makeEvent('task.deleted'));
      expect(handler).toHaveBeenCalledTimes(3);
    });

    it('does not deliver task events to note.* subscriber', () => {
      const handler = jest.fn();
      bus.on('note.*', handler);
      bus.emit(makeEvent('task.created'));
      expect(handler).not.toHaveBeenCalled();
    });

    it('delivers any event to global wildcard (*)', () => {
      const handler = jest.fn();
      bus.on('*', handler);
      bus.emit(makeEvent('note.created', { item: { type: 'note', id: 'n1' } }));
      bus.emit(makeEvent('task.state_changed'));
      bus.emit(makeEvent('sync.completed', { item: { type: 'note', id: 'n1' } }));
      expect(handler).toHaveBeenCalledTimes(3);
    });

    it('domain wildcard does not match adjacent domain (smart_folder.* vs folder.*)', () => {
      const handler = jest.fn();
      bus.on('folder.*', handler);
      bus.emit(
        makeEvent('smart_folder.item_matched', { item: { type: 'smart_folder', id: 'sf1' } })
      );
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('unsubscribe', () => {
    it('stops delivering events after calling the returned unsubscribe function', () => {
      const handler = jest.fn();
      const unsub = bus.on('task.*', handler);
      bus.emit(makeEvent('task.created'));
      expect(handler).toHaveBeenCalledTimes(1);
      unsub();
      bus.emit(makeEvent('task.created', { id: 'evt-2' }));
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('only removes the specific subscription when multiple exist', () => {
      const handler1 = jest.fn();
      const handler2 = jest.fn();
      const unsub1 = bus.on('task.created', handler1);
      bus.on('task.created', handler2);
      unsub1();
      bus.emit(makeEvent('task.created'));
      expect(handler1).not.toHaveBeenCalled();
      expect(handler2).toHaveBeenCalledTimes(1);
    });
  });

  describe('subscriber isolation', () => {
    it('continues delivering to remaining subscribers when one throws', () => {
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const throwingHandler = jest.fn(() => {
        throw new Error('subscriber error');
      });
      const goodHandler = jest.fn();
      bus.on('task.created', throwingHandler);
      bus.on('task.created', goodHandler);

      expect(() => bus.emit(makeEvent('task.created'))).not.toThrow();
      expect(goodHandler).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalled();
      errorSpy.mockRestore();
    });
  });

  describe('multiple matching subscribers', () => {
    it('delivers event to all matching subscribers (exact + wildcard + global)', () => {
      const exact = jest.fn();
      const wildcard = jest.fn();
      const global = jest.fn();
      const nonMatching = jest.fn();
      bus.on('task.created', exact);
      bus.on('task.*', wildcard);
      bus.on('*', global);
      bus.on('note.*', nonMatching);
      bus.emit(makeEvent('task.created'));
      expect(exact).toHaveBeenCalledTimes(1);
      expect(wildcard).toHaveBeenCalledTimes(1);
      expect(global).toHaveBeenCalledTimes(1);
      expect(nonMatching).not.toHaveBeenCalled();
    });
  });

  describe('emit with no subscribers', () => {
    it('does not throw when no subscribers are registered', () => {
      expect(() => bus.emit(makeEvent('task.created'))).not.toThrow();
    });
  });

  describe('ring buffer and sequence numbers', () => {
    it('assigns monotonically increasing seq numbers to emitted events', () => {
      const received: number[] = [];
      bus.on('*', (e) => {
        if (e.seq !== undefined) received.push(e.seq);
      });

      bus.emit(makeEvent('task.created'));
      bus.emit(makeEvent('task.modified'));
      bus.emit(makeEvent('note.created'));

      expect(received).toHaveLength(3);
      expect(received[1]!).toBeGreaterThan(received[0]!);
      expect(received[2]!).toBeGreaterThan(received[1]!);
    });

    it('subscriber receives event with seq field attached', () => {
      let received: NotecoveEvent | undefined;
      bus.on('task.created', (e) => {
        received = e;
      });

      bus.emit(makeEvent('task.created'));

      expect(received).toBeDefined();
      expect(received!.seq).toBeDefined();
      expect(typeof received!.seq).toBe('number');
    });

    it('seq numbers start at 1', () => {
      const freshBus = new EventBus();
      let received: NotecoveEvent | undefined;
      freshBus.on('*', (e) => {
        received = e;
      });
      freshBus.emit(makeEvent('task.created'));
      expect(received!.seq).toBe(1);
    });

    it('getEventsSince(seq) returns events with seq > given seq', () => {
      bus.emit(makeEvent('task.created'));
      bus.emit(makeEvent('task.modified'));
      bus.emit(makeEvent('note.created'));

      // Get all events emitted so far
      const all = bus.getEventsSince(0);
      expect(all).toHaveLength(3);

      // Get events after first
      const afterFirst = bus.getEventsSince(all[0]!.seq!);
      expect(afterFirst).toHaveLength(2);
      expect(afterFirst.map((e) => e.type)).toEqual(['task.modified', 'note.created']);
    });

    it('getEventsSince(0) returns all buffered events', () => {
      bus.emit(makeEvent('task.created'));
      bus.emit(makeEvent('task.modified'));

      const all = bus.getEventsSince(0);
      expect(all).toHaveLength(2);
    });

    it('getEventsSince returns empty array when seq >= highest buffered', () => {
      bus.emit(makeEvent('task.created'));
      bus.emit(makeEvent('task.modified'));

      const all = bus.getEventsSince(0);
      const highestSeq = all[all.length - 1]!.seq!;

      expect(bus.getEventsSince(highestSeq)).toHaveLength(0);
      expect(bus.getEventsSince(highestSeq + 100)).toHaveLength(0);
    });

    it('ring buffer evicts old events when capacity is exceeded', () => {
      const smallBus = new EventBus({ ringBufferCapacity: 3 });
      smallBus.emit(makeEvent('task.created', { id: 'e1' }));
      smallBus.emit(makeEvent('task.modified', { id: 'e2' }));
      smallBus.emit(makeEvent('note.created', { id: 'e3' }));
      smallBus.emit(makeEvent('note.modified', { id: 'e4' })); // evicts e1

      const all = smallBus.getEventsSince(0);
      expect(all).toHaveLength(3);
      expect(all.map((e) => e.id)).not.toContain('e1');
      expect(all.map((e) => e.id)).toContain('e4');
    });

    it('original event object is not mutated (seq is on a copy)', () => {
      const original = makeEvent('task.created', { id: 'orig' });
      const origSeqBefore = (original as unknown as Record<string, unknown>)['seq'];

      let received: NotecoveEvent | undefined;
      bus.on('*', (e) => {
        received = e;
      });
      bus.emit(original);

      // Original object unchanged
      expect((original as unknown as Record<string, unknown>)['seq']).toBe(origSeqBefore);
      // Received copy has seq
      expect(received!.seq).toBeDefined();
    });
  });
});
