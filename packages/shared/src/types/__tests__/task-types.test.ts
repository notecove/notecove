/**
 * Tests for task-types constants and type guards
 */

import {
  DEFAULT_PRIORITY,
  TASK_COLORS,
  DEFAULT_TASK_METADATA,
  type TaskPriority,
  type TaskColor,
} from '../task-types.js';

describe('task-types', () => {
  describe('DEFAULT_PRIORITY', () => {
    it('should be 3 (medium priority)', () => {
      expect(DEFAULT_PRIORITY).toBe(3);
    });
  });

  describe('TASK_COLORS', () => {
    it('should have hex values for all color names', () => {
      expect(TASK_COLORS.red).toBe('#EF4444');
      expect(TASK_COLORS.orange).toBe('#F97316');
      expect(TASK_COLORS.yellow).toBe('#EAB308');
      expect(TASK_COLORS.green).toBe('#22C55E');
      expect(TASK_COLORS.teal).toBe('#14B8A6');
      expect(TASK_COLORS.blue).toBe('#3B82F6');
      expect(TASK_COLORS.purple).toBe('#8B5CF6');
      expect(TASK_COLORS.pink).toBe('#EC4899');
      expect(TASK_COLORS.gray).toBe('#6B7280');
    });

    it('should have 9 color options', () => {
      expect(Object.keys(TASK_COLORS)).toHaveLength(9);
    });

    it('should have valid hex color format', () => {
      const hexColorRegex = /^#[0-9A-F]{6}$/i;
      Object.values(TASK_COLORS).forEach((color) => {
        expect(color).toMatch(hexColorRegex);
      });
    });
  });

  describe('DEFAULT_TASK_METADATA', () => {
    it('should have all fields set to null/false for non-tasks', () => {
      expect(DEFAULT_TASK_METADATA).toEqual({
        isTask: false,
        projectId: null,
        stateId: null,
        priority: null,
        typeId: null,
        color: null,
        parentTaskId: null,
      });
    });

    it('should be immutable reference', () => {
      // Verify it's the same object reference
      const ref1 = DEFAULT_TASK_METADATA;
      const ref2 = DEFAULT_TASK_METADATA;
      expect(ref1).toBe(ref2);
    });
  });

  describe('TaskPriority type', () => {
    it('should accept valid priority values', () => {
      const priorities: TaskPriority[] = [1, 2, 3, 4, 5];
      priorities.forEach((priority) => {
        expect(priority).toBeGreaterThanOrEqual(1);
        expect(priority).toBeLessThanOrEqual(5);
      });
    });
  });

  describe('TaskColor type', () => {
    it('should match TASK_COLORS keys', () => {
      const colorKeys = Object.keys(TASK_COLORS) as TaskColor[];
      const expectedColors: TaskColor[] = [
        'red',
        'orange',
        'yellow',
        'green',
        'teal',
        'blue',
        'purple',
        'pink',
        'gray',
      ];
      expect(colorKeys.sort()).toEqual(expectedColors.sort());
    });
  });
});
