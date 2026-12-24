/**
 * Vector Clock Utilities
 *
 * Vector clocks track causality in distributed systems. Each instance maintains
 * its own sequence counter, and operations carry the full vector clock showing
 * all known instance sequences.
 *
 * Used for:
 * - Deletion log entries (detecting resurrection after cross-SD moves)
 * - CRDT operations (tracking causality for conflict resolution)
 *
 * Note: this is a different, simpler shape than the storage layer's
 * `VectorClock` (storage-types.ts, aliased as `StorageVectorClock` at
 * call sites), which additionally tracks each instance's append-log file
 * and byte offset for fast CRDT reload. Use toSimpleVectorClock() below to
 * project the storage shape down to this one, e.g. for delivery gating.
 */

/**
 * Vector clock: Maps instance ID to sequence number
 * Example: { "desktop-abc123": 42, "ios-def456": 17 }
 */
export type VectorClock = Record<string, number>;

/**
 * Project the storage layer's richer per-instance vector clock (sequence +
 * append-log file/offset, used for fast CRDT reload - see VectorClock in
 * storage-types.ts) down to the simple instance-to-sequence VectorClock
 * above. Needed wherever a cached storage vector clock (e.g. a
 * *_sync_state table's vector_clock column) must be compared using the
 * simple-shape logic in this file, such as evaluateChatDeliveryGate in
 * chat-delivery-gate.ts.
 *
 * @example
 * const rich = { "desktop-1": { sequence: 42, offset: 1000, file: "log-0001.jsonl" } };
 * toSimpleVectorClock(rich) === { "desktop-1": 42 }
 */
export function toSimpleVectorClock(
  storageVectorClock: Record<string, { sequence: number }>
): VectorClock {
  const simple: VectorClock = {};
  for (const [instanceId, entry] of Object.entries(storageVectorClock)) {
    simple[instanceId] = entry.sequence;
  }
  return simple;
}

/**
 * Increment the sequence for a specific instance in a vector clock
 *
 * @param vc - The vector clock to increment
 * @param instanceId - The instance ID to increment
 * @returns A new vector clock with the instance's sequence incremented
 *
 * @example
 * const vc = { "desktop-1": 10 };
 * const newVc = incrementVectorClock(vc, "desktop-1");
 * // newVc = { "desktop-1": 11 }
 *
 * const emptyVc = {};
 * const firstVc = incrementVectorClock(emptyVc, "desktop-1");
 * // firstVc = { "desktop-1": 1 }
 */
export function incrementVectorClock(vc: VectorClock, instanceId: string): VectorClock {
  const currentSeq = vc[instanceId] ?? 0;
  return {
    ...vc,
    [instanceId]: currentSeq + 1,
  };
}

/**
 * Merge two vector clocks by taking the maximum sequence for each instance
 *
 * @param vcA - First vector clock
 * @param vcB - Second vector clock
 * @returns A new vector clock with max sequences from both inputs
 *
 * @example
 * const vcA = { "desktop-1": 10, "ios-1": 5 };
 * const vcB = { "desktop-1": 8, "ios-1": 7, "web-1": 3 };
 * const merged = mergeVectorClocks(vcA, vcB);
 * // merged = { "desktop-1": 10, "ios-1": 7, "web-1": 3 }
 */
export function mergeVectorClocks(vcA: VectorClock, vcB: VectorClock): VectorClock {
  const merged: VectorClock = { ...vcA };

  for (const [instanceId, seq] of Object.entries(vcB)) {
    const currentSeq = merged[instanceId] ?? 0;
    merged[instanceId] = Math.max(currentSeq, seq);
  }

  return merged;
}

/**
 * Comparison result for two vector clocks
 */
export type VectorClockComparison = 'before' | 'after' | 'concurrent' | 'equal';

