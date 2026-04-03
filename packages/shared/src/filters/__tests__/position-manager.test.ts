/**
 * Position Manager Tests
 *
 * Tests for manual ordering position management using fractional indexing.
 * Covers both real folder (listPosition on NoteDoc) and smart folder contexts.
 */

import {
  calculatePositionAtTop,
  calculatePositionBetween,
  calculatePositionAtBottom,
  assignNewItemPositions,
  calculateReorderPositions,
  detectOrphanedPositions,
} from '../position-manager';
import { generateKeyBetween } from 'fractional-indexing';

describe('Position Manager', () => {
  describe('calculatePositionAtTop', () => {
    it('should return a position before the current first item', () => {
      const firstKey = generateKeyBetween(null, null);
      const pos = calculatePositionAtTop(firstKey);
      expect(pos < firstKey).toBe(true);
    });

    it('should return a valid position when there are no existing items', () => {
      const pos = calculatePositionAtTop(null);
      expect(typeof pos).toBe('string');
      expect(pos.length).toBeGreaterThan(0);
    });

    it('should return distinct positions for repeated calls', () => {
      const first = calculatePositionAtTop(null);
      const second = calculatePositionAtTop(first);
      expect(second).not.toBe(first);
      expect(second < first).toBe(true);
    });
  });

  describe('calculatePositionAtBottom', () => {
    it('should return a position after the current last item', () => {
      const lastKey = generateKeyBetween(null, null);
      const pos = calculatePositionAtBottom(lastKey);
      expect(pos > lastKey).toBe(true);
    });

    it('should return a valid position when there are no existing items', () => {
      const pos = calculatePositionAtBottom(null);
      expect(typeof pos).toBe('string');
      expect(pos.length).toBeGreaterThan(0);
    });
  });

  describe('calculatePositionBetween', () => {
    it('should return a position between two items', () => {
      const before = generateKeyBetween(null, null);
      const after = generateKeyBetween(before, null);
      const pos = calculatePositionBetween(before, after);
      expect(pos > before).toBe(true);
      expect(pos < after).toBe(true);
    });

    it('should return a position after the first item when after is null', () => {
      const firstKey = generateKeyBetween(null, null);
      const pos = calculatePositionBetween(firstKey, null);
      expect(pos > firstKey).toBe(true);
    });

    it('should return a position before the second item when before is null', () => {
      const secondKey = generateKeyBetween(null, null);
      const pos = calculatePositionBetween(null, secondKey);
      expect(pos < secondKey).toBe(true);
    });
  });

  describe('assignNewItemPositions', () => {
    it('should assign positions at top for items without positions', () => {
      // Use real fractional-indexing keys
      const pos1 = generateKeyBetween(null, null); // first key
      const pos2 = generateKeyBetween(pos1, null); // second key
      const existingPositions: Record<string, string> = {
        'item-1': pos1,
        'item-2': pos2,
      };
      const newItemIds = ['item-3', 'item-4'];

      const result = assignNewItemPositions(newItemIds, existingPositions);

      expect(Object.keys(result)).toHaveLength(2);
      expect(result['item-3']).toBeDefined();
      expect(result['item-4']).toBeDefined();

      // New items should sort before existing items
      const minExisting = Object.values(existingPositions).sort()[0];
      expect(result['item-3'] < minExisting).toBe(true);
      expect(result['item-4'] < minExisting).toBe(true);
    });

    it('should return distinct positions for each new item', () => {
      const result = assignNewItemPositions(['a', 'b', 'c'], {});

      const positions = Object.values(result);
      const unique = new Set(positions);
      expect(unique.size).toBe(3);
    });

    it('should handle empty new items array', () => {
      const result = assignNewItemPositions([], { 'item-1': 'a0' });
      expect(Object.keys(result)).toHaveLength(0);
    });

    it('should handle no existing positions', () => {
      const result = assignNewItemPositions(['item-1'], {});
      expect(result['item-1']).toBeDefined();
      expect(typeof result['item-1']).toBe('string');
    });

    it('should produce properly ordered positions for multiple new items', () => {
      const result = assignNewItemPositions(['a', 'b', 'c'], {});
      const positions = [result['a'], result['b'], result['c']];
      // Positions should be in order (first item gets smallest position)
      expect(positions[0] < positions[1]).toBe(true);
      expect(positions[1] < positions[2]).toBe(true);
    });
  });

  describe('calculateReorderPositions', () => {
    it('should assign positions to null neighbors and calculate drag position', () => {
      // 3 items, all without positions, drag item at index 1
      const items = [
        { folderListPosition: null },
        { folderListPosition: null }, // dragged item
        { folderListPosition: null },
      ];

      const result = calculateReorderPositions(items, 1);

      // Should assign positions to both neighbors
      expect(result.neighborUpdates).toHaveLength(2);
      expect(result.neighborUpdates[0].index).toBe(0);
      expect(result.neighborUpdates[1].index).toBe(2);

      // All positions should be unique and in order
      const beforePos = result.neighborUpdates[0].position;
      const afterPos = result.neighborUpdates[1].position;
      expect(beforePos < result.dragPosition).toBe(true);
      expect(result.dragPosition < afterPos).toBe(true);
    });

    it('should use existing neighbor positions when available', () => {
      const items = [
        { folderListPosition: 'a0' },
        { folderListPosition: null }, // dragged item
        { folderListPosition: 'c0' },
      ];

      const result = calculateReorderPositions(items, 1);

      // No neighbor updates needed - they already have positions
      expect(result.neighborUpdates).toHaveLength(0);

      // Drag position should be between a0 and c0
      expect('a0' < result.dragPosition).toBe(true);
      expect(result.dragPosition < 'c0').toBe(true);
    });

    it('should handle drag to first position (no before neighbor)', () => {
      const items = [
        { folderListPosition: null }, // dragged item
        { folderListPosition: null },
      ];

      const result = calculateReorderPositions(items, 0);

      // Only after neighbor should be updated
      expect(result.neighborUpdates).toHaveLength(1);
      expect(result.neighborUpdates[0].index).toBe(1);

      // Drag position should come before the after neighbor
      expect(result.dragPosition < result.neighborUpdates[0].position).toBe(true);
    });

    it('should handle drag to last position (no after neighbor)', () => {
      const items = [
        { folderListPosition: null },
        { folderListPosition: null }, // dragged item
      ];

      const result = calculateReorderPositions(items, 1);

      // Only before neighbor should be updated
      expect(result.neighborUpdates).toHaveLength(1);
      expect(result.neighborUpdates[0].index).toBe(0);

      // Drag position should come after the before neighbor
      expect(result.neighborUpdates[0].position < result.dragPosition).toBe(true);
    });

    it('should produce unique positions for consecutive drags', () => {
      // Simulate: 4 items, all null positions. Drag index 2, then drag index 0.
      const items = [
        { folderListPosition: null },
        { folderListPosition: null },
        { folderListPosition: null },
        { folderListPosition: null },
      ];

      // First drag: item at index 2
      const result1 = calculateReorderPositions(items, 2);

      // Apply the positions from first drag
      for (const update of result1.neighborUpdates) {
        items[update.index].folderListPosition = update.position;
      }
      items[2].folderListPosition = result1.dragPosition;

      // Second drag: item at index 0
      const result2 = calculateReorderPositions(items, 0);

      // Apply second drag positions
      for (const update of result2.neighborUpdates) {
        items[update.index].folderListPosition = update.position;
      }
      items[0].folderListPosition = result2.dragPosition;

      // All items should now have positions
      const positions = items.map((i) => i.folderListPosition);
      expect(positions.every((p) => p !== null)).toBe(true);

      // All positions should be unique
      const uniquePositions = new Set(positions);
      expect(uniquePositions.size).toBe(4);
    });

    it('should handle single item list', () => {
      const items = [{ folderListPosition: null }];

      const result = calculateReorderPositions(items, 0);

      expect(result.neighborUpdates).toHaveLength(0);
      expect(result.dragPosition).toBeDefined();
    });
  });

  describe('detectOrphanedPositions', () => {
    it('should identify positions for items no longer in the result set', () => {
      const positions: Record<string, string> = {
        'item-1': 'a0',
        'item-2': 'b0',
        'item-3': 'c0',
      };
      const currentItemIds = new Set(['item-1', 'item-3']);

      const orphans = detectOrphanedPositions(positions, currentItemIds);

      expect(orphans).toEqual(['item-2']);
    });

    it('should return empty array when all items still match', () => {
      const positions: Record<string, string> = {
        'item-1': 'a0',
        'item-2': 'b0',
      };
      const currentItemIds = new Set(['item-1', 'item-2']);

      const orphans = detectOrphanedPositions(positions, currentItemIds);
      expect(orphans).toEqual([]);
    });

    it('should return all item IDs when none match', () => {
      const positions: Record<string, string> = {
        'item-1': 'a0',
        'item-2': 'b0',
      };
      const currentItemIds = new Set<string>();

      const orphans = detectOrphanedPositions(positions, currentItemIds);
      expect(orphans).toHaveLength(2);
      expect(orphans).toContain('item-1');
      expect(orphans).toContain('item-2');
    });

    it('should handle empty positions', () => {
      const orphans = detectOrphanedPositions({}, new Set(['item-1']));
      expect(orphans).toEqual([]);
    });
  });
});
