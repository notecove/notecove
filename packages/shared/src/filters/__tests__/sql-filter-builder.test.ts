/**
 * SQL Filter Builder Tests
 *
 * Tests for translating FilterConfig into parameterized SQL WHERE clauses.
 * All tests verify that user data is NEVER interpolated into SQL strings.
 */

import { buildFilterSQL, type FilterResult } from '../sql-filter-builder';
import type { FilterConfig } from '../../types/smart-folder-types';
import { DEFAULT_FILTER_CONFIG } from '../../types/smart-folder-types';

// Helper to create a FilterConfig with overrides
function createFilter(overrides: Partial<FilterConfig> = {}): FilterConfig {
  return { ...DEFAULT_FILTER_CONFIG, ...overrides };
}

describe('SQL Filter Builder', () => {
  describe('basic filter structure', () => {
    it('should return valid SQL for default config', () => {
      const result = buildFilterSQL(createFilter());

      expect(result.where).toBeTruthy();
      expect(result.params).toBeInstanceOf(Array);
      // Default config filters for notes, non-deleted
      expect(result.where).toContain('deleted');
    });

    it('should always exclude deleted items', () => {
      const result = buildFilterSQL(createFilter());

      expect(result.where).toContain('deleted = 0');
    });

    it('should use parameterized queries (no string interpolation)', () => {
      const result = buildFilterSQL(
        createFilter({
          textSearch: "Robert'; DROP TABLE notes;--",
          folderIds: ["evil-id'; DROP TABLE notes;--"],
        })
      );

      // SQL WHERE uses ? placeholders — user data never interpolated into SQL
      expect(result.where).not.toContain('Robert');
      expect(result.where).not.toContain('DROP TABLE');
      // The bound FTS5 query expression wraps special-char tokens in double-quotes;
      // the dangerous string is sanitized per-word, not passed raw.
      const ftsParam = result.params.find((p) => typeof p === 'string' && p.includes('Robert')) as
        | string
        | undefined;
      expect(ftsParam).toBeDefined();
      // The raw injection string must not appear verbatim in the FTS expression
      expect(ftsParam).not.toBe("Robert'; DROP TABLE notes;--");
    });
  });

  describe('item type filtering', () => {
    it('should filter for notes only', () => {
      const result = buildFilterSQL(createFilter({ itemTypes: ['note'] }));

      // Notes only: notes that are NOT tasks
      expect(result.where).toBeTruthy();
      expect(result.itemTypes).toEqual(['note']);
    });

    it('should filter for tasks only', () => {
      const result = buildFilterSQL(createFilter({ itemTypes: ['task'] }));

      expect(result.itemTypes).toEqual(['task']);
    });

    it('should filter for both notes and tasks', () => {
      const result = buildFilterSQL(createFilter({ itemTypes: ['note', 'task'] }));

      expect(result.itemTypes).toEqual(['note', 'task']);
    });
  });

  describe('folder scope filtering', () => {
    it('should filter by specific folders', () => {
      const result = buildFilterSQL(createFilter({ folderIds: ['folder-1', 'folder-2'] }));

      expect(result.where).toContain('folder_id');
      expect(result.params).toContain('folder-1');
      expect(result.params).toContain('folder-2');
    });

    it('should not add folder filter when folderIds is null (all folders)', () => {
      const result = buildFilterSQL(createFilter({ folderIds: null }));

      // Should not contain folder_id filter clause (but may contain the column in other contexts)
      expect(result.where).not.toMatch(/folder_id\s*(IN|=)/);
    });

    it('should generate recursive CTE for subfolder inclusion', () => {
      const result = buildFilterSQL(
        createFilter({
          folderIds: ['folder-1'],
          includeSubfolders: true,
        })
      );

      // Should have a CTE for subfolder traversal
      expect(result.cte).toBeTruthy();
      expect(result.cte).toContain('RECURSIVE');
      expect(result.cte).toContain('folder_tree');
      expect(result.params).toContain('folder-1');
    });

    it('should not generate CTE without subfolder inclusion', () => {
      const result = buildFilterSQL(
        createFilter({
          folderIds: ['folder-1'],
          includeSubfolders: false,
        })
      );

      expect(result.cte || '').not.toContain('RECURSIVE');
    });

    it('should not generate CTE when folderIds is null', () => {
      const result = buildFilterSQL(
        createFilter({
          folderIds: null,
          includeSubfolders: true,
        })
      );

      expect(result.cte || '').not.toContain('RECURSIVE');
    });
  });

  describe('tag filtering', () => {
    it('should filter by include tags', () => {
      const result = buildFilterSQL(
        createFilter({
          tagFilter: {
            includeTagIds: ['tag-1', 'tag-2'],
            excludeTagIds: null,
          },
        })
      );

      expect(result.where).toContain('note_tags');
      expect(result.params).toContain('tag-1');
      expect(result.params).toContain('tag-2');
    });

    it('should filter by exclude tags', () => {
      const result = buildFilterSQL(
        createFilter({
          tagFilter: {
            includeTagIds: null,
            excludeTagIds: ['tag-3'],
          },
        })
      );

      expect(result.where).toContain('NOT IN');
      expect(result.params).toContain('tag-3');
    });

    it('should combine include and exclude tags', () => {
      const result = buildFilterSQL(
        createFilter({
          tagFilter: {
            includeTagIds: ['tag-1'],
            excludeTagIds: ['tag-2'],
          },
        })
      );

      expect(result.params).toContain('tag-1');
      expect(result.params).toContain('tag-2');
    });

    it('should not add tag filter when tagFilter is null', () => {
      const result = buildFilterSQL(createFilter({ tagFilter: null }));

      expect(result.where).not.toContain('note_tags');
    });
  });

  describe('text search filtering', () => {
    it('should add FTS match clause for text search', () => {
      const result = buildFilterSQL(createFilter({ textSearch: 'hello world' }));

      expect(result.joins).toContain('notes_fts');
      expect(result.where).toContain('MATCH');
    });

    it('should not add FTS clause when textSearch is null', () => {
      const result = buildFilterSQL(createFilter({ textSearch: null }));

      expect(result.joins || '').not.toContain('notes_fts');
    });

    it('should not add FTS clause when textSearch is empty', () => {
      const result = buildFilterSQL(createFilter({ textSearch: '' }));

      expect(result.joins || '').not.toContain('notes_fts');
    });

    it('should transform hashtags to __hashtag__ format for FTS matching', () => {
      const result = buildFilterSQL(createFilter({ textSearch: '#foo' }));

      // __hashtag__foo has 15 chars >= 3, so gets prefix wildcard
      expect(result.params).toContain('__hashtag__foo*');
      expect(result.params).not.toContain('#foo');
    });

    it('should transform slash commands to __slash__ format for FTS matching', () => {
      const result = buildFilterSQL(createFilter({ textSearch: '/feature' }));

      // /feature → __slash__feature* (prefix wildcard, >= 3 chars)
      expect(result.params).toContain('__slash__feature*');
      expect(result.params).not.toContain('/feature');
    });

    it('should transform mixed hashtags and plain text', () => {
      const result = buildFilterSQL(createFilter({ textSearch: 'meeting #work' }));

      // Both words >= 3 chars get prefix wildcards
      expect(result.params).toContain('meeting* __hashtag__work*');
    });

    it('should set ftsRequired to true when textSearch is set', () => {
      const result = buildFilterSQL(createFilter({ textSearch: 'hello' }));

      expect(result.ftsRequired).toBe(true);
    });

    it('should set ftsRequired to false when textSearch is null', () => {
      const result = buildFilterSQL(createFilter({ textSearch: null }));

      expect(result.ftsRequired).toBe(false);
    });

    it('should set ftsRequired to false when textSearch is empty', () => {
      const result = buildFilterSQL(createFilter({ textSearch: '' }));

      expect(result.ftsRequired).toBe(false);
    });
  });

  describe('date range filtering', () => {
    it('should filter by createdAfter', () => {
      const timestamp = 1700000000000;
      const result = buildFilterSQL(createFilter({ createdAfter: timestamp }));

      expect(result.where).toContain('created');
      expect(result.params).toContain(timestamp);
    });

    it('should filter by createdBefore', () => {
      const timestamp = 1700000000000;
      const result = buildFilterSQL(createFilter({ createdBefore: timestamp }));

      expect(result.where).toContain('created');
      expect(result.params).toContain(timestamp);
    });

    it('should filter by modifiedAfter', () => {
      const timestamp = 1700000000000;
      const result = buildFilterSQL(createFilter({ modifiedAfter: timestamp }));

      expect(result.where).toContain('modified');
      expect(result.params).toContain(timestamp);
    });

    it('should filter by modifiedBefore', () => {
      const timestamp = 1700000000000;
      const result = buildFilterSQL(createFilter({ modifiedBefore: timestamp }));

      expect(result.where).toContain('modified');
      expect(result.params).toContain(timestamp);
    });

    it('should combine date ranges', () => {
      const after = 1700000000000;
      const before = 1800000000000;
      const result = buildFilterSQL(createFilter({ createdAfter: after, createdBefore: before }));

      expect(result.params).toContain(after);
      expect(result.params).toContain(before);
    });

    it('should not add date filter when dates are null', () => {
      const result = buildFilterSQL(
        createFilter({
          createdAfter: null,
          createdBefore: null,
          modifiedAfter: null,
          modifiedBefore: null,
        })
      );

      // Only the default "deleted = 0" should reference a comparison
      const dateMatches = (result.where.match(/created\s*[><=]/g) || []).length;
      expect(dateMatches).toBe(0);
    });
  });

  describe('task-specific filters', () => {
    it('should filter by project IDs', () => {
      const result = buildFilterSQL(
        createFilter({
          itemTypes: ['task'],
          task: {
            projectIds: ['proj-1', 'proj-2'],
            stateIds: null,
            isTerminal: null,
            typeIds: null,
            minPriority: null,
            maxPriority: null,
            hasParent: null,
            hasChildren: null,
            hasBlockers: null,
            hasUncompletedBlockers: null,
          },
        })
      );

      expect(result.where).toContain('project_id');
      expect(result.params).toContain('proj-1');
      expect(result.params).toContain('proj-2');
    });

    it('should filter by state IDs', () => {
      const result = buildFilterSQL(
        createFilter({
          itemTypes: ['task'],
          task: {
            projectIds: null,
            stateIds: ['state-1'],
            isTerminal: null,
            typeIds: null,
            minPriority: null,
            maxPriority: null,
            hasParent: null,
            hasChildren: null,
            hasBlockers: null,
            hasUncompletedBlockers: null,
          },
        })
      );

      expect(result.where).toContain('state_id');
      expect(result.params).toContain('state-1');
    });

    it('should filter by terminal state', () => {
      const result = buildFilterSQL(
        createFilter({
          itemTypes: ['task'],
          task: {
            projectIds: null,
            stateIds: null,
            isTerminal: true,
            typeIds: null,
            minPriority: null,
            maxPriority: null,
            hasParent: null,
            hasChildren: null,
            hasBlockers: null,
            hasUncompletedBlockers: null,
          },
        })
      );

      expect(result.where).toContain('is_terminal');
    });

    it('should filter by priority range', () => {
      const result = buildFilterSQL(
        createFilter({
          itemTypes: ['task'],
          task: {
            projectIds: null,
            stateIds: null,
            isTerminal: null,
            typeIds: null,
            minPriority: 2,
            maxPriority: 4,
            hasParent: null,
            hasChildren: null,
            hasBlockers: null,
            hasUncompletedBlockers: null,
          },
        })
      );

      expect(result.where).toContain('priority');
      expect(result.params).toContain(2);
      expect(result.params).toContain(4);
    });

    it('should filter by type IDs', () => {
      const result = buildFilterSQL(
        createFilter({
          itemTypes: ['task'],
          task: {
            projectIds: null,
            stateIds: null,
            isTerminal: null,
            typeIds: ['type-1'],
            minPriority: null,
            maxPriority: null,
            hasParent: null,
            hasChildren: null,
            hasBlockers: null,
            hasUncompletedBlockers: null,
          },
        })
      );

      expect(result.where).toContain('type_id');
      expect(result.params).toContain('type-1');
    });

    it('should filter by hasParent', () => {
      const result = buildFilterSQL(
        createFilter({
          itemTypes: ['task'],
          task: {
            projectIds: null,
            stateIds: null,
            isTerminal: null,
            typeIds: null,
            minPriority: null,
            maxPriority: null,
            hasParent: true,
            hasChildren: null,
            hasBlockers: null,
            hasUncompletedBlockers: null,
          },
        })
      );

      expect(result.where).toContain('parent_task_id');
    });

    it('should filter by hasChildren', () => {
      const result = buildFilterSQL(
        createFilter({
          itemTypes: ['task'],
          task: {
            projectIds: null,
            stateIds: null,
            isTerminal: null,
            typeIds: null,
            minPriority: null,
            maxPriority: null,
            hasParent: null,
            hasChildren: true,
            hasBlockers: null,
            hasUncompletedBlockers: null,
          },
        })
      );

      // Should check for existence of child tasks
      expect(result.where).toContain('EXISTS');
    });

    it('should filter by hasBlockers', () => {
      const result = buildFilterSQL(
        createFilter({
          itemTypes: ['task'],
          task: {
            projectIds: null,
            stateIds: null,
            isTerminal: null,
            typeIds: null,
            minPriority: null,
            maxPriority: null,
            hasParent: null,
            hasChildren: null,
            hasBlockers: true,
            hasUncompletedBlockers: null,
          },
        })
      );

      expect(result.where).toContain('task_relationships');
    });

    it('should not apply task filters when itemTypes has only notes', () => {
      const result = buildFilterSQL(
        createFilter({
          itemTypes: ['note'],
          task: {
            projectIds: ['proj-1'],
            stateIds: ['state-1'],
            isTerminal: true,
            typeIds: ['type-1'],
            minPriority: 1,
            maxPriority: 5,
            hasParent: true,
            hasChildren: true,
            hasBlockers: true,
            hasUncompletedBlockers: true,
          },
        })
      );

      // Task-specific SQL should not appear
      expect(result.where).not.toContain('project_id');
      expect(result.where).not.toContain('state_id');
      expect(result.where).not.toContain('priority');
    });
  });

  describe('combine mode', () => {
    it('should use AND to combine conditions by default', () => {
      const result = buildFilterSQL(
        createFilter({
          combineMode: 'and',
          createdAfter: 1000,
          modifiedAfter: 2000,
        })
      );

      expect(result.where).toContain('AND');
    });

    it('should use OR to combine conditions when specified', () => {
      const result = buildFilterSQL(
        createFilter({
          combineMode: 'or',
          createdAfter: 1000,
          modifiedAfter: 2000,
        })
      );

      // OR mode should combine the user filter conditions with OR
      // But mandatory conditions (deleted=0) still use AND
      expect(result.where).toContain('OR');
    });
  });

  describe('edge cases', () => {
    it('should handle empty folder IDs array', () => {
      const result = buildFilterSQL(createFilter({ folderIds: [] }));

      // Empty array should behave like null (no folder filter)
      expect(result.where).not.toMatch(/folder_id\s*(IN|=)/);
    });

    it('should handle empty tag filter arrays', () => {
      const result = buildFilterSQL(
        createFilter({
          tagFilter: {
            includeTagIds: [],
            excludeTagIds: [],
          },
        })
      );

      expect(result.where).not.toContain('note_tags');
    });

    it('should handle null task config', () => {
      const result = buildFilterSQL(createFilter({ itemTypes: ['task'], task: undefined }));

      // Should still work (task items, just no task-specific filters)
      expect(result.itemTypes).toEqual(['task']);
    });
  });

  describe('cross-profile tag name filtering (bug: tag IDs are profile-local)', () => {
    it('should use name-based SQL lookup when includeTagNames is set', () => {
      // Bug scenario: a smart folder created on profile A stores tag IDs that don't
      // exist in profile B's tags table. The fix: store tag NAMES and look them up
      // by name at query time via a subquery.
      const result = buildFilterSQL(
        createFilter({
          tagFilter: {
            includeTagIds: null,
            excludeTagIds: null,
            includeTagNames: ['ios', 'work'],
            excludeTagNames: null,
          },
        })
      );

      // Should use name-based lookup, not ID-based
      expect(result.where).toContain('note_tags');
      expect(result.where).toContain('tags');
      // Names should be in params, not IDs
      expect(result.params).toContain('ios');
      expect(result.params).toContain('work');
    });

    it('should use name-based SQL lookup when excludeTagNames is set', () => {
      const result = buildFilterSQL(
        createFilter({
          tagFilter: {
            includeTagIds: null,
            excludeTagIds: null,
            includeTagNames: null,
            excludeTagNames: ['archived'],
          },
        })
      );

      expect(result.where).toContain('NOT IN');
      expect(result.where).toContain('tags');
      expect(result.params).toContain('archived');
    });

    it('should prefer name-based lookup over ID-based when both are set', () => {
      // During migration period, both fields may be set — names take precedence
      const result = buildFilterSQL(
        createFilter({
          tagFilter: {
            includeTagIds: ['old-profile-id-abc'],
            excludeTagIds: null,
            includeTagNames: ['ios'],
            excludeTagNames: null,
          },
        })
      );

      // Should use name lookup, not the old profile-local ID
      expect(result.params).toContain('ios');
      expect(result.params).not.toContain('old-profile-id-abc');
    });
  });
});
