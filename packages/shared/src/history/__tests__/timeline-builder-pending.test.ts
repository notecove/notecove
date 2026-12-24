/**
 * Tests for TimelineBuilder.buildTimeline() with peer_pending_updates support.
 *
 * TDD Red phase — these tests must FAIL until buildTimeline() accepts the
 * optional pendingUpdates parameter.
 */

import { TimelineBuilder, type HistoryUpdate } from '../timeline-builder.js';
import { createMockFsAdapter } from './test-helpers.js';

function makeUpdate(instanceId: string, timestamp: number, seq = 0): HistoryUpdate {
  return { instanceId, timestamp, sequence: seq, data: new Uint8Array([seq]) };
}

const EMPTY_FS = createMockFsAdapter();

describe('TimelineBuilder.buildTimeline with pendingUpdates', () => {
  it('returns sessions from pendingUpdates when no .crdtlog files exist', async () => {
    const builder = new TimelineBuilder(EMPTY_FS);
    const pending = [makeUpdate('peer-A', 1000, 1), makeUpdate('peer-A', 2000, 2)];

    const sessions = await builder.buildTimeline('/mock/logs', pending);

    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.updateCount).toBe(2);
    expect(sessions[0]!.instanceIds).toContain('peer-A');
  });

  it('merges pending updates chronologically with .crdtlog updates', async () => {
    const logUpdates = [makeUpdate('local', 1000, 1), makeUpdate('local', 3000, 2)];
    const fs = createMockFsAdapter(logUpdates);
    const builder = new TimelineBuilder(fs);

    const pending = [makeUpdate('peer-B', 2000, 1)];

    const sessions = await builder.buildTimeline('/mock/logs', pending);

    // All three updates should be in a single session (close together in time)
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.updateCount).toBe(3);
    expect(sessions[0]!.instanceIds).toContain('local');
    expect(sessions[0]!.instanceIds).toContain('peer-B');

    // Verify chronological order within the session
    const timestamps = sessions[0]!.updates.map((u) => u.timestamp);
    expect(timestamps).toEqual([1000, 2000, 3000]);
  });

  it('treats empty pendingUpdates array the same as no argument', async () => {
    const logUpdates = [makeUpdate('local', 1000, 1)];
    const fs = createMockFsAdapter(logUpdates);
    const builder = new TimelineBuilder(fs);

    const sessionsNoArg = await builder.buildTimeline('/mock/logs');
    const sessionsEmpty = await builder.buildTimeline('/mock/logs', []);

    expect(sessionsEmpty).toHaveLength(sessionsNoArg.length);
    expect(sessionsEmpty[0]!.updateCount).toBe(sessionsNoArg[0]!.updateCount);
  });

  it('returns empty sessions when both logsDir and pendingUpdates are empty', async () => {
    const builder = new TimelineBuilder(EMPTY_FS);
    const sessions = await builder.buildTimeline('/mock/logs', []);
    expect(sessions).toEqual([]);
  });

  it('pending updates that fall in a separate time window form their own session', async () => {
    const GAP = 10 * 60 * 1000; // 10 minutes — more than the 4-minute idle threshold
    const logUpdates = [makeUpdate('local', 1000, 1)];
    const fs = createMockFsAdapter(logUpdates);
    const builder = new TimelineBuilder(fs);

    const pending = [makeUpdate('peer-B', 1000 + GAP, 1)];

    const sessions = await builder.buildTimeline('/mock/logs', pending);

    expect(sessions).toHaveLength(2);
  });
});

describe('TimelineBuilder.getHistoryStats with pendingUpdates', () => {
  it('includes pendingUpdates in stats when provided', async () => {
    const builder = new TimelineBuilder(EMPTY_FS);
    const pending = [makeUpdate('peer-A', 1000, 1), makeUpdate('peer-A', 2000, 2)];

    const stats = await builder.getHistoryStats('/mock/logs', pending);

    expect(stats.totalUpdates).toBe(2);
    expect(stats.totalSessions).toBe(1);
    expect(stats.instances).toContain('peer-A');
  });

  it('returns zero stats with no files and no pendingUpdates', async () => {
    const builder = new TimelineBuilder(EMPTY_FS);
    const stats = await builder.getHistoryStats('/mock/logs');
    expect(stats.totalUpdates).toBe(0);
    expect(stats.totalSessions).toBe(0);
  });
});
