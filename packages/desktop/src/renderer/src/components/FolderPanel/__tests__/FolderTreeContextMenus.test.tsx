/**
 * FolderTreeContextMenus Tests
 *
 * Tests for "Copy Folder ID" menu item in FolderContextMenu.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FolderContextMenu } from '../FolderTreeContextMenus';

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
    onDelete: noop,
    onCopyId: noop,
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
});
