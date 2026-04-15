/**
 * DraggableTaskCard Tests
 *
 * Tests for the task card component with drag-reorder and folder-move support.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

import { DraggableTaskCard } from '../DraggableTaskCard';

const noop = () => {};

function renderWithDnd(ui: React.ReactElement) {
  return render(<DndProvider backend={HTML5Backend}>{ui}</DndProvider>);
}

const baseTask = {
  id: '00000000-0000-0000-0000-000000000001',
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: null,
  modified: Date.now(),
  pinned: false,
  priority: 3 as const,
  color: null,
  stateId: 'state-open',
  stateName: 'Open',
  stateColor: '#666',
  isTerminal: false,
  projectSlugPrefix: 'TST',
  slug: {
    full: 'TST-000:00000-0000-0000-0000-000000000001',
    short: 'TST-000',
    uniquePrefix: '000',
    rest: '00000-0000-0000-0000-000000000001',
  },
  typeName: null,
  hasUncompletedBlockers: false,
  childCount: 0,
  hasDescription: false,
  folderPath: null as string | null,
};

describe('DraggableTaskCard', () => {
  it('renders task title', () => {
    renderWithDnd(<DraggableTaskCard task={baseTask} />);
    expect(screen.getByText('Test Task')).toBeInTheDocument();
  });

  it('shows drag handle when manual sort is enabled', () => {
    renderWithDnd(<DraggableTaskCard task={baseTask} isManualSort={true} onReorder={noop} />);
    expect(screen.getByTestId('task-drag-handle')).toBeInTheDocument();
  });

  it('hides drag handle when manual sort is disabled', () => {
    renderWithDnd(<DraggableTaskCard task={baseTask} isManualSort={false} />);
    expect(screen.queryByTestId('task-drag-handle')).not.toBeInTheDocument();
  });

  it('hides drag handle by default (no isManualSort prop)', () => {
    renderWithDnd(<DraggableTaskCard task={baseTask} />);
    expect(screen.queryByTestId('task-drag-handle')).not.toBeInTheDocument();
  });

  it('calls onClick when clicked', () => {
    const handleClick = jest.fn();
    renderWithDnd(<DraggableTaskCard task={baseTask} onClick={handleClick} />);
    // TaskCard renders a clickable element
    const taskElement = screen.getByText('Test Task');
    taskElement.click();
    expect(handleClick).toHaveBeenCalled();
  });

  it('calls onDoubleClick when double-clicked', () => {
    const handleDoubleClick = jest.fn();
    renderWithDnd(<DraggableTaskCard task={baseTask} onDoubleClick={handleDoubleClick} />);
    fireEvent.doubleClick(screen.getByTestId(`task-card-${baseTask.id}`));
    expect(handleDoubleClick).toHaveBeenCalledTimes(1);
  });
});
