// Jest is used in the shared package
import {
  matchesFilter,
  matchesTransition,
  parseFilter,
  serializeFilter,
  isFilterEmpty,
  createEmptyFilter,
  countMatchingCriteria,
  isTransitionFilterOrphaned,
  KANBAN_NO_TYPE_SENTINEL,
  type FilterableTask,
  type KanbanColumnFilter,
  type BlockerFilterValue,
  type TransitionFilter,
  type ProjectEntityRefs,
} from '../kanban-filter.js';

describe('kanban-filter', () => {
  // Sample tasks for testing
  const sampleTask: FilterableTask = {
    stateId: 'state-1',
    typeId: 'type-bug',
    priority: 3,
    hasUncompletedBlockers: false,
    blockerCount: 0,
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

    describe('backward compatibility migration', () => {
      it('should migrate hasBlockers: true → blockerFilter: [has-uncompleted]', () => {
        const filter = parseFilter('{"hasBlockers": true}');
        expect(filter).toEqual({ blockerFilter: ['has-uncompleted'] });
      });

      it('should migrate hasBlockers: false → blockerFilter: [none, all-completed]', () => {
        const filter = parseFilter('{"hasBlockers": false}');
        expect(filter).toEqual({ blockerFilter: ['none', 'all-completed'] });
      });

      it('should migrate hasBlockers alongside other criteria', () => {
        const filter = parseFilter('{"stateIds": ["s1"], "hasBlockers": true}');
        expect(filter).toEqual({ stateIds: ['s1'], blockerFilter: ['has-uncompleted'] });
      });

      it('should not modify modern blockerFilter filters', () => {
        const filter = parseFilter('{"blockerFilter": ["none"]}');
        expect(filter).toEqual({ blockerFilter: ['none'] });
      });

      it('should return null for filter with only empty blockerFilter array', () => {
        expect(parseFilter('{"blockerFilter": []}')).toBeNull();
      });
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

    it('should return false for filter with blockerFilter', () => {
      expect(isFilterEmpty({ blockerFilter: ['none'] as BlockerFilterValue[] })).toBe(false);
    });

    it('should return true for filter with empty blockerFilter array', () => {
      expect(isFilterEmpty({ blockerFilter: [] })).toBe(true);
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

      describe('multi-type task matching (task.typeIds array)', () => {
        it('should match multi-type task when any of its typeIds are in the filter', () => {
          const multiTypeTask: FilterableTask = {
            ...sampleTask,
            typeIds: ['type-bug', 'type-quality'],
          };
          const filter: KanbanColumnFilter = { typeIds: ['type-quality'] };
          expect(matchesFilter(multiTypeTask, filter)).toBe(true);
        });

        it('should not match multi-type task when none of its typeIds are in the filter', () => {
          const multiTypeTask: FilterableTask = {
            ...sampleTask,
            typeIds: ['type-bug', 'type-quality'],
          };
          const filter: KanbanColumnFilter = { typeIds: ['type-feature'] };
          expect(matchesFilter(multiTypeTask, filter)).toBe(false);
        });

        it('should match multi-type task with __no_type__ sentinel when task has no types', () => {
          const noTypeTask: FilterableTask = { ...sampleTask, typeId: null, typeIds: [] };
          const filter: KanbanColumnFilter = { typeIds: [KANBAN_NO_TYPE_SENTINEL] };
          expect(matchesFilter(noTypeTask, filter)).toBe(true);
        });

        it('should not match multi-type task with __no_type__ sentinel when task has types', () => {
          const multiTypeTask: FilterableTask = {
            ...sampleTask,
            typeIds: ['type-bug'],
          };
          const filter: KanbanColumnFilter = { typeIds: [KANBAN_NO_TYPE_SENTINEL] };
          expect(matchesFilter(multiTypeTask, filter)).toBe(false);
        });
      });
    });

    describe('tagIds filter (hashtag-based)', () => {
      it('should match task containing all specified hashtags', () => {
        const taggedTask: FilterableTask = {
          ...sampleTask,
          hashtags: ['#urgent', '#ios'],
        };
        const filter: KanbanColumnFilter = { tagIds: ['#urgent'] };
        expect(matchesFilter(taggedTask, filter)).toBe(true);
      });

      it('should match task when all filter tags are present (AND across tags)', () => {
        const taggedTask: FilterableTask = {
          ...sampleTask,
          hashtags: ['#urgent', '#ios', '#blocking'],
        };
        const filter: KanbanColumnFilter = { tagIds: ['#urgent', '#ios'] };
        expect(matchesFilter(taggedTask, filter)).toBe(true);
      });

      it('should not match task missing any of the filter tags', () => {
        const taggedTask: FilterableTask = {
          ...sampleTask,
          hashtags: ['#urgent'],
        };
        const filter: KanbanColumnFilter = { tagIds: ['#urgent', '#ios'] };
        expect(matchesFilter(taggedTask, filter)).toBe(false);
      });

      it('should not match task with no hashtags when tagIds filter is set', () => {
        const untaggedTask: FilterableTask = { ...sampleTask, hashtags: [] };
        const filter: KanbanColumnFilter = { tagIds: ['#urgent'] };
        expect(matchesFilter(untaggedTask, filter)).toBe(false);
      });

      it('should match when task has tags and no tagIds filter is set', () => {
        const taggedTask: FilterableTask = { ...sampleTask, hashtags: ['#urgent'] };
        expect(matchesFilter(taggedTask, {})).toBe(true);
      });

      it('tagIds filter combines with typeIds filter via AND', () => {
        const task: FilterableTask = {
          ...sampleTask,
          typeIds: ['type-bug'],
          hashtags: ['#urgent'],
        };
        // both criteria match → true
        expect(matchesFilter(task, { typeIds: ['type-bug'], tagIds: ['#urgent'] })).toBe(true);
        // type matches but tag doesn't → false
        expect(matchesFilter(task, { typeIds: ['type-bug'], tagIds: ['#ios'] })).toBe(false);
        // tag matches but type doesn't → false
        expect(matchesFilter(task, { typeIds: ['type-feature'], tagIds: ['#urgent'] })).toBe(false);
      });

      it('parseFilter should parse tagIds field', () => {
        const filter = parseFilter('{"tagIds": ["#urgent", "#ios"]}');
        expect(filter).toEqual({ tagIds: ['#urgent', '#ios'] });
      });

      it('parseFilter should reject filter with only empty tagIds', () => {
        expect(parseFilter('{"tagIds": []}')).toBeNull();
      });
    });

    describe('excludeTagIds filter (hashtag-based)', () => {
      const tagged = (hashtags: string[]): FilterableTask => ({ ...sampleTask, hashtags });

      it('should not match a task that has an excluded hashtag', () => {
        expect(matchesFilter(tagged(['#urgent', '#ios']), { excludeTagIds: ['#ios'] })).toBe(false);
      });

      it('should not match when any one of several excluded hashtags is present', () => {
        expect(matchesFilter(tagged(['#ios']), { excludeTagIds: ['#urgent', '#ios'] })).toBe(false);
      });

      it('should match a task that has none of the excluded hashtags', () => {
        expect(matchesFilter(tagged(['#urgent']), { excludeTagIds: ['#ios'] })).toBe(true);
      });

      it('should match a task with no hashtags', () => {
        expect(
          matchesFilter({ ...sampleTask, hashtags: undefined }, { excludeTagIds: ['#ios'] })
        ).toBe(true);
      });

      it('combines with tagIds via AND', () => {
        const filter: KanbanColumnFilter = { tagIds: ['#urgent'], excludeTagIds: ['#ios'] };
        expect(matchesFilter(tagged(['#urgent']), filter)).toBe(true);
        expect(matchesFilter(tagged(['#urgent', '#ios']), filter)).toBe(false);
        expect(matchesFilter(tagged(['#ios']), filter)).toBe(false);
      });

      it('is not an empty filter and counts as one criterion', () => {
        const filter: KanbanColumnFilter = { excludeTagIds: ['#ios'] };
        expect(isFilterEmpty(filter)).toBe(false);
        expect(countMatchingCriteria(tagged(['#urgent']), filter)).toBe(1);
        expect(countMatchingCriteria(tagged(['#ios']), filter)).toBe(-1);
      });

      it('parseFilter should parse a filter with only excludeTagIds', () => {
        expect(parseFilter('{"excludeTagIds": ["#ios"]}')).toEqual({ excludeTagIds: ['#ios'] });
      });

      it('parseFilter should reject filter with only empty excludeTagIds', () => {
        expect(parseFilter('{"excludeTagIds": []}')).toBeNull();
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

    describe('blockerFilter', () => {
      const noBlockersTask: FilterableTask = {
        ...sampleTask,
        blockerCount: 0,
        hasUncompletedBlockers: false,
      };
      const allCompletedTask: FilterableTask = {
        ...sampleTask,
        blockerCount: 2,
        hasUncompletedBlockers: false,
      };
      const hasUncompletedTask: FilterableTask = {
        ...sampleTask,
        blockerCount: 1,
        hasUncompletedBlockers: true,
      };

      it('should match none: task with no blockers', () => {
        const filter: KanbanColumnFilter = { blockerFilter: ['none' as BlockerFilterValue] };
        expect(matchesFilter(noBlockersTask, filter)).toBe(true);
        expect(matchesFilter(allCompletedTask, filter)).toBe(false);
        expect(matchesFilter(hasUncompletedTask, filter)).toBe(false);
      });

      it('should match all-completed: task with blockers all in terminal state', () => {
        const filter: KanbanColumnFilter = {
          blockerFilter: ['all-completed' as BlockerFilterValue],
        };
        expect(matchesFilter(noBlockersTask, filter)).toBe(false);
        expect(matchesFilter(allCompletedTask, filter)).toBe(true);
        expect(matchesFilter(hasUncompletedTask, filter)).toBe(false);
      });

      it('should match has-uncompleted: task with at least one uncompleted blocker', () => {
        const filter: KanbanColumnFilter = {
          blockerFilter: ['has-uncompleted' as BlockerFilterValue],
        };
        expect(matchesFilter(noBlockersTask, filter)).toBe(false);
        expect(matchesFilter(allCompletedTask, filter)).toBe(false);
        expect(matchesFilter(hasUncompletedTask, filter)).toBe(true);
      });

      it('should apply OR logic within blockerFilter array', () => {
        const filter: KanbanColumnFilter = {
          blockerFilter: ['none', 'all-completed'] as BlockerFilterValue[],
        };
        expect(matchesFilter(noBlockersTask, filter)).toBe(true);
        expect(matchesFilter(allCompletedTask, filter)).toBe(true);
        expect(matchesFilter(hasUncompletedTask, filter)).toBe(false);
      });

      it('all three values match any task', () => {
        const filter: KanbanColumnFilter = {
          blockerFilter: ['none', 'all-completed', 'has-uncompleted'] as BlockerFilterValue[],
        };
        expect(matchesFilter(noBlockersTask, filter)).toBe(true);
        expect(matchesFilter(allCompletedTask, filter)).toBe(true);
        expect(matchesFilter(hasUncompletedTask, filter)).toBe(true);
      });

      it('should not apply filter when blockerFilter is undefined', () => {
        expect(matchesFilter(noBlockersTask, {})).toBe(true);
        expect(matchesFilter(allCompletedTask, {})).toBe(true);
        expect(matchesFilter(hasUncompletedTask, {})).toBe(true);
      });

      it('should not apply filter when blockerFilter is empty array', () => {
        const filter: KanbanColumnFilter = { blockerFilter: [] };
        expect(matchesFilter(noBlockersTask, filter)).toBe(true);
        expect(matchesFilter(allCompletedTask, filter)).toBe(true);
        expect(matchesFilter(hasUncompletedTask, filter)).toBe(true);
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
          blockerFilter: ['none'] as BlockerFilterValue[],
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
        expect(
          countMatchingCriteria(sampleTask, {
            blockerFilter: ['none'] as BlockerFilterValue[],
          })
        ).toBe(1);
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
          blockerFilter: ['none'] as BlockerFilterValue[],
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
      // - "Has Uncompleted Blocker" column: blockerFilter: ['has-uncompleted'] (score 1)
      // - "Done" column: isTerminal: true (score 1)

      const allFilter: KanbanColumnFilter = {};
      const hasBlockerFilter: KanbanColumnFilter = {
        blockerFilter: ['has-uncompleted'] as BlockerFilterValue[],
      };
      const doneFilter: KanbanColumnFilter = { isTerminal: true };

      it('regular task should match All (0) but not others (-1)', () => {
        const regularTask: FilterableTask = {
          stateId: 'todo',
          typeId: null,
          priority: 3,
          hasUncompletedBlockers: false,
          blockerCount: 0,
          isTerminal: false,
        };
        expect(countMatchingCriteria(regularTask, allFilter)).toBe(0);
        expect(countMatchingCriteria(regularTask, hasBlockerFilter)).toBe(-1);
        expect(countMatchingCriteria(regularTask, doneFilter)).toBe(-1);
      });

      it('blocked task should prefer Has Uncompleted Blocker (1) over All (0)', () => {
        const blockedTask: FilterableTask = {
          stateId: 'todo',
          typeId: null,
          priority: 3,
          hasUncompletedBlockers: true,
          blockerCount: 1,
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
          blockerCount: 0,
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
          blockerCount: 1,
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

  describe('subtree criterion (subtreeTaskId)', () => {
    const inTree: FilterableTask = { ...sampleTask, taskId: 'child', ancestorIds: ['root', 'mid'] };

    it('matches the subtree root itself', () => {
      const root: FilterableTask = { ...sampleTask, taskId: 'mid', ancestorIds: ['root'] };
      expect(matchesFilter(root, { subtreeTaskId: 'mid' })).toBe(true);
    });

    it('matches descendants via ancestorIds', () => {
      expect(matchesFilter(inTree, { subtreeTaskId: 'mid' })).toBe(true);
      expect(matchesFilter(inTree, { subtreeTaskId: 'root' })).toBe(true);
    });

    it('does not match tasks outside the subtree', () => {
      const other: FilterableTask = { ...sampleTask, taskId: 'other', ancestorIds: ['root'] };
      expect(matchesFilter(other, { subtreeTaskId: 'mid' })).toBe(false);
    });

    it('does not match tasks with no taskId/ancestorIds info', () => {
      expect(matchesFilter(sampleTask, { subtreeTaskId: 'mid' })).toBe(false);
    });

    it('ANDs with other criteria', () => {
      expect(matchesFilter(inTree, { subtreeTaskId: 'mid', stateIds: ['state-2'] })).toBe(false);
      expect(matchesFilter(inTree, { subtreeTaskId: 'mid', stateIds: ['state-1'] })).toBe(true);
    });

    it('survives parseFilter when it is the only criterion', () => {
      expect(parseFilter('{"subtreeTaskId":"mid"}')).toEqual({ subtreeTaskId: 'mid' });
    });

    it('is not considered empty and counts as a criterion', () => {
      expect(isFilterEmpty({ subtreeTaskId: 'mid' })).toBe(false);
      expect(countMatchingCriteria(inTree, { subtreeTaskId: 'mid' })).toBe(1);
      expect(countMatchingCriteria(inTree, { subtreeTaskId: 'mid', stateIds: ['state-1'] })).toBe(
        2
      );
      expect(countMatchingCriteria(sampleTask, { subtreeTaskId: 'mid' })).toBe(-1);
    });

    it('treats an empty-string subtreeTaskId as no criterion', () => {
      expect(isFilterEmpty({ subtreeTaskId: '' })).toBe(true);
      expect(matchesFilter(sampleTask, { subtreeTaskId: '' })).toBe(true);
    });
  });

  describe('date criteria (created/modified after/before)', () => {
    const task: FilterableTask = { ...sampleTask, createdAt: 1000, modifiedAt: 2000 };

    it('createdAfter is inclusive, createdBefore is exclusive', () => {
      expect(matchesFilter(task, { createdAfter: 1000 })).toBe(true);
      expect(matchesFilter(task, { createdAfter: 1001 })).toBe(false);
      expect(matchesFilter(task, { createdBefore: 1000 })).toBe(false);
      expect(matchesFilter(task, { createdBefore: 1001 })).toBe(true);
    });

    it('modifiedAfter is inclusive, modifiedBefore is exclusive', () => {
      expect(matchesFilter(task, { modifiedAfter: 2000 })).toBe(true);
      expect(matchesFilter(task, { modifiedAfter: 2001 })).toBe(false);
      expect(matchesFilter(task, { modifiedBefore: 2000 })).toBe(false);
      expect(matchesFilter(task, { modifiedBefore: 2001 })).toBe(true);
    });

    it('supports a range', () => {
      expect(matchesFilter(task, { createdAfter: 500, createdBefore: 1500 })).toBe(true);
      expect(matchesFilter(task, { createdAfter: 1500, createdBefore: 2500 })).toBe(false);
    });

    it('does not match when the task lacks the timestamp', () => {
      expect(matchesFilter(sampleTask, { createdAfter: 0 })).toBe(false);
      expect(matchesFilter(sampleTask, { modifiedBefore: 9999 })).toBe(false);
    });

    it('treats 0 as a real bound', () => {
      expect(matchesFilter({ ...sampleTask, createdAt: 5 }, { createdBefore: 0 })).toBe(false);
      expect(isFilterEmpty({ createdAfter: 0 })).toBe(false);
    });

    it('survives parseFilter when date-only', () => {
      expect(parseFilter('{"modifiedAfter":123}')).toEqual({ modifiedAfter: 123 });
    });

    it('counts each date field as one criterion', () => {
      expect(countMatchingCriteria(task, { createdAfter: 500 })).toBe(1);
      expect(countMatchingCriteria(task, { createdAfter: 500, modifiedBefore: 9999 })).toBe(2);
      expect(countMatchingCriteria(task, { createdAfter: 5000 })).toBe(-1);
    });
  });

  describe('relative date criteria (createdWithinDays/modifiedWithinDays)', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const NOW = 1_700_000_000_000;

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('matches a task created exactly N days ago (rolling window is inclusive)', () => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
      const task: FilterableTask = { ...sampleTask, createdAt: NOW - 7 * DAY };
      expect(matchesFilter(task, { createdWithinDays: 7 })).toBe(true);
    });

    it('does not match a task created more than N days ago', () => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
      const task: FilterableTask = { ...sampleTask, createdAt: NOW - 7 * DAY - 1 };
      expect(matchesFilter(task, { createdWithinDays: 7 })).toBe(false);
    });

    it('matches a task created less than N days ago', () => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
      const task: FilterableTask = { ...sampleTask, createdAt: NOW - 1 * DAY };
      expect(matchesFilter(task, { createdWithinDays: 7 })).toBe(true);
    });

    it('recomputes the window against the current Date.now(), not a stored cutoff', () => {
      const task: FilterableTask = { ...sampleTask, createdAt: NOW - 3 * DAY };

      jest.spyOn(Date, 'now').mockReturnValue(NOW);
      expect(matchesFilter(task, { createdWithinDays: 7 })).toBe(true);

      jest.spyOn(Date, 'now').mockReturnValue(NOW + 10 * DAY);
      expect(matchesFilter(task, { createdWithinDays: 7 })).toBe(false);
    });

    it('modifiedWithinDays behaves the same way as createdWithinDays', () => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
      const recentlyModified: FilterableTask = { ...sampleTask, modifiedAt: NOW - 2 * DAY };
      const staleModified: FilterableTask = { ...sampleTask, modifiedAt: NOW - 30 * DAY };
      expect(matchesFilter(recentlyModified, { modifiedWithinDays: 7 })).toBe(true);
      expect(matchesFilter(staleModified, { modifiedWithinDays: 7 })).toBe(false);
    });

    it('does not match when the task lacks the relevant timestamp', () => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
      expect(matchesFilter(sampleTask, { createdWithinDays: 7 })).toBe(false);
      expect(matchesFilter(sampleTask, { modifiedWithinDays: 7 })).toBe(false);
    });

    it('approximates "completed in the last N days" via isTerminal + modifiedWithinDays (AND)', () => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
      const filter: KanbanColumnFilter = { isTerminal: true, modifiedWithinDays: 7 };
      const recentlyCompleted: FilterableTask = {
        ...sampleTask,
        isTerminal: true,
        modifiedAt: NOW - 2 * DAY,
      };
      const staleCompleted: FilterableTask = {
        ...sampleTask,
        isTerminal: true,
        modifiedAt: NOW - 30 * DAY,
      };
      const recentButNotTerminal: FilterableTask = {
        ...sampleTask,
        isTerminal: false,
        modifiedAt: NOW - 2 * DAY,
      };
      expect(matchesFilter(recentlyCompleted, filter)).toBe(true);
      expect(matchesFilter(staleCompleted, filter)).toBe(false);
      expect(matchesFilter(recentButNotTerminal, filter)).toBe(false);
    });

    it('can be mixed with an absolute date criterion on the same filter (AND)', () => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
      const task: FilterableTask = {
        ...sampleTask,
        createdAt: NOW - 2 * DAY,
        modifiedAt: NOW - 1 * DAY,
      };
      const filter: KanbanColumnFilter = { createdWithinDays: 7, modifiedAfter: NOW - 5 * DAY };
      expect(matchesFilter(task, filter)).toBe(true);
      expect(matchesFilter(task, { createdWithinDays: 7, modifiedAfter: NOW })).toBe(false);
    });

    it('survives parseFilter when it is the only criterion', () => {
      expect(parseFilter('{"createdWithinDays":7}')).toEqual({ createdWithinDays: 7 });
      expect(parseFilter('{"modifiedWithinDays":30}')).toEqual({ modifiedWithinDays: 30 });
    });

    it('is not considered empty by isFilterEmpty', () => {
      expect(isFilterEmpty({ createdWithinDays: 7 })).toBe(false);
      expect(isFilterEmpty({ modifiedWithinDays: 7 })).toBe(false);
    });

    it('counts each field as one criterion in countMatchingCriteria', () => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
      const task: FilterableTask = {
        ...sampleTask,
        createdAt: NOW - 1 * DAY,
        modifiedAt: NOW - 1 * DAY,
      };
      expect(countMatchingCriteria(task, { createdWithinDays: 7 })).toBe(1);
      expect(countMatchingCriteria(task, { createdWithinDays: 7, modifiedWithinDays: 7 })).toBe(2);
      expect(countMatchingCriteria(task, { createdWithinDays: 0 })).toBe(-1);
    });
  });

  describe('matchesTransition', () => {
    const todo: FilterableTask = {
      stateId: 'state-todo',
      typeId: 'type-apply',
      priority: 3,
      hasUncompletedBlockers: false,
      blockerCount: 0,
      isTerminal: false,
    };
    const inProgress: FilterableTask = { ...todo, stateId: 'state-in-progress' };

    it('matches when from is omitted (any prior state qualifies) and to matches', () => {
      const filter: TransitionFilter = { to: { stateIds: ['state-todo'] } };
      expect(matchesTransition(inProgress, todo, filter)).toBe(true);
    });

    it('does not match when from is omitted but to does not match', () => {
      const filter: TransitionFilter = { to: { stateIds: ['state-todo'] } };
      expect(matchesTransition(inProgress, inProgress, filter)).toBe(false);
    });

    it('matches when to is omitted (any resulting state qualifies) and before does not match from', () => {
      const filter: TransitionFilter = { from: { stateIds: ['state-todo'] } };
      expect(matchesTransition(inProgress, todo, filter)).toBe(true);
    });

    it('does not match when to is omitted but before already matches from', () => {
      const filter: TransitionFilter = { from: { stateIds: ['state-todo'] } };
      expect(matchesTransition(todo, inProgress, filter)).toBe(false);
    });

    it('matches when both from and to are omitted', () => {
      expect(matchesTransition(inProgress, todo, {})).toBe(true);
    });

    it('fires when before does not fully match the criteria but after does (single shared criteria set)', () => {
      // The common case from the original request: one set of criteria used for
      // both from and to — fires only once the task newly satisfies it.
      const criteria: KanbanColumnFilter = { stateIds: ['state-todo'], typeIds: ['type-apply'] };
      const filter: TransitionFilter = { from: criteria, to: criteria };
      const beforeWrongState = { ...todo, stateId: 'state-in-progress' };
      expect(matchesTransition(beforeWrongState, todo, filter)).toBe(true);
    });

    it('does not fire when before already matches from, even though after still matches to', () => {
      const filter: TransitionFilter = {
        from: { stateIds: ['state-todo'] },
        to: { stateIds: ['state-todo'] },
      };
      // before (todo) already matches `from`, so no real transition happened
      expect(matchesTransition(todo, todo, filter)).toBe(false);
    });

    it('treats task creation (beforeTask=null) as not matching any non-empty from filter', () => {
      const filter: TransitionFilter = { from: { stateIds: ['state-todo'] }, to: {} };
      expect(matchesTransition(null, todo, filter)).toBe(true);
    });

    it('treats task creation (beforeTask=null) the same as "any prior state qualifies" when from is omitted', () => {
      expect(matchesTransition(null, todo, { to: { stateIds: ['state-todo'] } })).toBe(true);
      expect(matchesTransition(null, todo, {})).toBe(true);
      // the `to` condition still applies on creation — it isn't bypassed
      expect(matchesTransition(null, inProgress, { to: { stateIds: ['state-todo'] } })).toBe(false);
    });

    it('applies AND-across-criteria semantics within to, matching matchesFilter()', () => {
      const filter: TransitionFilter = {
        from: { stateIds: ['state-todo'] },
        to: { stateIds: ['state-todo'], typeIds: ['type-apply'] },
      };
      expect(matchesTransition(inProgress, todo, filter)).toBe(true);
      // after has the right state but wrong type -> to-filter criteria don't all match
      expect(matchesTransition(inProgress, { ...todo, typeId: 'type-other' }, filter)).toBe(false);
    });
  });

  describe('isTransitionFilterOrphaned', () => {
    const refs: ProjectEntityRefs = {
      stateIds: new Set(['state-todo', 'state-in-progress']),
      typeIds: new Set(['type-apply', 'type-other']),
    };

    it('is false when every referenced state/type id still exists', () => {
      const filter: TransitionFilter = {
        from: { stateIds: ['state-todo'] },
        to: { stateIds: ['state-in-progress'], typeIds: ['type-apply'] },
      };
      expect(isTransitionFilterOrphaned(filter, refs)).toBe(false);
    });

    it('is true when the to-filter references a deleted state id', () => {
      const filter: TransitionFilter = { to: { stateIds: ['state-deleted'] } };
      expect(isTransitionFilterOrphaned(filter, refs)).toBe(true);
    });

    it('is true when the from-filter references a deleted state id', () => {
      const filter: TransitionFilter = { from: { stateIds: ['state-deleted'] } };
      expect(isTransitionFilterOrphaned(filter, refs)).toBe(true);
    });

    it('is true when a type id no longer exists', () => {
      const filter: TransitionFilter = { to: { typeIds: ['type-deleted'] } };
      expect(isTransitionFilterOrphaned(filter, refs)).toBe(true);
    });

    it('is still true (not double-counted) when the same deleted id appears in both from and to', () => {
      const filter: TransitionFilter = {
        from: { stateIds: ['state-deleted'] },
        to: { stateIds: ['state-deleted'] },
      };
      expect(isTransitionFilterOrphaned(filter, refs)).toBe(true);
    });

    it('ignores the "no type" sentinel, which never corresponds to a real type id', () => {
      const filter: TransitionFilter = { to: { typeIds: [KANBAN_NO_TYPE_SENTINEL] } };
      expect(isTransitionFilterOrphaned(filter, refs)).toBe(false);
    });

    it('is false for an empty filter', () => {
      expect(isTransitionFilterOrphaned({}, refs)).toBe(false);
    });
  });
});
