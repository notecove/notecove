/**
 * Tests for parallel branch detection in TimelineBuilder
 *
 * Branch detection answers: "Were multiple devices editing this note concurrently
 * (without having synced each other's changes)?"
 *
 * The algorithm uses a time-overlap heuristic:
 * - If instance A and instance B both have updates in the same time window, they
 *   are considered to be on parallel branches.
 * - The "diverge point" is the timestamp of the first update from the later-starting
 *   instance during the overlap window.
 * - The "merge point" is the next gap after the overlap ends (when the combined
 *   update stream stabilises back to a single instance).
 *
 * These tests are written before the implementation (TDD / Red phase).
 */

import { TimelineBuilder, type HistoryUpdate } from '../timeline-builder.js';
import { createMockFsAdapter } from './test-helpers.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeUpdate(instanceId: string, timestamp: number, seq = 0): HistoryUpdate {
  return { instanceId, timestamp, sequence: seq, data: new Uint8Array([seq]) };
}

// ---------------------------------------------------------------------------
// detectParallelBranches unit tests
// ---------------------------------------------------------------------------

describe('TimelineBuilder.detectParallelBranches', () => {
  const fs = createMockFsAdapter();
  const builder = new TimelineBuilder(fs);

  // ----- No-branch cases ---------------------------------------------------

  it('returns no branch groups for an empty update list', () => {
    const result = builder.detectParallelBranches([]);
    expect(result).toEqual([]);
  });

  it('returns no branch groups when only one instance is present', () => {
    const updates = [
      makeUpdate('inst-A', 1000),
      makeUpdate('inst-A', 2000),
      makeUpdate('inst-A', 3000),
    ];
    const result = builder.detectParallelBranches(updates);
    expect(result).toEqual([]);
  });

  it('returns no branch groups when two instances edited non-overlapping windows', () => {
    // A edits first, then B starts well after A finishes
    const updates = [
      makeUpdate('inst-A', 1000),
      makeUpdate('inst-A', 2000),
      // large gap — more than the idle threshold (5 min = 300 000 ms)
      makeUpdate('inst-B', 400_000),
      makeUpdate('inst-B', 401_000),
    ];
    const result = builder.detectParallelBranches(updates);
    expect(result).toEqual([]);
  });

  // ----- Branch-detected cases ---------------------------------------------

  it('detects a single branch group when two instances have overlapping timestamps', () => {
    const updates = [
      makeUpdate('inst-A', 1000),
      makeUpdate('inst-B', 1500), // B starts while A is still active
      makeUpdate('inst-A', 2000),
      makeUpdate('inst-B', 2500),
      makeUpdate('inst-A', 3000),
    ];
    const result = builder.detectParallelBranches(updates);

    expect(result).toHaveLength(1);
    expect(result[0]!.branches).toHaveLength(2);

    const instanceIds = result[0]!.branches.map((b) => b.instanceId).sort();
    expect(instanceIds).toEqual(['inst-A', 'inst-B']);
  });

  it('branch group contains the correct diverge timestamp', () => {
    // inst-B's first update while inst-A is still active is at 1500
    const updates = [
      makeUpdate('inst-A', 1000),
      makeUpdate('inst-B', 1500),
      makeUpdate('inst-A', 2000),
    ];
    const result = builder.detectParallelBranches(updates);

    expect(result).toHaveLength(1);
    // divergeTime should be the timestamp of inst-B's first update (1500)
    expect(result[0]!.divergeTime).toBe(1500);
  });

  it('each branch in a group contains only its own updates', () => {
    const updates = [
      makeUpdate('inst-A', 1000, 0),
      makeUpdate('inst-B', 1200, 0),
      makeUpdate('inst-A', 2000, 1),
      makeUpdate('inst-B', 2200, 1),
    ];
    const result = builder.detectParallelBranches(updates);

    expect(result).toHaveLength(1);
    const branchA = result[0]!.branches.find((b) => b.instanceId === 'inst-A')!;
    const branchB = result[0]!.branches.find((b) => b.instanceId === 'inst-B')!;

    expect(branchA).toBeDefined();
    expect(branchB).toBeDefined();
    expect(branchA.updates.every((u) => u.instanceId === 'inst-A')).toBe(true);
    expect(branchB.updates.every((u) => u.instanceId === 'inst-B')).toBe(true);
  });

  it('branch has correct startTime and endTime covering its updates', () => {
    const updates = [
      makeUpdate('inst-A', 1000),
      makeUpdate('inst-B', 1500),
      makeUpdate('inst-A', 2000),
      makeUpdate('inst-B', 2500),
    ];
    const result = builder.detectParallelBranches(updates);

    expect(result).toHaveLength(1);
    const branchA = result[0]!.branches.find((b) => b.instanceId === 'inst-A')!;
    const branchB = result[0]!.branches.find((b) => b.instanceId === 'inst-B')!;

    expect(branchA.startTime).toBe(1000);
    expect(branchA.endTime).toBe(2000);
    expect(branchB.startTime).toBe(1500);
    expect(branchB.endTime).toBe(2500);
  });

  it('detects two separate branch groups when there are two disjoint concurrent edit periods', () => {
    const updates = [
      // First concurrent period
      makeUpdate('inst-A', 1000),
      makeUpdate('inst-B', 1200),
      makeUpdate('inst-A', 1500),
      makeUpdate('inst-B', 1800),
      // Long gap (both sync up)
      // Second concurrent period
      makeUpdate('inst-A', 500_000),
      makeUpdate('inst-B', 500_500),
      makeUpdate('inst-A', 501_000),
    ];
    const result = builder.detectParallelBranches(updates);

    expect(result).toHaveLength(2);
    expect(result[0]!.branches).toHaveLength(2);
    expect(result[1]!.branches).toHaveLength(2);
  });

  it('handles three concurrent instances in one branch group', () => {
    const updates = [
      makeUpdate('inst-A', 1000),
      makeUpdate('inst-B', 1100),
      makeUpdate('inst-C', 1200),
      makeUpdate('inst-A', 2000),
      makeUpdate('inst-B', 2100),
      makeUpdate('inst-C', 2200),
    ];
    const result = builder.detectParallelBranches(updates);

    expect(result).toHaveLength(1);
    expect(result[0]!.branches).toHaveLength(3);

    const instanceIds = result[0]!.branches.map((b) => b.instanceId).sort();
    expect(instanceIds).toEqual(['inst-A', 'inst-B', 'inst-C']);
  });

  it('returns empty when all instances have only one update each but non-overlapping', () => {
    // inst-A has one update, then a long gap, then inst-B has one update
    const updates = [makeUpdate('inst-A', 1000), makeUpdate('inst-B', 400_000)];
    const result = builder.detectParallelBranches(updates);
    expect(result).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Integration: ActivitySession.parallelBranches field
// ---------------------------------------------------------------------------

describe('ActivitySession parallel branch metadata', () => {
  it('sessions produced by buildTimeline carry branch info when parallel edits exist', async () => {
    const fsAdapter = createMockFsAdapter([
      makeUpdate('inst-A', 1000),
      makeUpdate('inst-B', 1500),
      makeUpdate('inst-A', 2000),
      makeUpdate('inst-B', 2500),
    ]);
    const builder = new TimelineBuilder(fsAdapter);
    const sessions = await builder.buildTimeline('/mock/logs');

    // At least one session should be present
    expect(sessions.length).toBeGreaterThan(0);
    // The session(s) that span the concurrent period should expose parallel branches
    const parallelSession = sessions.find(
      (s) => s.parallelBranches && s.parallelBranches.length > 0
    );
    expect(parallelSession).toBeDefined();
    expect(parallelSession!.parallelBranches!).toHaveLength(2);
  });

  it('sessions with single instance have no parallel branches', async () => {
    const fsAdapter = createMockFsAdapter([makeUpdate('inst-A', 1000), makeUpdate('inst-A', 2000)]);
    const builder = new TimelineBuilder(fsAdapter);
    const sessions = await builder.buildTimeline('/mock/logs');

    for (const session of sessions) {
      const branches = session.parallelBranches ?? [];
      expect(branches).toHaveLength(0);
    }
  });
});
