// Jest is used in the shared package
import {
  matchesFilter,
  parseFilter,
  serializeFilter,
  isFilterEmpty,
  createEmptyFilter,
  countMatchingCriteria,
  KANBAN_NO_TYPE_SENTINEL,
  type FilterableTask,
  type KanbanColumnFilter,
} from '../kanban-filter.js';

describe('kanban-filter', () => {
  // Sample tasks for testing
  const sampleTask: FilterableTask = {
    stateId: 'state-1',
    typeId: 'type-bug',
    priority: 3,
    hasUncompletedBlockers: false,
    isTerminal: false,
  };

  describe('parseFilter', () => {
    it('should parse valid JSON filter', () => {
      const json = '{"stateIds": ["s1", "s2"], "priorities": [3, 4]}';
      const filter = parseFilter(json);
      expect(filter).toEqual({
        stateIds: ['s1', 's2'],
        priorities: [3, 4],
      });
    });

    it('should return null for undefined', () => {
      expect(parseFilter(undefined)).toBeNull();
    });

    it('should return null for empty string', () => {
      expect(parseFilter('')).toBeNull();
    });

    it('should return null for invalid JSON', () => {
      expect(parseFilter('not json')).toBeNull();
    });

    it('should return null for empty filter object', () => {
      expect(parseFilter('{}')).toBeNull();
    });

    it('should return null for filter with empty arrays', () => {
      expect(parseFilter('{"stateIds": [], "typeIds": []}')).toBeNull();
    });
  });

  describe('serializeFilter', () => {
    it('should serialize filter to JSON', () => {
      const filter: KanbanColumnFilter = {
        stateIds: ['s1'],
        priorities: [5],
      };
      const json = serializeFilter(filter);
      expect(JSON.parse(json)).toEqual(filter);
    });
  });

  describe('isFilterEmpty', () => {
    it('should return true for null', () => {
      expect(isFilterEmpty(null)).toBe(true);
    });

    it('should return true for undefined', () => {
      expect(isFilterEmpty(undefined)).toBe(true);
    });

    it('should return true for empty object', () => {
      expect(isFilterEmpty({})).toBe(true);
    });

    it('should return true for filter with empty arrays', () => {
      expect(isFilterEmpty({ stateIds: [], typeIds: [] })).toBe(true);
    });

    it('should return false for filter with stateIds', () => {
      expect(isFilterEmpty({ stateIds: ['s1'] })).toBe(false);
    });

    it('should return false for filter with hasBlockers', () => {
      expect(isFilterEmpty({ hasBlockers: true })).toBe(false);
    });
  });

  describe('matchesFilter', () => {
    describe('with no filter', () => {
      it('should match any task when filter is undefined', () => {
        expect(matchesFilter(sampleTask, undefined)).toBe(true);
      });

      it('should match any task when filter is empty string', () => {
        expect(matchesFilter(sampleTask, '')).toBe(true);
      });

      it('should match any task when filter is empty object', () => {
        expect(matchesFilter(sampleTask, {})).toBe(true);
      });
    });

    describe('stateIds filter', () => {
      it('should match when task state is in filter', () => {
        const filter: KanbanColumnFilter = { stateIds: ['state-1', 'state-2'] };
        expect(matchesFilter(sampleTask, filter)).toBe(true);
      });

      it('should not match when task state is not in filter', () => {
        const filter: KanbanColumnFilter = { stateIds: ['state-2', 'state-3'] };
        expect(matchesFilter(sampleTask, filter)).toBe(false);
      });

      it('should work with JSON string', () => {
        expect(matchesFilter(sampleTask, '{"stateIds": ["state-1"]}')).toBe(true);
        expect(matchesFilter(sampleTask, '{"stateIds": ["other"]}')).toBe(false);
      });
    });

    describe('typeIds filter', () => {
      it('should match when task type is in filter', () => {
        const filter: KanbanColumnFilter = { typeIds: ['type-bug', 'type-feature'] };
        expect(matchesFilter(sampleTask, filter)).toBe(true);
      });

      it('should not match when task type is not in filter', () => {
        const filter: KanbanColumnFilter = { typeIds: ['type-feature', 'type-chore'] };
        expect(matchesFilter(sampleTask, filter)).toBe(false);
      });

      it('should not match when task has no type and sentinel is not in filter', () => {
        const taskNoType: FilterableTask = { ...sampleTask, typeId: null };
        const filter: KanbanColumnFilter = { typeIds: ['type-bug'] };
        expect(matchesFilter(taskNoType, filter)).toBe(false);
      });

      it('should match untyped task when __no_type__ sentinel is in typeIds', () => {
        const taskNoType: FilterableTask = { ...sampleTask, typeId: null };
        const filter: KanbanColumnFilter = { typeIds: [KANBAN_NO_TYPE_SENTINEL] };
        expect(matchesFilter(taskNoType, filter)).toBe(true);
      });

      it('should match untyped task when __no_type__ sentinel is mixed with real types', () => {
        const taskNoType: FilterableTask = { ...sampleTask, typeId: null };
        const filter: KanbanColumnFilter = { typeIds: ['type-bug', KANBAN_NO_TYPE_SENTINEL] };
        expect(matchesFilter(taskNoType, filter)).toBe(true);
      });

      it('should match typed task normally when __no_type__ sentinel is also present', () => {
        const filter: KanbanColumnFilter = { typeIds: ['type-bug', KANBAN_NO_TYPE_SENTINEL] };
        expect(matchesFilter(sampleTask, filter)).toBe(true);
      });

      it('should not match typed task when only __no_type__ sentinel is in filter', () => {
        const filter: KanbanColumnFilter = { typeIds: [KANBAN_NO_TYPE_SENTINEL] };
        expect(matchesFilter(sampleTask, filter)).toBe(false);
      });
    });

    describe('priorities filter', () => {
      it('should match when task priority is in filter', () => {
        const filter: KanbanColumnFilter = { priorities: [2, 3, 4] };
        expect(matchesFilter(sampleTask, filter)).toBe(true);
      });

      it('should not match when task priority is not in filter', () => {
        const filter: KanbanColumnFilter = { priorities: [1, 5] };
        expect(matchesFilter(sampleTask, filter)).toBe(false);
      });
    });

    describe('hasBlockers filter', () => {
      it('should match when hasBlockers matches', () => {
        expect(matchesFilter(sampleTask, { hasBlockers: false })).toBe(true);
        expect(
          matchesFilter({ ...sampleTask, hasUncompletedBlockers: true }, { hasBlockers: true })
        ).toBe(true);
      });

      it('should not match when hasBlockers does not match', () => {
        expect(matchesFilter(sampleTask, { hasBlockers: true })).toBe(false);
      });
    });

    describe('isTerminal filter', () => {
      it('should match when isTerminal matches', () => {
        expect(matchesFilter(sampleTask, { isTerminal: false })).toBe(true);
        expect(matchesFilter({ ...sampleTask, isTerminal: true }, { isTerminal: true })).toBe(true);
      });

      it('should not match when isTerminal does not match', () => {
        expect(matchesFilter(sampleTask, { isTerminal: true })).toBe(false);
      });
    });

    describe('combined filters (AND logic)', () => {
      it('should match when all criteria match', () => {
        const filter: KanbanColumnFilter = {
          stateIds: ['state-1'],
          typeIds: ['type-bug'],
          priorities: [3],
          hasBlockers: false,
        };
        expect(matchesFilter(sampleTask, filter)).toBe(true);
      });

      it('should not match when one criterion fails', () => {
        const filter: KanbanColumnFilter = {
          stateIds: ['state-1'],
          typeIds: ['type-bug'],
          priorities: [5], // Task has priority 3
        };
        expect(matchesFilter(sampleTask, filter)).toBe(false);
      });

      it('should not match when multiple criteria fail', () => {
        const filter: KanbanColumnFilter = {
          stateIds: ['other-state'],
          priorities: [5],
        };
        expect(matchesFilter(sampleTask, filter)).toBe(false);
      });
    });
  });

  describe('countMatchingCriteria', () => {
    describe('with no filter', () => {
      it('should return 0 for undefined filter', () => {
        expect(countMatchingCriteria(sampleTask, undefined)).toBe(0);
      });

      it('should return 0 for empty string filter', () => {
        expect(countMatchingCriteria(sampleTask, '')).toBe(0);
      });

      it('should return 0 for empty object filter', () => {
        expect(countMatchingCriteria(sampleTask, {})).toBe(0);
      });
    });

    describe('with non-matching filter', () => {
      it('should return -1 when task does not match filter', () => {
        const filter: KanbanColumnFilter = { stateIds: ['other-state'] };
        expect(countMatchingCriteria(sampleTask, filter)).toBe(-1);
      });

      it('should return -1 when any criterion fails', () => {
        const filter: KanbanColumnFilter = {
          stateIds: ['state-1'], // matches
          priorities: [5], // does not match (task has priority 3)
        };
        expect(countMatchingCriteria(sampleTask, filter)).toBe(-1);
      });
    });

    describe('counting matching criteria', () => {
      it('should return 1 for single matching criterion', () => {
        expect(countMatchingCriteria(sampleTask, { stateIds: ['state-1'] })).toBe(1);
        expect(countMatchingCriteria(sampleTask, { typeIds: ['type-bug'] })).toBe(1);
        expect(countMatchingCriteria(sampleTask, { priorities: [3] })).toBe(1);
        expect(countMatchingCriteria(sampleTask, { hasBlockers: false })).toBe(1);
        expect(countMatchingCriteria(sampleTask, { isTerminal: false })).toBe(1);
      });

      it('should return 2 for two matching criteria', () => {
        const filter: KanbanColumnFilter = {
          stateIds: ['state-1'],
          typeIds: ['type-bug'],
        };
        expect(countMatchingCriteria(sampleTask, filter)).toBe(2);
      });

      it('should return 3 for three matching criteria', () => {
        const filter: KanbanColumnFilter = {
          stateIds: ['state-1'],
          typeIds: ['type-bug'],
          priorities: [3],
        };
        expect(countMatchingCriteria(sampleTask, filter)).toBe(3);
      });

      it('should return 5 for all matching criteria', () => {
        const filter: KanbanColumnFilter = {
          stateIds: ['state-1'],
          typeIds: ['type-bug'],
          priorities: [3],
          hasBlockers: false,
          isTerminal: false,
        };
        expect(countMatchingCriteria(sampleTask, filter)).toBe(5);
      });

      it('should work with JSON string filter', () => {
        expect(countMatchingCriteria(sampleTask, '{"stateIds": ["state-1"]}')).toBe(1);
        expect(countMatchingCriteria(sampleTask, '{"stateIds": ["other"]}')).toBe(-1);
      });
    });

    describe('most-specific-match use case', () => {
      // Simulate the "Ad Hoc" board scenario:
      // - "All" column: no filter (score 0)
      // - "Has Blocker" column: hasBlockers: true (score 1)
      // - "Done" column: isTerminal: true (score 1)

      const allFilter: KanbanColumnFilter = {};
      const hasBlockerFilter: KanbanColumnFilter = { hasBlockers: true };
      const doneFilter: KanbanColumnFilter = { isTerminal: true };

      it('regular task should match All (0) but not others (-1)', () => {
        const regularTask: FilterableTask = {
          stateId: 'todo',
          typeId: null,
          priority: 3,
          hasUncompletedBlockers: false,
          isTerminal: false,
        };
        expect(countMatchingCriteria(regularTask, allFilter)).toBe(0);
        expect(countMatchingCriteria(regularTask, hasBlockerFilter)).toBe(-1);
        expect(countMatchingCriteria(regularTask, doneFilter)).toBe(-1);
      });

      it('blocked task should prefer Has Blocker (1) over All (0)', () => {
        const blockedTask: FilterableTask = {
          stateId: 'todo',
          typeId: null,
          priority: 3,
          hasUncompletedBlockers: true,
          isTerminal: false,
        };
        expect(countMatchingCriteria(blockedTask, allFilter)).toBe(0);
        expect(countMatchingCriteria(blockedTask, hasBlockerFilter)).toBe(1);
        expect(countMatchingCriteria(blockedTask, doneFilter)).toBe(-1);
      });

      it('done task should prefer Done (1) over All (0)', () => {
        const doneTask: FilterableTask = {
          stateId: 'done',
          typeId: null,
          priority: 3,
          hasUncompletedBlockers: false,
          isTerminal: true,
        };
        expect(countMatchingCriteria(doneTask, allFilter)).toBe(0);
        expect(countMatchingCriteria(doneTask, hasBlockerFilter)).toBe(-1);
        expect(countMatchingCriteria(doneTask, doneFilter)).toBe(1);
      });

      it('done + blocked task should have equal score for both specific columns', () => {
        const doneBlockedTask: FilterableTask = {
          stateId: 'done',
          typeId: null,
          priority: 3,
          hasUncompletedBlockers: true,
          isTerminal: true,
        };
        expect(countMatchingCriteria(doneBlockedTask, allFilter)).toBe(0);
        expect(countMatchingCriteria(doneBlockedTask, hasBlockerFilter)).toBe(1);
        expect(countMatchingCriteria(doneBlockedTask, doneFilter)).toBe(1);
        // Equal scores - first column wins (implementation detail)
      });
    });
  });

  describe('createEmptyFilter', () => {
    it('should return an empty object', () => {
      const filter = createEmptyFilter();
      expect(filter).toEqual({});
    });

    it('should be considered empty by isFilterEmpty', () => {
      expect(isFilterEmpty(createEmptyFilter())).toBe(true);
    });
  });
});
