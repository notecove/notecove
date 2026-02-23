/**
 * SQL Sort Builder Tests
 *
 * Tests for translating SortConfig into SQL ORDER BY clauses.
 */

import { buildSortSQL, type SortContext } from '../sql-sort-builder';
import type { SortConfig } from '../../types/smart-folder-types';

function createSort(overrides: Partial<SortConfig> = {}): SortConfig {
  return {
    field: 'modified',
    direction: 'desc',
    ...overrides,
  };
}

describe('SQL Sort Builder', () => {
  describe('basic sort fields', () => {
    it('should sort by modified desc', () => {
      const result = buildSortSQL(createSort({ field: 'modified', direction: 'desc' }));
      expect(result.orderBy).toContain('n.modified DESC');
    });

    it('should sort by modified asc', () => {
      const result = buildSortSQL(createSort({ field: 'modified', direction: 'asc' }));
      expect(result.orderBy).toContain('n.modified ASC');
    });

    it('should sort by created desc', () => {
      const result = buildSortSQL(createSort({ field: 'created', direction: 'desc' }));
      expect(result.orderBy).toContain('n.created DESC');
    });

    it('should sort by created asc', () => {
      const result = buildSortSQL(createSort({ field: 'created', direction: 'asc' }));
      expect(result.orderBy).toContain('n.created ASC');
    });

    it('should sort by title asc', () => {
      const result = buildSortSQL(createSort({ field: 'title', direction: 'asc' }));
      expect(result.orderBy).toContain('n.title');
      expect(result.orderBy).toContain('ASC');
    });

    it('should sort by title desc', () => {
      const result = buildSortSQL(createSort({ field: 'title', direction: 'desc' }));
      expect(result.orderBy).toContain('n.title');
      expect(result.orderBy).toContain('DESC');
    });
  });

  describe('task sort fields', () => {
    it('should sort by priority', () => {
      const result = buildSortSQL(createSort({ field: 'priority', direction: 'desc' }));
      expect(result.orderBy).toContain('priority');
      expect(result.orderBy).toContain('DESC');
    });

    it('should sort by state', () => {
      const result = buildSortSQL(createSort({ field: 'state', direction: 'asc' }));
      expect(result.orderBy).toContain('state');
    });

    it('should sort by type', () => {
      const result = buildSortSQL(createSort({ field: 'type', direction: 'asc' }));
      expect(result.orderBy).toContain('type');
    });

    it('should sort by project', () => {
      const result = buildSortSQL(createSort({ field: 'project', direction: 'asc' }));
      expect(result.orderBy).toContain('project');
    });
  });

  describe('pinned-first behavior', () => {
    it('should always sort pinned items first', () => {
      const result = buildSortSQL(createSort({ field: 'modified', direction: 'desc' }));
      // Pinned should come before the sort field
      const pinnedIdx = result.orderBy.indexOf('pinned');
      const modifiedIdx = result.orderBy.indexOf('modified');
      expect(pinnedIdx).toBeGreaterThanOrEqual(0);
      expect(pinnedIdx).toBeLessThan(modifiedIdx);
    });

    it('should sort pinned items first for title sort', () => {
      const result = buildSortSQL(createSort({ field: 'title', direction: 'asc' }));
      expect(result.orderBy).toMatch(/pinned.*title/s);
    });
  });

  describe('manual sort', () => {
    it('should sort by list_position for real folders', () => {
      const context: SortContext = { type: 'folder' };
      const result = buildSortSQL(createSort({ field: 'manual', direction: 'asc' }), context);
      expect(result.orderBy).toContain('list_position');
    });

    it('should sort by smart folder item position for smart folders', () => {
      const context: SortContext = { type: 'smart-folder', smartFolderId: 'sf-123' };
      const result = buildSortSQL(createSort({ field: 'manual', direction: 'asc' }), context);
      expect(result.joins).toContain('smart_folder_item_positions');
      expect(result.orderBy).toContain('position');
      expect(result.params).toContain('sf-123');
    });

    it('should handle items without positions (NULLS LAST)', () => {
      const context: SortContext = { type: 'folder' };
      const result = buildSortSQL(createSort({ field: 'manual', direction: 'asc' }), context);
      // Items without position should sort after items with position
      expect(result.orderBy).toContain('NULLS LAST');
    });
  });

  describe('secondary sort', () => {
    it('should add secondary sort field', () => {
      const result = buildSortSQL(
        createSort({
          field: 'title',
          direction: 'asc',
          secondaryField: 'modified',
          secondaryDirection: 'desc',
        })
      );

      expect(result.orderBy).toContain('n.title');
      expect(result.orderBy).toContain('n.modified');
      // Title should come before modified in ORDER BY
      const titleIdx = result.orderBy.indexOf('n.title');
      const modifiedIdx = result.orderBy.indexOf('n.modified');
      expect(titleIdx).toBeLessThan(modifiedIdx);
    });

    it('should default secondary direction to asc', () => {
      const result = buildSortSQL(
        createSort({
          field: 'title',
          direction: 'asc',
          secondaryField: 'created',
        })
      );

      // Secondary should be present
      expect(result.orderBy).toContain('n.created');
    });

    it('should not add secondary when not specified', () => {
      const result = buildSortSQL(
        createSort({
          field: 'title',
          direction: 'asc',
        })
      );

      // Only pinned + primary sort field
      const parts = result.orderBy.split(',').map((s) => s.trim());
      // Pinned + primary = 2 parts
      expect(parts.length).toBe(2);
    });
  });
});