/**
 * Compare two vector clocks to determine their causal relationship
 *
 * Returns:
 * - 'before': vcA happened before vcB (vcA < vcB)
 * - 'after': vcA happened after vcB (vcA > vcB)
 * - 'concurrent': vcA and vcB are concurrent (neither happened before the other)
 * - 'equal': vcA and vcB are identical
 *
 * @param vcA - First vector clock
 * @param vcB - Second vector clock
 * @returns The causal relationship between the two clocks
 *
 * @example
 * // vcA happened before vcB (all sequences in vcA <= vcB, at least one is strictly less)
 * compareVectorClocks({ "d1": 5 }, { "d1": 10 }) === 'before'
 *
 * // vcA happened after vcB
 * compareVectorClocks({ "d1": 10 }, { "d1": 5 }) === 'after'
 *
 * // vcA and vcB are concurrent (diverged)
 * compareVectorClocks({ "d1": 10, "d2": 5 }, { "d1": 5, "d2": 10 }) === 'concurrent'
 *
 * // vcA and vcB are equal
 * compareVectorClocks({ "d1": 10 }, { "d1": 10 }) === 'equal'
 */
export function compareVectorClocks(vcA: VectorClock, vcB: VectorClock): VectorClockComparison {
  // Get all instance IDs from both clocks
  const allInstanceIds = new Set([...Object.keys(vcA), ...Object.keys(vcB)]);

  let hasAGreater = false; // vcA has at least one sequence > vcB
  let hasBGreater = false; // vcB has at least one sequence > vcA

  for (const instanceId of allInstanceIds) {
    const seqA = vcA[instanceId] ?? 0;
    const seqB = vcB[instanceId] ?? 0;

    if (seqA > seqB) {
      hasAGreater = true;
    } else if (seqB > seqA) {
      hasBGreater = true;
    }
  }

  if (!hasAGreater && !hasBGreater) {
    return 'equal';
  } else if (hasAGreater && !hasBGreater) {
    return 'after';
  } else if (!hasAGreater && hasBGreater) {
    return 'before';
  } else {
    return 'concurrent';
  }
}

/**
 * Check if vcA is newer than or concurrent with vcB
 *
 * Used for resurrection detection in deletion sync:
 * - If a note is deleted with vector clock vcDel
 * - And later recreated (e.g., via cross-SD move) with vector clock vcRecreate
 * - If isNewerOrConcurrent(vcRecreate, vcDel) is true, the note should NOT be deleted
 *
 * @param vcA - The vector clock to check (typically the current item's clock)
 * @param vcB - The vector clock to compare against (typically the deletion's clock)
 * @returns True if vcA is newer than or concurrent with vcB, false if vcA is before vcB
 *
 * @example
 * const vcDel = { "d1": 10 };
 * const vcRecreate = { "d1": 15 }; // Recreated after deletion
 * isNewerOrConcurrent(vcRecreate, vcDel) === true // Don't delete
 *
 * const vcOld = { "d1": 5 }; // Older than deletion
 * isNewerOrConcurrent(vcOld, vcDel) === false // Should delete
 *
 * const vcConcurrent = { "d1": 10, "d2": 5 }; // Concurrent with deletion
 * isNewerOrConcurrent(vcConcurrent, vcDel) === true // Don't delete (could be resurrection)
 */
export function isNewerOrConcurrent(vcA: VectorClock, vcB: VectorClock): boolean {
  const comparison = compareVectorClocks(vcA, vcB);
  return comparison === 'after' || comparison === 'concurrent' || comparison === 'equal';
}

/**
 * Serialize a vector clock to JSON string for storage
 *
 * @param vc - The vector clock to serialize
 * @returns JSON string representation
 *
 * @example
 * const vc = { "desktop-1": 42, "ios-1": 17 };
 * serializeVectorClock(vc) === '{"desktop-1":42,"ios-1":17}'
 */
export function serializeVectorClock(vc: VectorClock): string {
  return JSON.stringify(vc);
}

/**
 * Deserialize a vector clock from JSON string
 *
 * @param json - The JSON string to parse
 * @returns The parsed vector clock, or empty clock if parsing fails
 *
 * @example
 * const json = '{"desktop-1":42,"ios-1":17}';
 * deserializeVectorClock(json) === { "desktop-1": 42, "ios-1": 17 }
 *
 * // Returns empty clock for invalid JSON
 * deserializeVectorClock("invalid") === {}
 */
export function deserializeVectorClock(json: string): VectorClock {
  try {
    const parsed = JSON.parse(json) as unknown;
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      // Validate that all values are numbers
      const vc = parsed as Record<string, unknown>;
      const valid = Object.values(vc).every((v) => typeof v === 'number');
      if (valid) {
        return vc as VectorClock;
      }
    }
    return {};
  } catch {
    return {};
  }
}
