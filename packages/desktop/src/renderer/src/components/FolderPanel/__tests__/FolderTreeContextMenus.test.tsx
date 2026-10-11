/**
 * FolderTreeContextMenus Tests
 *
 * Tests for "Copy Folder ID" and "Copy Folder Link" menu items in FolderContextMenu.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FolderContextMenu, SDContextMenu } from '../FolderTreeContextMenus';

const noop = () => {};

describe('FolderContextMenu', () => {
  const anchorEl = document.createElement('div');
  document.body.appendChild(anchorEl);

  const baseProps = {
    anchorEl,
    open: true,
    onClose: noop,
    onRename: noop,
    onMoveToTopLevel: noop,
    onMoveTo: noop,
    onDelete: noop,
    onCopyId: noop,
    onCopyLink: noop,
  };

  it('shows "Copy Folder ID"', () => {
    render(<FolderContextMenu {...baseProps} />);
    expect(screen.getByText('Copy Folder ID')).toBeInTheDocument();
  });

  it('calls onCopyId when "Copy Folder ID" is clicked', () => {
    const onCopyId = jest.fn();
    render(<FolderContextMenu {...baseProps} onCopyId={onCopyId} />);
    fireEvent.click(screen.getByText('Copy Folder ID'));
    expect(onCopyId).toHaveBeenCalledTimes(1);
  });

  it('calls onCopyLink when "Copy Folder Link" is clicked', () => {
    const onCopyLink = jest.fn();
    render(<FolderContextMenu {...baseProps} onCopyLink={onCopyLink} />);
    fireEvent.click(screen.getByText('Copy Folder Link'));
    expect(onCopyLink).toHaveBeenCalledTimes(1);
  });

  // WCAG 2.5.7: moving a folder under another folder must not require dragging
  it('calls onMoveTo when "Move to..." is clicked', () => {
    const onMoveTo = jest.fn();
    render(<FolderContextMenu {...baseProps} onMoveTo={onMoveTo} />);
    fireEvent.click(screen.getByText('Move to...'));
    expect(onMoveTo).toHaveBeenCalledTimes(1);
  });
});

describe('SDContextMenu', () => {
  const anchor = document.createElement('div');
  document.body.appendChild(anchor);

  it('offers Rename only when the storage space cannot be locked', () => {
    render(
      <SDContextMenu
        anchorEl={anchor}
        open
        lockable={false}
        onClose={jest.fn()}
        onRename={jest.fn()}
        onLock={jest.fn()}
      />
    );
    expect(screen.getByText('Rename')).toBeInTheDocument();
    expect(screen.queryByText('Lock')).not.toBeInTheDocument();
  });

  it('offers Lock for a lockable storage space', () => {
    const onLock = jest.fn();
    render(
      <SDContextMenu
        anchorEl={anchor}
        open
        lockable
        onClose={jest.fn()}
        onRename={jest.fn()}
        onLock={onLock}
      />
    );
    fireEvent.click(screen.getByText('Lock'));
    expect(onLock).toHaveBeenCalled();
  });
});
