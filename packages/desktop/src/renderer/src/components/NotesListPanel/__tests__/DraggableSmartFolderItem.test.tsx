/**
 * DraggableSmartFolderItem Tests
 *
 * Tests for the smart folder item component with drag-reorder support.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

import { DraggableSmartFolderItem, type SmartFolderItemData } from '../DraggableSmartFolderItem';

const noop = () => {};

function renderWithDnd(ui: React.ReactElement) {
  return render(<DndProvider backend={HTML5Backend}>{ui}</DndProvider>);
}

const baseItem: SmartFolderItemData = {
  id: 'n-1',
  itemType: 'note',
  title: 'Test Note',
  sdId: 'sd-1',
  contentPreview: 'Some preview text',
  modified: Date.now(),
  pinned: false,
  listPosition: 'a0',
};

describe('DraggableSmartFolderItem', () => {
  it('renders item title', () => {
    renderWithDnd(
      <DraggableSmartFolderItem
        item={baseItem}
        index={0}
        isManualSort={false}
        isSelected={false}
        onClick={noop}
        onReorder={noop}
      />
    );
    expect(screen.getByText('Test Note')).toBeInTheDocument();
  });

  it('shows drag handle when manual sort is enabled', () => {
    renderWithDnd(
      <DraggableSmartFolderItem
        item={baseItem}
        index={0}
        isManualSort={true}
        isSelected={false}
        onClick={noop}
        onReorder={noop}
      />
    );
    expect(screen.getByTestId('drag-handle')).toBeInTheDocument();
  });

  it('hides drag handle when manual sort is disabled', () => {
    renderWithDnd(
      <DraggableSmartFolderItem
        item={baseItem}
        index={0}
        isManualSort={false}
        isSelected={false}
        onClick={noop}
        onReorder={noop}
      />
    );
    expect(screen.queryByTestId('drag-handle')).not.toBeInTheDocument();
  });

  it('shows item type badge for tasks', () => {
    const taskItem: SmartFolderItemData = {
      ...baseItem,
      id: 't-1',
      itemType: 'task',
      title: 'Test Task',
    };
    renderWithDnd(
      <DraggableSmartFolderItem
        item={taskItem}
        index={0}
        isManualSort={false}
        isSelected={false}
        onClick={noop}
        onReorder={noop}
      />
    );
    expect(screen.getByText('Task')).toBeInTheDocument();
  });

  it('shows item type badge for notes', () => {
    renderWithDnd(
      <DraggableSmartFolderItem
        item={baseItem}
        index={0}
        isManualSort={false}
        isSelected={false}
        onClick={noop}
        onReorder={noop}
      />
    );
    expect(screen.getByText('Note')).toBeInTheDocument();
  });

  it('applies selected styling', () => {
    renderWithDnd(
      <DraggableSmartFolderItem
        item={baseItem}
        index={0}
        isManualSort={false}
        isSelected={true}
        onClick={noop}
        onReorder={noop}
      />
    );
    const button = screen.getByTestId('smart-folder-item');
    expect(button).toHaveClass('Mui-selected');
  });

  it('calls onClick when clicked', () => {
    const handleClick = jest.fn();
    renderWithDnd(
      <DraggableSmartFolderItem
        item={baseItem}
        index={0}
        isManualSort={false}
        isSelected={false}
        onClick={handleClick}
        onReorder={noop}
      />
    );
    screen.getByTestId('smart-folder-item').click();
    expect(handleClick).toHaveBeenCalled();
  });

  it('shows content preview text', () => {
    renderWithDnd(
      <DraggableSmartFolderItem
        item={baseItem}
        index={0}
        isManualSort={false}
        isSelected={false}
        onClick={noop}
        onReorder={noop}
      />
    );
    expect(screen.getByText('Some preview text')).toBeInTheDocument();
  });
});
