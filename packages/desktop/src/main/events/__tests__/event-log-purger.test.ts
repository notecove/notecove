/**
 * EventLogPurger tests (TDD)
 *
 * Verifies the background job that purges expired rows from event_log per the
 * user's `activityLogRetentionDays` setting. Run by desktop bootstrap at
 * startup and periodically thereafter.
 */

import { EventLogPurger } from '../event-log-purger';
import type { Retention } from '../event-log-retention';

interface FakeRepo {
  purgeBefore: jest.Mock;
}

interface FakeDb {
  getState: jest.Mock;
  setState: jest.Mock;
}

function makeRepo(): FakeRepo {
  return { purgeBefore: jest.fn().mockResolvedValue({ deleted: 0 }) };
}

function makeDb(retention: Retention | null = null): FakeDb {
  const store: Record<string, string> = {};
  if (retention !== null) {
    if (retention.mode === 'days') store['activityLogRetentionDays'] = String(retention.days);
    else store['activityLogRetentionDays'] = retention.mode;
  }
  return {
    getState: jest.fn((key: string) => Promise.resolve(store[key] ?? null)),
    setState: jest.fn((key: string, value: string) => {
      store[key] = value;
      return Promise.resolve();
    }),
  };
}

describe('EventLogPurger.runOnce', () => {
  const NOW = Date.parse('2026-04-16T12:00:00.000Z');

  it('purges rows older than retention window (days mode)', async () => {
    const repo = makeRepo();
    const db = makeDb({ mode: 'days', days: 30 });

    const purger = new EventLogPurger(repo as never, db as never, { now: () => NOW });
    await purger.runOnce();

    expect(repo.purgeBefore).toHaveBeenCalledTimes(1);
    const expected = NOW - 30 * 24 * 60 * 60 * 1000;
    expect(repo.purgeBefore).toHaveBeenCalledWith(expected);
  });

  it('purges everything when retention is off (cutoff = now)', async () => {
    const repo = makeRepo();
    const db = makeDb({ mode: 'off' });

    const purger = new EventLogPurger(repo as never, db as never, { now: () => NOW });
    await purger.runOnce();

    expect(repo.purgeBefore).toHaveBeenCalledTimes(1);
    expect(repo.purgeBefore).toHaveBeenCalledWith(NOW);
  });

  it('is a no-op when retention is infinite (does not call purgeBefore)', async () => {
    const repo = makeRepo();
    const db = makeDb({ mode: 'infinite' });

    const purger = new EventLogPurger(repo as never, db as never, { now: () => NOW });
    await purger.runOnce();

    expect(repo.purgeBefore).not.toHaveBeenCalled();
  });

  it('uses default retention (90 days) when setting is absent', async () => {
    const repo = makeRepo();
    const db = makeDb(null);

    const purger = new EventLogPurger(repo as never, db as never, { now: () => NOW });
    await purger.runOnce();

    expect(repo.purgeBefore).toHaveBeenCalledTimes(1);
    expect(repo.purgeBefore).toHaveBeenCalledWith(NOW - 90 * 24 * 60 * 60 * 1000);
  });

  it('swallows repo errors and does not throw', async () => {
    const repo: FakeRepo = { purgeBefore: jest.fn().mockRejectedValue(new Error('db fail')) };
    const db = makeDb({ mode: 'days', days: 7 });

    const purger = new EventLogPurger(repo as never, db as never, { now: () => NOW });
    await expect(purger.runOnce()).resolves.not.toThrow();
  });
});

describe('EventLogPurger.start / stop', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('runs once immediately then on the given interval', async () => {
    const repo = makeRepo();
    const db = makeDb({ mode: 'days', days: 30 });
    const purger = new EventLogPurger(repo as never, db as never, {
      now: () => Date.parse('2026-04-16T12:00:00.000Z'),
    });

    purger.start(60_000);
    // Flush the immediate runOnce() microtask
    await Promise.resolve();
    await Promise.resolve();
    expect(repo.purgeBefore).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(60_000);
    await Promise.resolve();
    await Promise.resolve();
    expect(repo.purgeBefore).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(60_000);
    await Promise.resolve();
    await Promise.resolve();
    expect(repo.purgeBefore).toHaveBeenCalledTimes(3);

    purger.stop();
  });

  it('stop() cancels the interval', async () => {
    const repo = makeRepo();
    const db = makeDb({ mode: 'days', days: 30 });
    const purger = new EventLogPurger(repo as never, db as never, {
      now: () => Date.parse('2026-04-16T12:00:00.000Z'),
    });

    purger.start(60_000);
    await Promise.resolve();
    await Promise.resolve();
    expect(repo.purgeBefore).toHaveBeenCalledTimes(1);

    purger.stop();
    jest.advanceTimersByTime(60_000 * 5);
    await Promise.resolve();
    expect(repo.purgeBefore).toHaveBeenCalledTimes(1);
  });

  it('calling start() twice does not create duplicate intervals', async () => {
    const repo = makeRepo();
    const db = makeDb({ mode: 'days', days: 30 });
    const purger = new EventLogPurger(repo as never, db as never, {
      now: () => Date.parse('2026-04-16T12:00:00.000Z'),
    });

    purger.start(60_000);
    purger.start(60_000);
    await Promise.resolve();
    await Promise.resolve();
    // Still only one immediate call
    expect(repo.purgeBefore).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(60_000);
    await Promise.resolve();
    await Promise.resolve();
    expect(repo.purgeBefore).toHaveBeenCalledTimes(2);

    purger.stop();
  });
});
