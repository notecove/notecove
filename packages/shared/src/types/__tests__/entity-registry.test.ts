/**
 * Tests for the entity registry — validates that the canonical entity type
 * list stays in sync with runtime type definitions throughout the codebase.
 */

import { SYNCABLE_ENTITY_TYPES, type SyncableEntityType } from '../entity-registry.js';
import { type ActivityItemType } from '../../storage/activity-sync.js';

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
});
