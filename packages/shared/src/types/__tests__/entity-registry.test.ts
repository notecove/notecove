/**
 * Tests for the entity registry — validates that the canonical entity type
 * list stays in sync with runtime type definitions throughout the codebase.
 */

import { SYNCABLE_ENTITY_TYPES, type SyncableEntityType } from '../entity-registry.js';
import { ACTIVITY_ITEM_TYPES, type ActivityItemType } from '../../storage/activity-sync.js';
import { KNOWN_ITEM_TYPES } from '../../storage/activity-logger.js';

/** media-note/media-task/media-channel are intentionally not independent
 * syncable entities (see SYNCABLE_ENTITY_TYPES's NOTE comment) - they're the
 * only ACTIVITY_ITEM_TYPES members expected to be absent from it. */
const NON_SYNCABLE_ACTIVITY_ITEM_TYPES = ['media-note', 'media-task', 'media-channel'];

describe('entity-registry', () => {
  describe('SYNCABLE_ENTITY_TYPES', () => {
    it('should export a non-empty array', () => {
      expect(SYNCABLE_ENTITY_TYPES.length).toBeGreaterThan(0);
    });

    it('should include all current entity types', () => {
      const typeNames = SYNCABLE_ENTITY_TYPES.map((e) => e.type);
      expect(typeNames).toContain('note');
      expect(typeNames).toContain('task');
      expect(typeNames).toContain('folder');
      expect(typeNames).toContain('project');
      expect(typeNames).toContain('virtual-folder');
    });

    it('should have unique type names', () => {
      const typeNames = SYNCABLE_ENTITY_TYPES.map((e) => e.type);
      expect(new Set(typeNames).size).toBe(typeNames.length);
    });

    it('every type should specify expected sync test files', () => {
      for (const entity of SYNCABLE_ENTITY_TYPES) {
        expect(entity.expectedSyncTestFiles.length).toBeGreaterThan(
          0,
          `Entity '${entity.type}' has no expected sync test files`
        );
        for (const file of entity.expectedSyncTestFiles) {
          expect(file).toMatch(
            /\.spec\.ts$/,
            `Entity '${entity.type}' has a test file not ending in .spec.ts: ${file}`
          );
        }
      }
    });

    it('types should be assignable to ActivityItemType', () => {
      // This is a compile-time check — if SyncableEntityType.type
      // is not a subset of ActivityItemType, this file won't compile.
      const types: ActivityItemType[] = SYNCABLE_ENTITY_TYPES.map((e) => e.type);
      expect(types.length).toBeGreaterThan(0);
    });

    it('should register chatChannel as a non-singleton per-item CRDT, like reference', () => {
      const chatChannel = SYNCABLE_ENTITY_TYPES.find((e) => e.type === 'chat-channel');
      expect(chatChannel).toBeDefined();
      expect(chatChannel?.singleton).toBe(false);
      expect(chatChannel?.storagePath).toBe('channels');
      expect(chatChannel?.expectedSyncTestFiles).toEqual([
        'chat-channel-sync.spec.ts',
        'cross-machine-sloppy-chat-channel-sync.spec.ts',
      ]);
    });
  });

  describe('runtime item-type arrays stay in sync', () => {
    // These back up this file's module doc comment's claim that unit tests
    // validate the activity log's runtime item-type arrays stay in sync with
    // each other and with this registry (gh#131 code review Finding - Code
    // Smells / Change Resistance, Medium: that claim used to be false, since
    // no test here ever referenced either array).

    it('activity-logger KNOWN_ITEM_TYPES matches activity-sync ACTIVITY_ITEM_TYPES exactly', () => {
      expect([...KNOWN_ITEM_TYPES].sort()).toEqual([...ACTIVITY_ITEM_TYPES].sort());
    });

    it('every ACTIVITY_ITEM_TYPES value is either syncable or an intentionally-excluded media type', () => {
      const syncableTypes = new Set(SYNCABLE_ENTITY_TYPES.map((e) => e.type));
      for (const itemType of ACTIVITY_ITEM_TYPES) {
        const isSyncable = syncableTypes.has(itemType);
        const isIntentionallyExcluded = NON_SYNCABLE_ACTIVITY_ITEM_TYPES.includes(itemType);
        expect(isSyncable || isIntentionallyExcluded).toBe(true);
      }
    });

    it('every SYNCABLE_ENTITY_TYPES type is a known ACTIVITY_ITEM_TYPES value', () => {
      const knownTypes: readonly string[] = ACTIVITY_ITEM_TYPES;
      for (const entity of SYNCABLE_ENTITY_TYPES) {
        expect(knownTypes).toContain(entity.type);
      }
    });
  });
});
