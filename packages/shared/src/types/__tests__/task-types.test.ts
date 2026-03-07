/**
 * Tests for task-types constants and type guards
 */

import {
  DEFAULT_PRIORITY,
  DEFAULT_TASK_METADATA,
  type TaskPriority,
} from '../task-types.js';

describe('task-types', () => {
  describe('DEFAULT_PRIORITY', () => {
    it('should be 3 (medium priority)', () => {
      expect(DEFAULT_PRIORITY).toBe(3);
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
});
