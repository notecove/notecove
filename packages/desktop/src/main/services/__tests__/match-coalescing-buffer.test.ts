import { MatchCoalescingBuffer } from '../match-coalescing-buffer';
import type { NotificationMatch } from '../notification-evaluator';
import { buildLogger, buildMatch } from './notification-test-helpers';

describe('MatchCoalescingBuffer', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('does not fire a batch immediately when a match is added', () => {
    const onBatchReady = jest.fn();
    const buffer = new MatchCoalescingBuffer(onBatchReady, {
      windowMs: 5000,
      logger: buildLogger(),
    });

    buffer.add(buildMatch());

    expect(onBatchReady).not.toHaveBeenCalled();
  });

  it('fires a single batch containing all matches added within the window', () => {
    const onBatchReady = jest.fn();
    const buffer = new MatchCoalescingBuffer(onBatchReady, {
      windowMs: 5000,
      logger: buildLogger(),
    });

    buffer.add(buildMatch({ taskId: 'task-1' }));
    jest.advanceTimersByTime(2000);
    buffer.add(buildMatch({ taskId: 'task-2' }));
    jest.advanceTimersByTime(2999);
    expect(onBatchReady).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);

    expect(onBatchReady).toHaveBeenCalledTimes(1);
    const batch = onBatchReady.mock.calls[0]?.[0];
    expect(batch.matches.map((m: NotificationMatch) => m.taskId)).toEqual(['task-1', 'task-2']);
  });

  it('starts a fresh window for matches added after a batch has fired', () => {
    const onBatchReady = jest.fn();
    const buffer = new MatchCoalescingBuffer(onBatchReady, {
      windowMs: 5000,
      logger: buildLogger(),
    });

    buffer.add(buildMatch({ taskId: 'task-1' }));
    jest.advanceTimersByTime(5000);
    expect(onBatchReady).toHaveBeenCalledTimes(1);

    buffer.add(buildMatch({ taskId: 'task-2' }));
    expect(onBatchReady).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(5000);
    expect(onBatchReady).toHaveBeenCalledTimes(2);
    expect(onBatchReady.mock.calls[1]?.[0].matches).toHaveLength(1);
  });

  it('logs and does not propagate when onBatchReady throws', () => {
    const logger = buildLogger();
    const onBatchReady = jest.fn(() => {
      throw new Error('boom');
    });
    const buffer = new MatchCoalescingBuffer(onBatchReady, { windowMs: 5000, logger });

    buffer.add(buildMatch());

    expect(() => jest.advanceTimersByTime(5000)).not.toThrow();
    expect(onBatchReady).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      '[MatchCoalescingBuffer] onBatchReady threw while delivering a batch',
      expect.any(Error)
    );
  });

  it('tracks added matches in a bounded recent-matches buffer, most recent first', () => {
    const buffer = new MatchCoalescingBuffer(jest.fn(), {
      windowMs: 5000,
      maxRecentMatches: 2,
      logger: buildLogger(),
    });

    buffer.add(buildMatch({ taskId: 'task-1' }));
    buffer.add(buildMatch({ taskId: 'task-2' }));
    buffer.add(buildMatch({ taskId: 'task-3' }));

    const recent = buffer.getRecentMatches();
    expect(recent.map((m) => m.taskId)).toEqual(['task-3', 'task-2']);
  });

  it('keeps all matches when exactly at the maxRecentMatches limit', () => {
    const buffer = new MatchCoalescingBuffer(jest.fn(), {
      windowMs: 5000,
      maxRecentMatches: 2,
      logger: buildLogger(),
    });

    buffer.add(buildMatch({ taskId: 'task-1' }));
    buffer.add(buildMatch({ taskId: 'task-2' }));

    expect(buffer.getRecentMatches().map((m) => m.taskId)).toEqual(['task-2', 'task-1']);
  });

  it('includes matches in the recent-matches buffer even before their batch fires', () => {
    const buffer = new MatchCoalescingBuffer(jest.fn(), { windowMs: 5000, logger: buildLogger() });

    buffer.add(buildMatch({ taskId: 'task-1' }));

    expect(buffer.getRecentMatches().map((m) => m.taskId)).toEqual(['task-1']);
  });

  it('dispose() cancels a pending timer so no late batch fires', () => {
    const onBatchReady = jest.fn();
    const buffer = new MatchCoalescingBuffer(onBatchReady, {
      windowMs: 5000,
      logger: buildLogger(),
    });

    buffer.add(buildMatch());
    buffer.dispose();
    jest.advanceTimersByTime(10000);

    expect(onBatchReady).not.toHaveBeenCalled();
  });
});
