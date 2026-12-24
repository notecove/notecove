/**
 * KanbanColumn - column sort (GH #54)
 *
 * A sorted column has no manual ordering: cards get no reorder handler, and the header says how
 * the column is sorted.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { KanbanColumn, type KanbanColumnConfig, type KanbanTask } from '../KanbanColumn';

const cardProps: Array<Record<string, unknown>> = [];

jest.mock('../DraggableTaskCard', () => ({
  ItemTypes: { TASK: 'task' },
  DraggableTaskCard: (props: Record<string, unknown>) => {
    cardProps.push(props);
    return <div data-testid={`mock-card-${(props['task'] as KanbanTask).taskId}`} />;
  },
}));

const sort = JSON.stringify({
  criteria: [
    { key: 'priority', direction: 'asc' },
    { key: 'modified', direction: 'desc' },
  ],
});

const column = (overrides: Partial<KanbanColumnConfig> = {}): KanbanColumnConfig => ({
  id: 'col-1',
  name: 'Todo',
  filter: '{}',
  order: 0,
  ...overrides,
});

const task = {
  id: 't1',
  taskId: 't1',
  projectId: 'p1',
  title: 'Task',
  priority: 3,
  modified: 1,
} as unknown as KanbanTask;

function renderColumn(col: KanbanColumnConfig) {
  cardProps.length = 0;
  return render(
    <DndProvider backend={HTML5Backend}>
      <KanbanColumn
        column={col}
        tasks={[task]}
        isCustomBoard
        onTaskClick={jest.fn()}
        onTaskDrop={jest.fn()}
        onTaskReorder={jest.fn()}
      />
    </DndProvider>
  );
}

describe('KanbanColumn column sort', () => {
  it('shows how the column is sorted in the header', () => {
    renderColumn(column({ sort }));
    expect(screen.getByTestId('column-sort-summary')).toHaveTextContent(
      'Sorted by Priority (highest first), then Last modified (newest first)'
    );
  });

  it('shows no summary for an unsorted column', () => {
    renderColumn(column());
    expect(screen.queryByTestId('column-sort-summary')).not.toBeInTheDocument();
  });

  it('treats an unusable sort as unsorted', () => {
    renderColumn(column({ sort: 'not json' }));
    expect(screen.queryByTestId('column-sort-summary')).not.toBeInTheDocument();
    expect(cardProps[0]?.['onReorder']).toBeDefined();
  });

  it('gives cards a reorder handler when the column is not sorted', () => {
    renderColumn(column());
    expect(cardProps[0]?.['onReorder']).toBeDefined();
  });

  it('gives cards no reorder handler when the column is sorted', () => {
    renderColumn(column({ sort }));
    expect(cardProps[0]?.['onReorder']).toBeUndefined();
  });
});
