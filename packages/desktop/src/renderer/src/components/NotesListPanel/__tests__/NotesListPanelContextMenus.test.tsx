/**
 * NotesListPanelContextMenus Tests
 *
 * Tests for "Open in new window" menu items in NoteContextMenu and TaskContextMenu.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NoteContextMenu, TaskContextMenu } from '../NotesListPanelContextMenus';

const noop = () => {};

describe('NoteContextMenu', () => {
  const baseProps = {
    open: true,
    mouseX: 100,
    mouseY: 100,
    isRecentlyDeletedFolder: false,
    selectedCount: 0,
    isPinned: false,
    onClose: noop,
    onRestore: noop,
    onPermanentDelete: noop,
    onTogglePin: noop,
    onDuplicate: noop,
    onDuplicateTo: noop,
    onMoveTo: noop,
    onDelete: noop,
    onExport: noop,
    onOpenInNewWindow: noop,
  };

  it('shows "Open in new window" for a single note', () => {
    render(<NoteContextMenu {...baseProps} />);
    expect(screen.getByText('Open in new window')).toBeInTheDocument();
  });

  it('calls onOpenInNewWindow when clicked', () => {
    const onOpenInNewWindow = jest.fn();
    render(<NoteContextMenu {...baseProps} onOpenInNewWindow={onOpenInNewWindow} />);
    fireEvent.click(screen.getByText('Open in new window'));
    expect(onOpenInNewWindow).toHaveBeenCalledTimes(1);
  });

  it('shows "Open 3 notes in new windows" for multi-select', () => {
    render(<NoteContextMenu {...baseProps} selectedCount={3} />);
    expect(screen.getByText('Open 3 notes in new windows')).toBeInTheDocument();
  });

  it('shows "Open in new window" in recently-deleted folder', () => {
    render(<NoteContextMenu {...baseProps} isRecentlyDeletedFolder={true} />);
    expect(screen.getByText('Open in new window')).toBeInTheDocument();
  });
});

describe('TaskContextMenu', () => {
  const baseProps = {
    open: true,
    mouseX: 100,
    mouseY: 100,
    isPinned: false,
    selectedCount: 0,
    onClose: noop,
    onTogglePin: noop,
    onMoveTo: noop,
    onMoveToProject: noop,
    onDelete: noop,
    onOpenInNewWindow: noop,
  };

  it('shows "Open in new window" for a single task', () => {
    render(<TaskContextMenu {...baseProps} />);
    expect(screen.getByText('Open in new window')).toBeInTheDocument();
  });

  it('calls onOpenInNewWindow when clicked', () => {
    const onOpenInNewWindow = jest.fn();
    render(<TaskContextMenu {...baseProps} onOpenInNewWindow={onOpenInNewWindow} />);
    fireEvent.click(screen.getByText('Open in new window'));
    expect(onOpenInNewWindow).toHaveBeenCalledTimes(1);
  });

  it('shows "Open 2 tasks in new windows" for multi-select', () => {
    render(<TaskContextMenu {...baseProps} selectedCount={2} />);
    expect(screen.getByText('Open 2 tasks in new windows')).toBeInTheDocument();
  });

  it('does not show "Focus on subtree" when onFocusSubtree is not provided', () => {
    render(<TaskContextMenu {...baseProps} />);
    expect(screen.queryByText('Focus on subtree')).not.toBeInTheDocument();
  });

  it('shows "Focus on subtree" when onFocusSubtree is provided for single task', () => {
    render(<TaskContextMenu {...baseProps} onFocusSubtree={noop} />);
    expect(screen.getByText('Focus on subtree')).toBeInTheDocument();
  });

  it('calls onFocusSubtree when "Focus on subtree" is clicked', () => {
    const onFocusSubtree = jest.fn();
    render(<TaskContextMenu {...baseProps} onFocusSubtree={onFocusSubtree} />);
    fireEvent.click(screen.getByText('Focus on subtree'));
    expect(onFocusSubtree).toHaveBeenCalledTimes(1);
  });

  it('does not show "Focus on subtree" for multi-select', () => {
    render(<TaskContextMenu {...baseProps} selectedCount={2} onFocusSubtree={noop} />);
    expect(screen.queryByText('Focus on subtree')).not.toBeInTheDocument();
  });
});
