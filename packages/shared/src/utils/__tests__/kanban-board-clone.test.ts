import { cloneBoardColumns } from '../kanban-board-clone.js';
import type { KanbanColumnConfig } from '../../types/project-types.js';

describe('cloneBoardColumns', () => {
  it('keeps the id equal to stateId for state-based columns', () => {
    const columns: KanbanColumnConfig[] = [
      { id: 'state-1', name: 'To Do', stateId: 'state-1', order: 0 },
      { id: 'state-2', name: 'Done', stateId: 'state-2', order: 1 },
    ];
    const cloned = cloneBoardColumns(columns);
    expect(cloned.map((c) => c.id)).toEqual(['state-1', 'state-2']);
    expect(cloned.map((c) => c.stateId)).toEqual(['state-1', 'state-2']);
  });

  it('generates a fresh id for custom (filter-based) columns', () => {
    const columns: KanbanColumnConfig[] = [
      { id: 'old-id-1', name: 'Urgent', filter: '{}', order: 0 },
      { id: 'old-id-2', name: 'Everything else', order: 1 },
    ];
    const cloned = cloneBoardColumns(columns);
    expect(cloned[0].id).not.toBe('old-id-1');
    expect(cloned[1].id).not.toBe('old-id-2');
    expect(cloned[0].id).not.toBe(cloned[1].id);
  });

  it('preserves every other field unchanged', () => {
    const columns: KanbanColumnConfig[] = [
      { id: 'old-id', name: 'Urgent', filter: '{"priorities":[1]}', color: '#EF4444', order: 3 },
    ];
    const [cloned] = cloneBoardColumns(columns);
    expect(cloned).toMatchObject({
      name: 'Urgent',
      filter: '{"priorities":[1]}',
      color: '#EF4444',
      order: 3,
    });
  });

  it('returns an empty array for an empty board', () => {
    expect(cloneBoardColumns([])).toEqual([]);
  });
});
