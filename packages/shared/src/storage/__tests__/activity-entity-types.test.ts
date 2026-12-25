/**
 * Tests that runtime entity type arrays in activity-sync and activity-logger
 * stay in sync with the canonical entity registry.
 *
 * These tests exist because we had a bug where `virtual-folder` was added to
 * the ActivityItemType union but not to the runtime `knownItemTypes` array in
 * parseActivityLine(), causing smart folder sync to silently fail.
 *
 * @see ADR/testing/sync-test-guardrails.md
 */

import { parseActivityLine } from '../activity-sync.js';
import { compactActivityLogContent } from '../activity-logger.js';
import { SYNCABLE_ENTITY_TYPES } from '../../types/entity-registry.js';

describe('activity entity type consistency', () => {
  describe('parseActivityLine knownItemTypes', () => {
    it.each(SYNCABLE_ENTITY_TYPES.map((e) => e.type))(
      'should parse "%s" as newest format',
      (entityType) => {
        const line = `${entityType}|test-id-123|42`;
        const result = parseActivityLine(line);

        expect(result).not.toBeNull();
        expect(result!.itemType).toBe(entityType);
        expect(result!.itemId).toBe('test-id-123');
        expect(result!.sequence).toBe(42);
      }
    );

    it.each(['media-note', 'media-task', 'media-channel'] as const)(
      'should parse media type "%s" with legacy integer sequence',
      (mediaType) => {
        const line = `${mediaType}|media-id-456|7`;
        const result = parseActivityLine(line);

        expect(result).not.toBeNull();
        expect(result!.itemType).toBe(mediaType);
        expect(result!.sequence).toBe(7);
      }
    );

    it.each(['media-note', 'media-task', 'media-channel'] as const)(
      'should parse media type "%s" with string attachmentId per ADR',
      (mediaType) => {
        const line = `${mediaType}|media-id-456|abc123def456ghi789`;
        const result = parseActivityLine(line);

        expect(result).not.toBeNull();
        expect(result!.itemType).toBe(mediaType);
        expect(result!.itemId).toBe('media-id-456');
        expect(result!.attachmentId).toBe('abc123def456ghi789');
      }
    );
  });

  describe('compactActivityLogContent KNOWN_ITEM_TYPES', () => {
    it.each(SYNCABLE_ENTITY_TYPES.map((e) => e.type))(
      'should recognize "%s" entries during compaction',
      (entityType) => {
        // Create log with duplicate entries for this entity type.
        // compactActivityLogContent only compacts when lineCount > maxEntries,
        // so we use maxEntries=2 to force compaction of 3 lines.
        const lines = [
          `${entityType}|item-1|1`,
          `${entityType}|item-1|2`, // duplicate — should be deduplicated to this one
          `${entityType}|item-2|1`,
        ];
        const content = lines.join('\n') + '\n';

        const result = compactActivityLogContent(content, 2);

        // If KNOWN_ITEM_TYPES recognizes this entity type, it generates
        // the dedup key as "entityType|itemId", so item-1 entries get merged.
        // If not recognized, it falls through to old format parsing where
        // the entity type string is treated as a noteId, breaking dedup.
        expect(result).not.toBeNull();
        const resultLines = result!.compacted
          .trim()
          .split('\n')
          .filter((l) => l.length > 0);

        // Should have 2 lines: item-1 seq 2 and item-2 seq 1
        expect(resultLines).toHaveLength(2);

        // The kept entry for item-1 should be sequence 2 (latest)
        const item1Line = resultLines.find((l) => l.includes('item-1'));
        expect(item1Line).toBe(`${entityType}|item-1|2`);
      }
    );
  });
});
