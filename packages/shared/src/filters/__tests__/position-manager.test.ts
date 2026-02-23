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
