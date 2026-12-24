/**
 * Snapshot cleanup with exponential decay
 *
 * Implements deterministic snapshot retention policy:
 * - Most recent snapshot from each instance (profileId.instanceId pair)
 * - One snapshot every ~7 days for the past 4 weeks
 * - One snapshot per month for the past 12 months
 * - One snapshot per year beyond that
 *
 * Critical: Algorithm is deterministic - given same snapshots and timestamp,
 * all instances will independently select the same files for retention.
 * This prevents race conditions in the multi-writer cleanup exception.
 *
 * @see Storage_Implementation_Tenets.md for specification
 */

import type { SnapshotFileInfo } from './snapshot-reader.js';
import { SnapshotReader } from './snapshot-reader.js';
import type { FileSystemAdapter } from './types.js';

/** Retention policy configuration */
export interface SnapshotRetentionPolicy {
  /** Number of weeks to keep weekly snapshots (default: 4) */
  weeklyForWeeks: number;
  /** Number of months to keep monthly snapshots (default: 12) */
  monthlyForMonths: number;
}

const DEFAULT_POLICY: SnapshotRetentionPolicy = {
  weeklyForWeeks: 4,
  monthlyForMonths: 12,
};

/** Milliseconds per unit */
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MS_PER_WEEK = 7 * MS_PER_DAY;

/**
 * Get the Monday 00:00:00 UTC boundary for a given timestamp.
 * ISO weeks start on Monday.
 */
export function getWeekBoundary(timestamp: number): number {
  const date = new Date(timestamp);
  // Get day of week (0 = Sunday, 1 = Monday, ..., 6 = Saturday)
  const dayOfWeek = date.getUTCDay();
  // Convert to Monday-based (0 = Monday, ..., 6 = Sunday)
  const daysFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

  // Set to start of day
  date.setUTCHours(0, 0, 0, 0);
  // Subtract days to get to Monday
  date.setUTCDate(date.getUTCDate() - daysFromMonday);

  return date.getTime();
}

/**
 * Get the first day of month 00:00:00 UTC boundary for a given timestamp.
 */
export function getMonthBoundary(timestamp: number): number {
  const date = new Date(timestamp);
  date.setUTCDate(1);
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime();
}

/**
 * Get the January 1st 00:00:00 UTC boundary for a given timestamp.
 */
export function getYearBoundary(timestamp: number): number {
  const date = new Date(timestamp);
  date.setUTCMonth(0, 1);
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime();
}

/**
 * Get a unique key for identifying an instance (profile + instance pair).
 * For old format without profileId, uses instanceId only.
 */
function getInstanceKey(snapshot: SnapshotFileInfo): string {
  return snapshot.profileId ? `${snapshot.profileId}|${snapshot.instanceId}` : snapshot.instanceId;
}

/**
 * Select snapshots to retain based on exponential decay policy.
 *
 * Algorithm:
 * 1. Keep most recent snapshot from each (profileId, instanceId) pair
 * 2. For weekly buckets (past N weeks), keep EARLIEST snapshot in each bucket
 * 3. For monthly buckets (past N months), keep EARLIEST snapshot in each bucket
 * 4. For yearly buckets (older), keep EARLIEST snapshot in each bucket
 *
 * Using "earliest" rather than "latest" ensures deterministic selection
 * even as new snapshots arrive.
 *
 * @param snapshots - Array of snapshot file info
 * @param now - Current timestamp (for deterministic testing)
 * @param policy - Retention policy configuration
 * @returns Set of filenames to retain
 */
