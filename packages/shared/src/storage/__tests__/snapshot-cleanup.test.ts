/**
 * Tests for snapshot cleanup with exponential decay
 *
 * @see Storage_Implementation_Tenets.md for retention policy
 */

import {
  selectSnapshotsForRetention,
  previewSnapshotCleanup,
  getWeekBoundary,
  getMonthBoundary,
  getYearBoundary,
  type SnapshotRetentionPolicy,
} from '../snapshot-cleanup.js';
import type { SnapshotFileInfo } from '../snapshot-reader.js';

/** Helper to create a SnapshotFileInfo for testing */
function makeSnapshot(
  timestamp: number,
  instanceId: string = 'inst1',
  profileId: string | null = 'profile1'
): SnapshotFileInfo {
  const filename = profileId
    ? `${profileId}.${instanceId}.${timestamp}.snapshot.zst`
    : `${instanceId}_${timestamp}.snapshot`;
  return {
    filename,
    path: `/test/snapshots/${filename}`,
    profileId,
    instanceId,
    timestamp,
    size: 1024,
  };
}

/** Helper to get timestamp for a specific date */
function ts(dateStr: string): number {
  return new Date(dateStr).getTime();
}

describe('snapshot-cleanup', () => {
  describe('time boundary functions', () => {
    it('should get correct week boundary (Monday UTC)', () => {
      // Wednesday Jan 15, 2025 -> Monday Jan 13, 2025
      const wednesday = ts('2025-01-15T12:00:00Z');
      const mondayBoundary = getWeekBoundary(wednesday);
      expect(new Date(mondayBoundary).toISOString()).toBe('2025-01-13T00:00:00.000Z');

      // Monday Jan 13, 2025 -> Monday Jan 13, 2025
      const monday = ts('2025-01-13T05:00:00Z');
      expect(getWeekBoundary(monday)).toBe(ts('2025-01-13T00:00:00Z'));

      // Sunday Jan 19, 2025 -> Monday Jan 13, 2025
      const sunday = ts('2025-01-19T23:59:59Z');
      expect(getWeekBoundary(sunday)).toBe(ts('2025-01-13T00:00:00Z'));
    });

    it('should get correct month boundary', () => {
      // Jan 15, 2025 -> Jan 1, 2025
      const midMonth = ts('2025-01-15T12:00:00Z');
      expect(getMonthBoundary(midMonth)).toBe(ts('2025-01-01T00:00:00Z'));

      // Jan 1, 2025 -> Jan 1, 2025
      const startMonth = ts('2025-01-01T00:00:00Z');
      expect(getMonthBoundary(startMonth)).toBe(ts('2025-01-01T00:00:00Z'));

      // Jan 31, 2025 -> Jan 1, 2025
      const endMonth = ts('2025-01-31T23:59:59Z');
      expect(getMonthBoundary(endMonth)).toBe(ts('2025-01-01T00:00:00Z'));
    });

    it('should get correct year boundary', () => {
      // July 15, 2025 -> Jan 1, 2025
      const midYear = ts('2025-07-15T12:00:00Z');
      expect(getYearBoundary(midYear)).toBe(ts('2025-01-01T00:00:00Z'));

      // Jan 1, 2025 -> Jan 1, 2025
      const startYear = ts('2025-01-01T00:00:00Z');
      expect(getYearBoundary(startYear)).toBe(ts('2025-01-01T00:00:00Z'));
    });
  });

  describe('selectSnapshotsForRetention', () => {
    it('should return empty set for empty input', () => {
      const result = selectSnapshotsForRetention([], Date.now());
      expect(result.size).toBe(0);
    });

    it('should retain single snapshot', () => {
      const now = ts('2025-01-20T12:00:00Z');
      const snapshots = [makeSnapshot(now - 1000)];

      const retained = selectSnapshotsForRetention(snapshots, now);
      expect(retained.size).toBe(1);
      expect(retained.has(snapshots[0]!.filename)).toBe(true);
    });

    it('should retain most recent snapshot from each instance', () => {
      const now = ts('2025-01-20T12:00:00Z');
      const oneHourAgo = now - 60 * 60 * 1000;
      const twoHoursAgo = now - 2 * 60 * 60 * 1000;

      const snapshots = [
        makeSnapshot(oneHourAgo, 'inst1', 'profile1'),
        makeSnapshot(twoHoursAgo, 'inst1', 'profile1'),
        makeSnapshot(oneHourAgo, 'inst2', 'profile1'),
        makeSnapshot(twoHoursAgo, 'inst2', 'profile1'),
        makeSnapshot(oneHourAgo, 'inst1', 'profile2'),
      ];

      const retained = selectSnapshotsForRetention(snapshots, now);

      // Should keep most recent from each (profileId, instanceId) pair
      expect(retained.has(`profile1.inst1.${oneHourAgo}.snapshot.zst`)).toBe(true);
      expect(retained.has(`profile1.inst2.${oneHourAgo}.snapshot.zst`)).toBe(true);
      expect(retained.has(`profile2.inst1.${oneHourAgo}.snapshot.zst`)).toBe(true);
    });

    it('should retain one snapshot per week for past 4 weeks', () => {
      const now = ts('2025-01-20T12:00:00Z'); // Monday week 4

      // Create snapshots: 2 per week for 4 weeks
      const snapshots = [
        // Week 4 (Jan 20-26)
        makeSnapshot(ts('2025-01-20T10:00:00Z')), // earliest in week
        makeSnapshot(ts('2025-01-22T10:00:00Z')), // later in week
        // Week 3 (Jan 13-19)
        makeSnapshot(ts('2025-01-13T08:00:00Z')), // earliest in week
        makeSnapshot(ts('2025-01-15T08:00:00Z')), // later in week
        // Week 2 (Jan 6-12)
        makeSnapshot(ts('2025-01-06T06:00:00Z')), // earliest in week
        makeSnapshot(ts('2025-01-10T06:00:00Z')), // later in week
        // Week 1 (Dec 30 - Jan 5)
        makeSnapshot(ts('2024-12-30T04:00:00Z')), // earliest in week
        makeSnapshot(ts('2025-01-03T04:00:00Z')), // later in week
      ];

      const retained = selectSnapshotsForRetention(snapshots, now);

      // Should keep earliest snapshot from each week (plus most recent from instance)
      // Most recent (Jan 22) kept as "most recent per instance"
      expect(retained.has(`profile1.inst1.${ts('2025-01-22T10:00:00Z')}.snapshot.zst`)).toBe(true);
      // Earliest from week 4 also kept (weekly bucket)
      expect(retained.has(`profile1.inst1.${ts('2025-01-20T10:00:00Z')}.snapshot.zst`)).toBe(true);
      // Earliest from week 3
      expect(retained.has(`profile1.inst1.${ts('2025-01-13T08:00:00Z')}.snapshot.zst`)).toBe(true);
      // Earliest from week 2
      expect(retained.has(`profile1.inst1.${ts('2025-01-06T06:00:00Z')}.snapshot.zst`)).toBe(true);
      // Earliest from week 1
      expect(retained.has(`profile1.inst1.${ts('2024-12-30T04:00:00Z')}.snapshot.zst`)).toBe(true);

      // Later snapshots in each week should NOT be retained (except most recent)
      expect(retained.has(`profile1.inst1.${ts('2025-01-15T08:00:00Z')}.snapshot.zst`)).toBe(false);
      expect(retained.has(`profile1.inst1.${ts('2025-01-10T06:00:00Z')}.snapshot.zst`)).toBe(false);
      expect(retained.has(`profile1.inst1.${ts('2025-01-03T04:00:00Z')}.snapshot.zst`)).toBe(false);
    });

    it('should retain one snapshot per month for past 12 months', () => {
      const now = ts('2025-01-20T12:00:00Z');

      // Create snapshots: 2 per month for several months
      const snapshots = [
        // Current month (Jan 2025)
        makeSnapshot(ts('2025-01-05T10:00:00Z')), // earliest
        makeSnapshot(ts('2025-01-15T10:00:00Z')), // later (most recent)
        // December 2024
        makeSnapshot(ts('2024-12-01T08:00:00Z')), // earliest
        makeSnapshot(ts('2024-12-20T08:00:00Z')), // later
        // October 2024 (skip November to test gaps)
        makeSnapshot(ts('2024-10-05T06:00:00Z')), // earliest
        makeSnapshot(ts('2024-10-25T06:00:00Z')), // later
        // March 2024 (older than 4 weeks, within 12 months)
        makeSnapshot(ts('2024-03-10T04:00:00Z')), // earliest
        makeSnapshot(ts('2024-03-25T04:00:00Z')), // later
      ];

      const retained = selectSnapshotsForRetention(snapshots, now);

      // Most recent kept as "most recent per instance"
      expect(retained.has(`profile1.inst1.${ts('2025-01-15T10:00:00Z')}.snapshot.zst`)).toBe(true);

      // Earliest from each month should be kept
      expect(retained.has(`profile1.inst1.${ts('2025-01-05T10:00:00Z')}.snapshot.zst`)).toBe(true);
      expect(retained.has(`profile1.inst1.${ts('2024-12-01T08:00:00Z')}.snapshot.zst`)).toBe(true);
      expect(retained.has(`profile1.inst1.${ts('2024-10-05T06:00:00Z')}.snapshot.zst`)).toBe(true);
      expect(retained.has(`profile1.inst1.${ts('2024-03-10T04:00:00Z')}.snapshot.zst`)).toBe(true);

      // Later in month should NOT be retained
      expect(retained.has(`profile1.inst1.${ts('2024-12-20T08:00:00Z')}.snapshot.zst`)).toBe(false);
      expect(retained.has(`profile1.inst1.${ts('2024-10-25T06:00:00Z')}.snapshot.zst`)).toBe(false);
      expect(retained.has(`profile1.inst1.${ts('2024-03-25T04:00:00Z')}.snapshot.zst`)).toBe(false);
    });

    it('should retain one snapshot per year for older snapshots', () => {
      const now = ts('2025-01-20T12:00:00Z');

      // Create snapshots: 2 per year for years outside 12-month window
      const snapshots = [
        // Current - within monthly window
        makeSnapshot(ts('2025-01-15T10:00:00Z')),
        // 2023 (older than 12 months)
        makeSnapshot(ts('2023-03-01T08:00:00Z')), // earliest
        makeSnapshot(ts('2023-09-15T08:00:00Z')), // later
        // 2022
        makeSnapshot(ts('2022-02-10T06:00:00Z')), // earliest
        makeSnapshot(ts('2022-11-20T06:00:00Z')), // later
        // 2021
        makeSnapshot(ts('2021-06-01T04:00:00Z')),
      ];

      const retained = selectSnapshotsForRetention(snapshots, now);

      // Most recent kept
      expect(retained.has(`profile1.inst1.${ts('2025-01-15T10:00:00Z')}.snapshot.zst`)).toBe(true);

      // Earliest from each year should be kept
      expect(retained.has(`profile1.inst1.${ts('2023-03-01T08:00:00Z')}.snapshot.zst`)).toBe(true);
      expect(retained.has(`profile1.inst1.${ts('2022-02-10T06:00:00Z')}.snapshot.zst`)).toBe(true);
      expect(retained.has(`profile1.inst1.${ts('2021-06-01T04:00:00Z')}.snapshot.zst`)).toBe(true);

      // Later in year should NOT be retained
      expect(retained.has(`profile1.inst1.${ts('2023-09-15T08:00:00Z')}.snapshot.zst`)).toBe(false);
      expect(retained.has(`profile1.inst1.${ts('2022-11-20T06:00:00Z')}.snapshot.zst`)).toBe(false);
    });

    it('should handle old format snapshots (no profileId)', () => {
      const now = ts('2025-01-20T12:00:00Z');
      const oneHourAgo = now - 60 * 60 * 1000;
      const twoHoursAgo = now - 2 * 60 * 60 * 1000;

      const snapshots = [
        makeSnapshot(oneHourAgo, 'inst1', null), // old format
        makeSnapshot(twoHoursAgo, 'inst1', null), // old format
      ];

      const retained = selectSnapshotsForRetention(snapshots, now);

      // Should keep most recent
      expect(retained.has(`inst1_${oneHourAgo}.snapshot`)).toBe(true);
    });

    it('should be deterministic - same input gives same output', () => {
      const now = ts('2025-01-20T12:00:00Z');

      const snapshots = [
        makeSnapshot(ts('2025-01-15T10:00:00Z'), 'inst1'),
        makeSnapshot(ts('2025-01-10T08:00:00Z'), 'inst1'),
        makeSnapshot(ts('2025-01-05T06:00:00Z'), 'inst1'),
        makeSnapshot(ts('2024-12-15T04:00:00Z'), 'inst1'),
        makeSnapshot(ts('2024-11-20T02:00:00Z'), 'inst1'),
      ];

      // Run multiple times
      const results: Set<string>[] = [];
      for (let i = 0; i < 5; i++) {
        // Shuffle order to prove independence from input order
        const shuffled = [...snapshots].sort(() => Math.random() - 0.5);
        results.push(selectSnapshotsForRetention(shuffled, now));
      }

      // All results should be identical
      const first = Array.from(results[0]!).sort();
      for (const result of results.slice(1)) {
        expect(Array.from(result).sort()).toEqual(first);
      }
    });

    it('should respect custom retention policy', () => {
      const now = ts('2025-01-20T12:00:00Z');

      const policy: SnapshotRetentionPolicy = {
        weeklyForWeeks: 2, // Only 2 weeks instead of 4
        monthlyForMonths: 3, // Only 3 months instead of 12
      };

      const snapshots = [
        // Current week
        makeSnapshot(ts('2025-01-20T10:00:00Z')),
        // Week 2 (within 2 weeks)
        makeSnapshot(ts('2025-01-13T08:00:00Z')),
        // Week 3 (outside 2 weeks, but within months)
        makeSnapshot(ts('2025-01-06T06:00:00Z')),
        // Week 4 (outside 2 weeks)
        makeSnapshot(ts('2024-12-30T04:00:00Z')),
        // November (within 3 months)
        makeSnapshot(ts('2024-11-15T02:00:00Z')),
        // September (outside 3 months -> yearly)
        makeSnapshot(ts('2024-09-15T00:00:00Z')),
      ];

      const retained = selectSnapshotsForRetention(snapshots, now, policy);

      // Most recent always kept
      expect(retained.has(`profile1.inst1.${ts('2025-01-20T10:00:00Z')}.snapshot.zst`)).toBe(true);
      // Week 2 kept (weekly)
      expect(retained.has(`profile1.inst1.${ts('2025-01-13T08:00:00Z')}.snapshot.zst`)).toBe(true);
      // Week 3 - outside weekly window but in monthly window
      expect(retained.has(`profile1.inst1.${ts('2025-01-06T06:00:00Z')}.snapshot.zst`)).toBe(true);
      // December - within 3 months (monthly bucket)
      expect(retained.has(`profile1.inst1.${ts('2024-12-30T04:00:00Z')}.snapshot.zst`)).toBe(true);
      // November - within 3 months (monthly bucket)
      expect(retained.has(`profile1.inst1.${ts('2024-11-15T02:00:00Z')}.snapshot.zst`)).toBe(true);
      // September - outside 3 months, yearly bucket (2024)
      expect(retained.has(`profile1.inst1.${ts('2024-09-15T00:00:00Z')}.snapshot.zst`)).toBe(true);
    });

    it('should handle snapshots at exact bucket boundaries', () => {
      // Snapshot exactly at Monday midnight should be in that week, not previous
      const now = ts('2025-01-20T12:00:00Z');

      const snapshots = [
        makeSnapshot(now),
        makeSnapshot(ts('2025-01-13T00:00:00Z')), // Exactly Monday midnight
        makeSnapshot(ts('2025-01-12T23:59:59Z')), // Just before Monday
      ];

      const retained = selectSnapshotsForRetention(snapshots, now);

      // Monday midnight should be in week of Jan 13
      expect(retained.has(`profile1.inst1.${ts('2025-01-13T00:00:00Z')}.snapshot.zst`)).toBe(true);
      // Sunday just before should be in week of Jan 6
      expect(retained.has(`profile1.inst1.${ts('2025-01-12T23:59:59Z')}.snapshot.zst`)).toBe(true);
    });

    it('should handle multiple instances with different retention patterns', () => {
      const now = ts('2025-01-20T12:00:00Z');

      const snapshots = [
        // Instance 1: many recent snapshots
        makeSnapshot(ts('2025-01-20T10:00:00Z'), 'inst1'),
        makeSnapshot(ts('2025-01-19T10:00:00Z'), 'inst1'),
        makeSnapshot(ts('2025-01-18T10:00:00Z'), 'inst1'),
        // Instance 2: only old snapshots
        makeSnapshot(ts('2023-06-15T08:00:00Z'), 'inst2'),
        makeSnapshot(ts('2023-01-10T08:00:00Z'), 'inst2'),
      ];

      const retained = selectSnapshotsForRetention(snapshots, now);

      // Instance 1: most recent + earliest in current week
      expect(retained.has(`profile1.inst1.${ts('2025-01-20T10:00:00Z')}.snapshot.zst`)).toBe(true);

      // Instance 2: most recent (from 2023) + yearly bucket for 2023
      expect(retained.has(`profile1.inst2.${ts('2023-06-15T08:00:00Z')}.snapshot.zst`)).toBe(true);
      // Earliest in 2023 year
      expect(retained.has(`profile1.inst2.${ts('2023-01-10T08:00:00Z')}.snapshot.zst`)).toBe(true);
    });
  });

  describe('previewSnapshotCleanup', () => {
    it('should return filenames that would be deleted', () => {
      const now = ts('2025-02-01T00:00:00Z');
      const snapshots: SnapshotFileInfo[] = [
        makeSnapshot(ts('2025-01-30T10:00:00Z')), // most recent, keep
        makeSnapshot(ts('2025-01-29T10:00:00Z')), // week 0, keep earliest
        makeSnapshot(ts('2025-01-28T10:00:00Z')), // week 0, duplicate → delete
      ];

      const toDelete = previewSnapshotCleanup(snapshots, now);

      // The most recent is always kept, plus the earliest in week-0 bucket
      // The middle one (Jan 29) is neither most-recent nor earliest-in-bucket
      expect(toDelete).toHaveLength(1);
    });

    it('should return empty array when all snapshots are retained', () => {
      const now = ts('2025-02-01T00:00:00Z');
      const snapshots: SnapshotFileInfo[] = [makeSnapshot(ts('2025-01-30T10:00:00Z'))];

      const toDelete = previewSnapshotCleanup(snapshots, now);
      expect(toDelete).toHaveLength(0);
    });
  });
});
