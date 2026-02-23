/**
 * Unified Query Builder Tests
 *
 * Tests for composing filter + sort builders into complete SQL queries.
 * Verifies query structure for notes-only, tasks-only, and UNION queries.
 */

import { buildSmartFolderQuery, buildFolderViewQuery } from '../query-builder';
import type { FilterConfig, SortConfig } from '../../types/smart-folder-types';

function createFilter(overrides: Partial<FilterConfig> = {}): FilterConfig {
  return {
    version: 1,
    itemTypes: ['note', 'task'],
    folderIds: null,
    includeSubfolders: false,
    tagFilter: null,
    task: null,
    textSearch: null,
    createdAfter: null,
    createdBefore: null,
    modifiedAfter: null,
    modifiedBefore: null,
    combineMode: 'and',
    ...overrides,
  };
}

function createSort(overrides: Partial<SortConfig> = {}): SortConfig {
  return {
    field: 'modified',
    direction: 'desc',
    ...overrides,
  };
}

describe('Unified Query Builder', () => {
  describe('buildSmartFolderQuery', () => {
    describe('notes-only queries', () => {
      it('should produce a notes-only SELECT with LEFT JOIN to exclude tasks', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note'] }),
          createSort()
        );
        // Should have notes FROM clause with LEFT JOIN tasks to exclude task-notes
        expect(result.sql).toContain('FROM notes n');
        expect(result.sql).toContain('LEFT JOIN tasks t ON t.note_id = n.id');
        expect(result.sql).toContain('t.note_id IS NULL');
        // Should NOT be a UNION
        expect(result.sql).not.toContain('UNION');
      });

      it('should select item_type discriminator as note', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note'] }),
          createSort()
        );
        expect(result.sql).toMatch(/'note'\s+AS\s+item_type/i);
      });

      it('should include common columns', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note'] }),
          createSort()
        );
        expect(result.sql).toContain('n.id');
        expect(result.sql).toContain('n.title');
        expect(result.sql).toContain('n.folder_id');
        expect(result.sql).toContain('n.created');
        expect(result.sql).toContain('n.modified');
        expect(result.sql).toContain('n.pinned');
        expect(result.sql).toContain('n.content_preview');
      });

      it('should include NULL placeholders for task-specific columns', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note'] }),
          createSort()
        );
        // Task columns should be NULL in notes query
        expect(result.sql).toMatch(/NULL\s+AS\s+project_id/i);
        expect(result.sql).toMatch(/NULL\s+AS\s+state_id/i);
        expect(result.sql).toMatch(/NULL\s+AS\s+priority/i);
      });
    });

    describe('tasks-only queries', () => {
      it('should produce a tasks SELECT with INNER JOIN to notes', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['task'] }),
          createSort()
        );
        expect(result.sql).toContain('FROM tasks t');
        expect(result.sql).toContain('INNER JOIN notes n ON t.note_id = n.id');
        expect(result.sql).not.toContain('UNION');
      });

      it('should select item_type discriminator as task', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['task'] }),
          createSort()
        );
        expect(result.sql).toMatch(/'task'\s+AS\s+item_type/i);
      });

      it('should include task-specific columns', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['task'] }),
          createSort()
        );
        expect(result.sql).toContain('t.project_id');
        expect(result.sql).toContain('t.state_id');
        expect(result.sql).toContain('t.priority');
        expect(result.sql).toContain('t.type_id');
        expect(result.sql).toContain('t.color');
      });
    });

    describe('combined (UNION) queries', () => {
      it('should produce a UNION ALL of notes and tasks', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note', 'task'] }),
          createSort()
        );
        expect(result.sql).toContain('UNION ALL');
      });

      it('should have notes query first and tasks query second in UNION', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note', 'task'] }),
          createSort()
        );
        const unionIdx = result.sql.indexOf('UNION ALL');
        const notesIdx = result.sql.indexOf("'note' AS item_type");
        const tasksIdx = result.sql.indexOf("'task' AS item_type");
        expect(notesIdx).toBeLessThan(unionIdx);
        expect(tasksIdx).toBeGreaterThan(unionIdx);
      });

      it('should apply ORDER BY to the outer query wrapping the UNION', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note', 'task'] }),
          createSort({ field: 'title', direction: 'asc' })
        );
        // ORDER BY should come after the UNION, applied to the combined results
        const unionIdx = result.sql.indexOf('UNION ALL');
        const orderIdx = result.sql.lastIndexOf('ORDER BY');
        expect(orderIdx).toBeGreaterThan(unionIdx);
      });

      it('should duplicate filter params for both halves of the UNION', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({
            itemTypes: ['note', 'task'],
            createdAfter: 1000,
          }),
          createSort()
        );
        // The createdAfter param should appear twice (once for notes, once for tasks)
        const count = result.params.filter((p) => p === 1000).length;
        expect(count).toBe(2);
      });
    });

    describe('filter integration', () => {
      it('should include WHERE clauses from filter builder', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ createdAfter: 1000, createdBefore: 2000 }),
          createSort()
        );
        expect(result.sql).toContain('n.created >= ?');
        expect(result.sql).toContain('n.created <= ?');
        expect(result.params).toContain(1000);
        expect(result.params).toContain(2000);
      });

      it('should include CTE from filter builder for subfolder traversal', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({
            itemTypes: ['note'],
            folderIds: ['folder-1'],
            includeSubfolders: true,
          }),
          createSort()
        );
        expect(result.sql).toContain('WITH RECURSIVE folder_tree');
        expect(result.params).toContain('folder-1');
      });

      it('should include FTS5 join from filter builder', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({
            itemTypes: ['note'],
            textSearch: 'hello world',
          }),
          createSort()
        );
        expect(result.sql).toContain('notes_fts');
        expect(result.params).toContain('hello world');
      });
    });

    describe('sort integration', () => {
      it('should include ORDER BY from sort builder', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note'] }),
          createSort({ field: 'title', direction: 'asc' })
        );
        expect(result.sql).toContain('ORDER BY');
        expect(result.sql).toContain('n.pinned DESC');
        expect(result.sql).toContain('n.title');
      });

      it('should pass smart-folder context for manual sort', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note'] }),
          createSort({ field: 'manual', direction: 'asc' })
        );
        expect(result.sql).toContain('smart_folder_item_positions');
        expect(result.params).toContain('sf-123');
      });

      it('should include sort JOIN for manual sort', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note'] }),
          createSort({ field: 'manual', direction: 'asc' })
        );
        expect(result.sql).toContain('LEFT JOIN smart_folder_item_positions');
      });
    });

    describe('limit and offset', () => {
      it('should add LIMIT when specified', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note'] }),
          createSort(),
          { limit: 50 }
        );
        expect(result.sql).toContain('LIMIT ?');
        expect(result.params).toContain(50);
      });

      it('should add LIMIT and OFFSET when both specified', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note'] }),
          createSort(),
          { limit: 50, offset: 100 }
        );
        expect(result.sql).toContain('LIMIT ?');
        expect(result.sql).toContain('OFFSET ?');
        expect(result.params).toContain(50);
        expect(result.params).toContain(100);
      });

      it('should not add LIMIT when not specified', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({ itemTypes: ['note'] }),
          createSort()
        );
        expect(result.sql).not.toContain('LIMIT');
      });
    });

    describe('parameter ordering', () => {
      it('should order params: CTE, filter (notes), sort (notes), filter (tasks), sort (tasks), limit, offset', () => {
        const result = buildSmartFolderQuery(
          'sf-123',
          createFilter({
            itemTypes: ['note', 'task'],
            folderIds: ['folder-1'],
            includeSubfolders: true,
            createdAfter: 1000,
          }),
          createSort({ field: 'manual', direction: 'asc' }),
          { limit: 50, offset: 10 }
        );
        // CTE params come first (folder-1), then filter + sort params for each half,
        // then limit and offset at the end
        expect(result.params[result.params.length - 2]).toBe(50); // limit
        expect(result.params[result.params.length - 1]).toBe(10); // offset
      });
    });
  });

  describe('buildFolderViewQuery', () => {
    it('should scope to a specific folder', () => {
      const result = buildFolderViewQuery('folder-abc', createSort());
      expect(result.sql).toContain('n.folder_id IN (?)');
      expect(result.params).toContain('folder-abc');
    });

    it('should use folder context for manual sort', () => {
      const result = buildFolderViewQuery(
        'folder-abc',
        createSort({ field: 'manual', direction: 'asc' })
      );
      expect(result.sql).toContain('n.list_position');
      // Should NOT use smart_folder_item_positions
      expect(result.sql).not.toContain('smart_folder_item_positions');
    });

    it('should produce UNION ALL for both notes and tasks', () => {
      const result = buildFolderViewQuery('folder-abc', createSort());
      expect(result.sql).toContain('UNION ALL');
    });

    it('should exclude deleted items', () => {
      const result = buildFolderViewQuery('folder-abc', createSort());
      expect(result.sql).toContain('n.deleted = 0');
    });

    it('should support notes-only filter', () => {
      const result = buildFolderViewQuery('folder-abc', createSort(), { itemTypes: ['note'] });
      expect(result.sql).not.toContain('UNION');
      expect(result.sql).toContain('t.note_id IS NULL');
    });

    it('should support tasks-only filter', () => {
      const result = buildFolderViewQuery('folder-abc', createSort(), { itemTypes: ['task'] });
      expect(result.sql).not.toContain('UNION');
      expect(result.sql).toContain('FROM tasks t');
    });

    it('should support limit', () => {
      const result = buildFolderViewQuery('folder-abc', createSort(), undefined, { limit: 100 });
      expect(result.sql).toContain('LIMIT ?');
      expect(result.params).toContain(100);
    });
  });
});
