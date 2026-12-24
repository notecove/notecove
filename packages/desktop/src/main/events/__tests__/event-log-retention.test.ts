/**
 * EventLogRetention helper tests (TDD)
 *
 * Verifies the retention-setting helpers that parse, validate, and round-trip
 * the `activityLogRetentionDays` user setting through the app_state table.
 *
 * Retention semantics:
 *   'off'       — skip all persistence / purge everything
 *   'infinite'  — keep forever (purge is a no-op)
 *   number > 0  — keep N days; purge anything older
 */

import {
  parseRetention,
  serializeRetention,
  DEFAULT_RETENTION,
  getRetention,
  setRetention,
  computePurgeCutoffMs,
  type Retention,
} from '../event-log-retention';

describe('parseRetention', () => {
  it('returns DEFAULT_RETENTION for null', () => {
    expect(parseRetention(null)).toEqual(DEFAULT_RETENTION);
  });

  it('returns DEFAULT_RETENTION for undefined', () => {
    expect(parseRetention(undefined)).toEqual(DEFAULT_RETENTION);
  });

  it('parses "off"', () => {
    expect(parseRetention('off')).toEqual({ mode: 'off' });
  });

  it('parses "infinite"', () => {
    expect(parseRetention('infinite')).toEqual({ mode: 'infinite' });
  });

  it('parses a positive integer as days', () => {
    expect(parseRetention('90')).toEqual({ mode: 'days', days: 90 });
    expect(parseRetention('1')).toEqual({ mode: 'days', days: 1 });
  });

  it('falls back to DEFAULT_RETENTION for zero, negative, or NaN values', () => {
    expect(parseRetention('0')).toEqual(DEFAULT_RETENTION);
    expect(parseRetention('-5')).toEqual(DEFAULT_RETENTION);
    expect(parseRetention('not-a-number')).toEqual(DEFAULT_RETENTION);
    expect(parseRetention('')).toEqual(DEFAULT_RETENTION);
  });

  it('default is 90 days', () => {
    expect(DEFAULT_RETENTION).toEqual({ mode: 'days', days: 90 });
  });
});

describe('serializeRetention', () => {
  it('serializes off mode', () => {
    expect(serializeRetention({ mode: 'off' })).toBe('off');
  });

  it('serializes infinite mode', () => {
    expect(serializeRetention({ mode: 'infinite' })).toBe('infinite');
  });

  it('serializes days mode', () => {
    expect(serializeRetention({ mode: 'days', days: 30 })).toBe('30');
  });
});

describe('getRetention / setRetention round-trip', () => {
  function makeDb(initial: Record<string, string> = {}): {
    getState: jest.Mock;
    setState: jest.Mock;
    _store: Record<string, string>;
  } {
    const store: Record<string, string> = { ...initial };
    return {
      _store: store,
      getState: jest.fn((key: string) => Promise.resolve(store[key] ?? null)),
      setState: jest.fn((key: string, value: string) => {
        store[key] = value;
        return Promise.resolve();
      }),
    };
  }

  it('defaults to 90 days when unset', async () => {
    const db = makeDb();
    const retention = await getRetention(db as never);
    expect(retention).toEqual({ mode: 'days', days: 90 });
  });

  it('round-trips through setRetention / getRetention', async () => {
    const db = makeDb();

    await setRetention(db as never, { mode: 'off' });
    expect(await getRetention(db as never)).toEqual({ mode: 'off' });

    await setRetention(db as never, { mode: 'infinite' });
    expect(await getRetention(db as never)).toEqual({ mode: 'infinite' });

    await setRetention(db as never, { mode: 'days', days: 7 });
    expect(await getRetention(db as never)).toEqual({ mode: 'days', days: 7 });
  });

  it('setRetention writes to the activityLogRetentionDays app_state key', async () => {
    const db = makeDb();
    await setRetention(db as never, { mode: 'days', days: 30 });
    expect(db.setState).toHaveBeenCalledWith('activityLogRetentionDays', '30');
  });

  it('getRetention reads from the activityLogRetentionDays app_state key', async () => {
    const db = makeDb({ activityLogRetentionDays: 'off' });
    const retention = await getRetention(db as never);
    expect(retention).toEqual({ mode: 'off' });
    expect(db.getState).toHaveBeenCalledWith('activityLogRetentionDays');
  });

  it('falls back to DEFAULT_RETENTION when stored value is corrupted', async () => {
    const db = makeDb({ activityLogRetentionDays: 'garbage' });
    expect(await getRetention(db as never)).toEqual(DEFAULT_RETENTION);
  });
});

describe('computePurgeCutoffMs', () => {
  const NOW = Date.parse('2026-04-16T12:00:00.000Z');

  it('returns +Infinity for off mode (everything is older than now-infinity → purge all)', () => {
    // For off mode the cutoff is the current time — rows older than "now" are all rows.
    const cutoff = computePurgeCutoffMs({ mode: 'off' } as Retention, NOW);
    expect(cutoff).toBe(NOW);
  });

  it('returns -Infinity for infinite mode (nothing older → no-op)', () => {
    const cutoff = computePurgeCutoffMs({ mode: 'infinite' } as Retention, NOW);
    expect(cutoff).toBe(-Infinity);
  });

  it('returns now - N*24h for days mode', () => {
    const cutoff = computePurgeCutoffMs({ mode: 'days', days: 7 } as Retention, NOW);
    expect(cutoff).toBe(NOW - 7 * 24 * 60 * 60 * 1000);
  });
});
