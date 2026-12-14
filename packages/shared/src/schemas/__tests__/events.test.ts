import { EventSchema, EventWithSnapshotSchema, ActivityEntrySchema } from '../events.js';

function validEvent(): unknown {
  return {
    id: 'evt-1',
    seq: 5,
    type: 'task.created',
    timestamp: '2026-01-01T00:00:00.000Z',
    source: 'local',
    item: { type: 'task', id: 'task-abc' },
    payload: { title: 'New Task' },
  };
}

describe('EventSchema', () => {
  it('parses a valid event envelope', () => {
    expect(() => EventSchema.parse(validEvent())).not.toThrow();
  });

  it('parses without seq (activity-log rows persisted before seq was tracked)', () => {
    const { seq: _seq, ...rest } = validEvent() as Record<string, unknown>;
    expect(() => EventSchema.parse(rest)).not.toThrow();
  });

  it('parses with item.slug present', () => {
    const event = validEvent() as Record<string, unknown>;
    const item = event.item as Record<string, unknown>;
    expect(() =>
      EventSchema.parse({ ...event, item: { ...item, slug: 'PROJ-abc' } })
    ).not.toThrow();
  });

  it('rejects a missing required field', () => {
    const { timestamp: _timestamp, ...rest } = validEvent() as Record<string, unknown>;
    expect(() => EventSchema.parse(rest)).toThrow();
  });

  it('rejects an unrecognized top-level key', () => {
    expect(() =>
      EventSchema.parse({ ...(validEvent() as Record<string, unknown>), extra: 1 })
    ).toThrow();
  });

  it('rejects a snapshot field (only the --detail full variant allows it)', () => {
    expect(() =>
      EventSchema.parse({ ...(validEvent() as Record<string, unknown>), snapshot: null })
    ).toThrow();
  });

  it('rejects an invalid source value', () => {
    expect(() =>
      EventSchema.parse({ ...(validEvent() as Record<string, unknown>), source: 'remote' })
    ).toThrow();
  });
});

describe('EventWithSnapshotSchema', () => {
  it('parses an event enriched with a non-null snapshot', () => {
    expect(() =>
      EventWithSnapshotSchema.parse({
        ...(validEvent() as Record<string, unknown>),
        snapshot: { id: 'task-abc', title: 'New Task' },
      })
    ).not.toThrow();
  });

  it('parses an event enriched with a null snapshot (item not found)', () => {
    expect(() =>
      EventWithSnapshotSchema.parse({
        ...(validEvent() as Record<string, unknown>),
        snapshot: null,
      })
    ).not.toThrow();
  });

  it('rejects an event missing the snapshot field entirely', () => {
    expect(() => EventWithSnapshotSchema.parse(validEvent())).toThrow();
  });
});

describe('ActivityEntrySchema', () => {
  it('is the same shape as EventSchema (persisted activity-log rows and live events are identical)', () => {
    expect(() => ActivityEntrySchema.parse(validEvent())).not.toThrow();
  });
});
