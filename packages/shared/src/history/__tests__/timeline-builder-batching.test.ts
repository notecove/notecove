/**
 * Tests for TimelineBuilder session config and sub-batch grouping.
 *
 * Tests the sub-batch grouping logic that splits a session's updates
 * into 1-minute windows for the two-level session hierarchy UI.
 */

import {
  TimelineBuilder,
  DEFAULT_SESSION_CONFIG,
  type ActivitySession,
  type HistoryUpdate,
} from '../timeline-builder.js';

describe('DEFAULT_SESSION_CONFIG', () => {
  it('uses a 4-minute idle threshold', () => {
    expect(DEFAULT_SESSION_CONFIG.idleThresholdMs).toBe(4 * 60 * 1000);
  });

  it('uses a large max updates per session (sub-batching handles grouping)', () => {
    expect(DEFAULT_SESSION_CONFIG.maxUpdatesPerSession).toBe(10000);
  });
});

// Helper to build a minimal HistoryUpdate
function makeUpdate(timestamp: number, instanceId = 'inst-1', sequence = 1): HistoryUpdate {
  return { instanceId, timestamp, sequence, data: new Uint8Array() };
}

// Helper to build a minimal ActivitySession
function makeSession(updates: HistoryUpdate[]): ActivitySession {
  const sorted = [...updates].sort((a, b) => a.timestamp - b.timestamp);
  return {
    id: sorted[0] ? `${sorted[0].timestamp}-${sorted[0].instanceId}` : 'empty',
    startTime: sorted[0]?.timestamp ?? 0,
    endTime: sorted[sorted.length - 1]?.timestamp ?? 0,
    updateCount: sorted.length,
    instanceIds: [...new Set(sorted.map((u) => u.instanceId))],
    updates: sorted,
    tags: [],
  };
}

describe('TimelineBuilder.groupIntoBatches', () => {
  it('groups updates into 1-minute windows', () => {
    const t0 = 1700000000000;
    const updates = [
      makeUpdate(t0),
      makeUpdate(t0 + 10_000), // +10s, same batch
      makeUpdate(t0 + 30_000), // +30s, same batch
      makeUpdate(t0 + 70_000), // +70s (>60s), new batch
      makeUpdate(t0 + 90_000), // +90s, same as second batch
    ];
    const session = makeSession(updates);
    const batches = TimelineBuilder.groupIntoBatches(session);

    expect(batches).toHaveLength(2);
    expect(batches[0]!.updates).toHaveLength(3); // 0s, 10s, 30s
    expect(batches[1]!.updates).toHaveLength(2); // 70s, 90s
  });

  it('returns a single batch when all updates are within 1 minute', () => {
    const t0 = 1700000000000;
    const updates = [makeUpdate(t0), makeUpdate(t0 + 15_000), makeUpdate(t0 + 45_000)];
    const session = makeSession(updates);
    const batches = TimelineBuilder.groupIntoBatches(session);

    expect(batches).toHaveLength(1);
    expect(batches[0]!.updates).toHaveLength(3);
  });

  it('preserves time range for each batch', () => {
    const t0 = 1700000000000;
    const updates = [
      makeUpdate(t0),
      makeUpdate(t0 + 30_000),
      makeUpdate(t0 + 120_000), // +2min, new batch
    ];
    const session = makeSession(updates);
    const batches = TimelineBuilder.groupIntoBatches(session);

    expect(batches).toHaveLength(2);
    expect(batches[0]!.startTime).toBe(t0);
    expect(batches[0]!.endTime).toBe(t0 + 30_000);
    expect(batches[1]!.startTime).toBe(t0 + 120_000);
    expect(batches[1]!.endTime).toBe(t0 + 120_000);
  });

  it('handles a session with a single update', () => {
    const t0 = 1700000000000;
    const session = makeSession([makeUpdate(t0)]);
    const batches = TimelineBuilder.groupIntoBatches(session);

    expect(batches).toHaveLength(1);
    expect(batches[0]!.updates).toHaveLength(1);
  });

  it('handles empty updates gracefully', () => {
    const session: ActivitySession = {
      id: 'empty',
      startTime: 0,
      endTime: 0,
      updateCount: 0,
      instanceIds: [],
      updates: [],
      tags: [],
    };
    const batches = TimelineBuilder.groupIntoBatches(session);

    expect(batches).toHaveLength(0);
  });

  it('each batch has a unique index', () => {
    const t0 = 1700000000000;
    const updates = [makeUpdate(t0), makeUpdate(t0 + 70_000), makeUpdate(t0 + 140_000)];
    const session = makeSession(updates);
    const batches = TimelineBuilder.groupIntoBatches(session);

    expect(batches).toHaveLength(3);
    expect(batches[0]!.index).toBe(0);
    expect(batches[1]!.index).toBe(1);
    expect(batches[2]!.index).toBe(2);
  });
});