export function selectSnapshotsForRetention(
  snapshots: SnapshotFileInfo[],
  now: number,
  policy: SnapshotRetentionPolicy = DEFAULT_POLICY
): Set<string> {
  if (snapshots.length === 0) {
    return new Set();
  }

  const retained = new Set<string>();

  // Sort by timestamp ascending for processing
  const sorted = [...snapshots].sort((a, b) => a.timestamp - b.timestamp);

  // Calculate time boundaries
  const weeklyBoundary = now - policy.weeklyForWeeks * MS_PER_WEEK;
  const monthlyBoundary = getMonthBoundary(
    new Date(now).setUTCMonth(new Date(now).getUTCMonth() - policy.monthlyForMonths)
  );

  // Track buckets: key -> earliest snapshot filename in that bucket
  const weeklyBuckets = new Map<number, string>(); // weekBoundary -> filename
  const monthlyBuckets = new Map<number, string>(); // monthBoundary -> filename
  const yearlyBuckets = new Map<number, string>(); // yearBoundary -> filename

  // Track most recent per instance
  const mostRecentPerInstance = new Map<string, SnapshotFileInfo>();

  // Process snapshots in timestamp order (ascending = earliest first)
  for (const snapshot of sorted) {
    const instanceKey = getInstanceKey(snapshot);

    // Update most recent per instance (will be overwritten by later ones)
    mostRecentPerInstance.set(instanceKey, snapshot);

    // Determine which bucket this snapshot belongs to
    const ts = snapshot.timestamp;

    if (ts >= weeklyBoundary) {
      // Within weekly window
      const weekBucket = getWeekBoundary(ts);
      // Only set if not already set (we want earliest)
      if (!weeklyBuckets.has(weekBucket)) {
        weeklyBuckets.set(weekBucket, snapshot.filename);
      }
    } else if (ts >= monthlyBoundary) {
      // Within monthly window (but outside weekly)
      const monthBucket = getMonthBoundary(ts);
      if (!monthlyBuckets.has(monthBucket)) {
        monthlyBuckets.set(monthBucket, snapshot.filename);
      }
    } else {
      // Yearly bucket (older than monthly window)
      const yearBucket = getYearBoundary(ts);
      if (!yearlyBuckets.has(yearBucket)) {
        yearlyBuckets.set(yearBucket, snapshot.filename);
      }
    }
  }

  // Add most recent from each instance
  for (const snapshot of mostRecentPerInstance.values()) {
    retained.add(snapshot.filename);
  }

  // Add all bucket selections
  for (const filename of weeklyBuckets.values()) {
    retained.add(filename);
  }
  for (const filename of monthlyBuckets.values()) {
    retained.add(filename);
  }
  for (const filename of yearlyBuckets.values()) {
    retained.add(filename);
  }

  return retained;
}

/**
 * Clean up snapshots in a directory using exponential decay policy.
 *
 * @param snapshotDir - Directory containing snapshots
 * @param fs - File system adapter
 * @param now - Current timestamp (optional, for deterministic testing)
 * @param policy - Retention policy (optional)
 * @returns Array of deleted filenames
 */
export async function cleanupSnapshotsWithDecay(
  snapshotDir: string,
  fs: FileSystemAdapter,
  now?: number,
  policy?: SnapshotRetentionPolicy
): Promise<string[]> {
  const currentTime = now ?? Date.now();

  // List all snapshots
  const snapshots = await SnapshotReader.listSnapshotFiles(snapshotDir, fs);

  if (snapshots.length === 0) {
    return [];
  }

  // Determine which to retain
  const retained = selectSnapshotsForRetention(snapshots, currentTime, policy);

  // Delete non-retained snapshots
  const deleted: string[] = [];
  for (const snapshot of snapshots) {
    if (!retained.has(snapshot.filename)) {
      try {
        await fs.deleteFile(snapshot.path);
        deleted.push(snapshot.filename);
      } catch {
        // Ignore deletion errors (file may already be gone)
      }
    }
  }

  return deleted;
}

/**
 * Get list of snapshots that would be deleted (for preview/debugging).
 *
 * @param snapshots - Array of snapshot file info
 * @param now - Current timestamp
 * @param policy - Retention policy
 * @returns Array of filenames that would be deleted
 */
export function previewSnapshotCleanup(
  snapshots: SnapshotFileInfo[],
  now: number,
  policy?: SnapshotRetentionPolicy
): string[] {
  const retained = selectSnapshotsForRetention(snapshots, now, policy);
  return snapshots.filter((s) => !retained.has(s.filename)).map((s) => s.filename);
}
