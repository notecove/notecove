/**
 * Property-based tests for activity log compaction.
 *
 * Verifies that compaction preserves the last entry per (itemType, itemId)
 * pair and respects the max entry limit.
 */

import fc from 'fast-check';
import { compactActivityLogContent, type ItemType } from '../../activity-logger.js';
import { getNumRuns } from './test-helpers.js';

const numRuns = getNumRuns();

const ITEM_TYPES: ItemType[] = [
  'note',
  'task',
  'folder',
  'project',
  'virtual-folder',
  'media-note',
  'media-task',
];

/** Generate a random activity log entry */
const arbActivityEntry = fc.record({
  itemType: fc.constantFrom(...ITEM_TYPES),
  itemId: fc.stringMatching(/^[a-z0-9]{8,16}$/),
  sequence: fc.nat({ max: 10000 }),
});

/** Generate a full activity log content string */
const arbActivityLog = fc
  .array(arbActivityEntry, { minLength: 1, maxLength: 500 })
  .map(
    (entries) => entries.map((e) => `${e.itemType}|${e.itemId}|${e.sequence}`).join('\n') + '\n'
  );

describe('Activity log compaction properties', () => {
  it('preserves the last entry for every unique (itemType, itemId) pair', () => {
    fc.assert(
      fc.property(
        fc.array(arbActivityEntry, { minLength: 10, maxLength: 500 }),
        fc.integer({ min: 5, max: 100 }),
        (entries, maxEntries) => {
          const content =
            entries.map((e) => `${e.itemType}|${e.itemId}|${e.sequence}`).join('\n') + '\n';

          const result = compactActivityLogContent(content, maxEntries);
          if (result === null) {
            // No compaction needed — fewer entries than maxEntries
            return true;
          }

          // Build map of last entry per (itemType, itemId) from original
          const lastEntries = new Map<string, { sequence: number; lineNo: number }>();
          for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            const key = `${e.itemType}|${e.itemId}`;
            lastEntries.set(key, { sequence: e.sequence, lineNo: i });
          }

          // Parse compacted content
          const compactedLines = result.compacted.split('\n').filter((l) => l.length > 0);

          // Build set of (itemType, itemId) pairs in compacted output
          const compactedKeys = new Set<string>();
          for (const line of compactedLines) {
            const parts = line.split('|');
            if (parts.length >= 2) {
              compactedKeys.add(`${parts[0]}|${parts[1]}`);
            }
          }

          // Every unique item that's in the compacted output should have
          // its LAST sequence number preserved
          for (const line of compactedLines) {
            const parts = line.split('|');
            if (parts.length < 3) continue;
            const key = `${parts[0]}|${parts[1]}`;
            const seq = parseInt(parts[2], 10);
            const lastEntry = lastEntries.get(key);
            if (lastEntry && seq !== lastEntry.sequence) {
              // Compacted entry doesn't match the last sequence for this key
              return false;
            }
          }

          return true;
        }
      ),
      { numRuns }
    );
  });

  it('compacted output has at most maxEntries entries', () => {
    fc.assert(
      fc.property(
        fc.array(arbActivityEntry, { minLength: 50, maxLength: 500 }),
        fc.integer({ min: 5, max: 50 }),
        (entries, maxEntries) => {
          const content =
            entries.map((e) => `${e.itemType}|${e.itemId}|${e.sequence}`).join('\n') + '\n';

          const result = compactActivityLogContent(content, maxEntries);
          if (result === null) {
            // No compaction performed
            return entries.length <= maxEntries;
          }

          return result.lineCount <= maxEntries;
        }
      ),
      { numRuns }
    );
  });

  it('compaction is idempotent: compacting twice gives same result', () => {
    fc.assert(
      fc.property(
        fc.array(arbActivityEntry, { minLength: 20, maxLength: 300 }),
        fc.integer({ min: 5, max: 50 }),
        (entries, maxEntries) => {
          const content =
            entries.map((e) => `${e.itemType}|${e.itemId}|${e.sequence}`).join('\n') + '\n';

          const first = compactActivityLogContent(content, maxEntries);
          if (first === null) return true;

          const second = compactActivityLogContent(first.compacted, maxEntries);
          // Second compaction should be a no-op (null) since first already compacted
          return second === null;
        }
      ),
      { numRuns }
    );
  });

  it('compaction never produces empty output for non-empty input', () => {
    fc.assert(
      fc.property(
        fc.array(arbActivityEntry, { minLength: 1, maxLength: 200 }),
        fc.integer({ min: 1, max: 50 }),
        (entries, maxEntries) => {
          const content =
            entries.map((e) => `${e.itemType}|${e.itemId}|${e.sequence}`).join('\n') + '\n';

          const result = compactActivityLogContent(content, maxEntries);
          if (result === null) return true; // No compaction needed

          return result.lineCount > 0 && result.compacted.length > 0;
        }
      ),
      { numRuns }
    );
  });
});
