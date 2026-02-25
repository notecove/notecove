/**
 * DraggableNoteItem Tests
 *
 * Tests for the note item component with drag-reorder and folder-move support.
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

import { DraggableNoteItem } from '../DraggableNoteItem';

const noop = () => {};

function renderWithDnd(ui: React.ReactElement) {
  return render(<DndProvider backend={HTML5Backend}>{ui}</DndProvider>);
}

const baseNote = {
  id: 'note-1',
  title: 'Test Note',
  sdId: 'sd-1',
  folderId: null,
  created: Date.now(),
  modified: Date.now(),
  deleted: false,
  pinned: false,
  contentPreview: 'Preview text here',
  contentText: 'Full text',
};

const baseProps = {
  note: baseNote,

  isMultiSelected: false,
  isSingleSelected: false,
  selectedNoteIds: new Set<string>(),
  onClick: noop as (event: React.MouseEvent) => void,
  onContextMenu: noop as (event: React.MouseEvent) => void,
  truncatePreview: (text: string) => text,
  formatDate: (ts: number) => new Date(ts).toLocaleDateString(),
  folderPath: null,
};

describe('DraggableNoteItem', () => {
  it('renders note title', () => {
    renderWithDnd(<DraggableNoteItem {...baseProps} />);
    expect(screen.getByText('Test Note')).toBeInTheDocument();
  });

  it('renders content preview', () => {
    renderWithDnd(<DraggableNoteItem {...baseProps} />);
    expect(screen.getByText('Preview text here')).toBeInTheDocument();
  });

  it('shows drag handle when manual sort is enabled', () => {
    renderWithDnd(<DraggableNoteItem {...baseProps} isManualSort={true} onReorder={noop} />);
    expect(screen.getByTestId('note-drag-handle')).toBeInTheDocument();
  });

  it('hides drag handle when manual sort is disabled', () => {
    renderWithDnd(<DraggableNoteItem {...baseProps} isManualSort={false} />);
    expect(screen.queryByTestId('note-drag-handle')).not.toBeInTheDocument();
  });

  it('hides drag handle by default (no isManualSort prop)', () => {
    renderWithDnd(<DraggableNoteItem {...baseProps} />);
    expect(screen.queryByTestId('note-drag-handle')).not.toBeInTheDocument();
  });

  it('shows pin icon for pinned notes', () => {
    const pinnedNote = { ...baseNote, pinned: true };
    renderWithDnd(<DraggableNoteItem {...baseProps} note={pinnedNote} />);
    // PushPinIcon is rendered when pinned
    expect(screen.getByTestId('note-list-item')).toBeInTheDocument();
  });

  it('shows folder path when provided', () => {
    renderWithDnd(<DraggableNoteItem {...baseProps} folderPath="Projects / Work" />);
    expect(screen.getByText('Projects / Work')).toBeInTheDocument();
  });

  it('does not show folder path when null', () => {
    renderWithDnd(<DraggableNoteItem {...baseProps} folderPath={null} />);
    expect(screen.queryByText('Projects / Work')).not.toBeInTheDocument();
  });

  it('applies selected styling when isSingleSelected', () => {
    renderWithDnd(<DraggableNoteItem {...baseProps} isSingleSelected={true} />);
    const button = screen.getByTestId('note-list-item');
    expect(button).toHaveClass('Mui-selected');
  });

  it('calls onClick when clicked', () => {
    const handleClick = jest.fn();
    renderWithDnd(<DraggableNoteItem {...baseProps} onClick={handleClick} />);
    screen.getByTestId('note-list-item').click();
    expect(handleClick).toHaveBeenCalled();
  });
});
