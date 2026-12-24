/**
 * FolderPickerDialog Tests
 *
 * Tests for the reusable folder picker dialog that shows a tree view
 * of folders for selection (used by Move to... and Duplicate to...).
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FolderPickerDialog } from '../FolderPickerDialog';

const singleSdFolders = [
  {
    sdId: 'sd-1',
    sdName: 'My Notes',
    folders: [
      { id: 'f1', name: 'Work', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
      { id: 'f2', name: 'Personal', parentId: null, sdId: 'sd-1', order: 1, deleted: false },
      { id: 'f3', name: 'Projects', parentId: 'f1', sdId: 'sd-1', order: 0, deleted: false },
      { id: 'f4', name: 'Meetings', parentId: 'f1', sdId: 'sd-1', order: 1, deleted: false },
    ],
  },
];

const multiSdFolders = [
  {
    sdId: 'sd-1',
    sdName: 'My Notes',
    folders: [
      { id: 'f1', name: 'Work', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
      { id: 'f2', name: 'Personal', parentId: null, sdId: 'sd-1', order: 1, deleted: false },
    ],
  },
  {
    sdId: 'sd-2',
    sdName: 'Work Notes',
    folders: [
      { id: 'f5', name: 'Archive', parentId: null, sdId: 'sd-2', order: 0, deleted: false },
    ],
  },
];

describe('FolderPickerDialog', () => {
  const defaultProps = {
    open: true,
    onClose: jest.fn(),
    onConfirm: jest.fn(),
    title: 'Move Note to Folder',
    confirmLabel: 'Move',
    folders: singleSdFolders,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Rendering', () => {
    it('should render dialog with title and confirm button', () => {
      render(<FolderPickerDialog {...defaultProps} />);

      expect(screen.getByText('Move Note to Folder')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Move' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    });

    it('should not render when open is false', () => {
      render(<FolderPickerDialog {...defaultProps} open={false} />);

      expect(screen.queryByText('Move Note to Folder')).not.toBeInTheDocument();
    });

    it('should show "All Notes (No Folder)" option', () => {
      render(<FolderPickerDialog {...defaultProps} />);

      expect(screen.getByText('All Notes (No Folder)')).toBeInTheDocument();
    });

    it('should show root folders', () => {
      render(<FolderPickerDialog {...defaultProps} />);

      expect(screen.getByText('Work')).toBeInTheDocument();
      expect(screen.getByText('Personal')).toBeInTheDocument();
    });

    it('should show child folders', () => {
      render(<FolderPickerDialog {...defaultProps} />);

      expect(screen.getByText('Projects')).toBeInTheDocument();
      expect(screen.getByText('Meetings')).toBeInTheDocument();
    });

    it('should use custom title and confirm label', () => {
      render(
        <FolderPickerDialog
          {...defaultProps}
          title="Duplicate Note to Folder"
          confirmLabel="Duplicate"
        />
      );

      expect(screen.getByText('Duplicate Note to Folder')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Duplicate' })).toBeInTheDocument();
    });
  });

  describe('Multi-SD Mode', () => {
    it('should show SD headers when multiple SDs provided', () => {
      render(<FolderPickerDialog {...defaultProps} folders={multiSdFolders} />);

      expect(screen.getByText('My Notes')).toBeInTheDocument();
      expect(screen.getByText('Work Notes')).toBeInTheDocument();
    });

    it('should show "All Notes (No Folder)" under each SD', () => {
      render(<FolderPickerDialog {...defaultProps} folders={multiSdFolders} />);

      const allNotesItems = screen.getAllByText('All Notes (No Folder)');
      expect(allNotesItems).toHaveLength(2);
    });

    it('should show folders under their respective SDs', () => {
      render(<FolderPickerDialog {...defaultProps} folders={multiSdFolders} />);

      expect(screen.getByText('Work')).toBeInTheDocument();
      expect(screen.getByText('Personal')).toBeInTheDocument();
      expect(screen.getByText('Archive')).toBeInTheDocument();
    });

    it('should not show SD header in single-SD mode', () => {
      render(<FolderPickerDialog {...defaultProps} folders={singleSdFolders} />);

      // Should NOT show the SD name as a header when there's only one SD
      expect(screen.queryByText('My Notes')).not.toBeInTheDocument();
    });
  });

  describe('Selection', () => {
    it('should pre-select folder when preSelectedFolderId is provided', () => {
      render(
        <FolderPickerDialog {...defaultProps} preSelectedSdId="sd-1" preSelectedFolderId="f1" />
      );

      // The "Work" folder should be visually selected (has selected class)
      const workItem = screen.getByText('Work').closest('[role="treeitem"]');
      expect(workItem).toHaveAttribute('aria-selected', 'true');
    });

    it('should pre-select "All Notes" when preSelectedFolderId is null', () => {
      render(
        <FolderPickerDialog {...defaultProps} preSelectedSdId="sd-1" preSelectedFolderId={null} />
      );

      const allNotesItem = screen.getByText('All Notes (No Folder)').closest('[role="treeitem"]');
      expect(allNotesItem).toHaveAttribute('aria-selected', 'true');
    });

    it('should update selection when folder is clicked', () => {
      render(<FolderPickerDialog {...defaultProps} />);

      fireEvent.click(screen.getByText('Personal'));

      const personalItem = screen.getByText('Personal').closest('[role="treeitem"]');
      expect(personalItem).toHaveAttribute('aria-selected', 'true');
    });

    it('should update selection to "All Notes" when clicked', () => {
      render(
        <FolderPickerDialog {...defaultProps} preSelectedSdId="sd-1" preSelectedFolderId="f1" />
      );

      fireEvent.click(screen.getByText('All Notes (No Folder)'));

      const allNotesItem = screen.getByText('All Notes (No Folder)').closest('[role="treeitem"]');
      expect(allNotesItem).toHaveAttribute('aria-selected', 'true');
    });

    it('should select folder in different SD in multi-SD mode', () => {
      render(
        <FolderPickerDialog
          {...defaultProps}
          folders={multiSdFolders}
          preSelectedSdId="sd-1"
          preSelectedFolderId="f1"
        />
      );

      fireEvent.click(screen.getByText('Archive'));

      const archiveItem = screen.getByText('Archive').closest('[role="treeitem"]');
      expect(archiveItem).toHaveAttribute('aria-selected', 'true');
    });
  });

  describe('Confirm and Cancel', () => {
    it('should call onConfirm with selected folder when confirmed', () => {
      const onConfirm = jest.fn();
      render(
        <FolderPickerDialog
          {...defaultProps}
          onConfirm={onConfirm}
          preSelectedSdId="sd-1"
          preSelectedFolderId="f1"
        />
      );

      // Select a different folder from pre-selected (button is disabled if same)
      fireEvent.click(screen.getByText('Personal'));
      fireEvent.click(screen.getByRole('button', { name: 'Move' }));

      expect(onConfirm).toHaveBeenCalledWith('sd-1', 'f2');
    });

    it('should call onConfirm with null folderId for "All Notes"', () => {
      const onConfirm = jest.fn();
      render(
        <FolderPickerDialog
          {...defaultProps}
          onConfirm={onConfirm}
          preSelectedSdId="sd-1"
          preSelectedFolderId="f1"
        />
      );

      // Select "All Notes (No Folder)" - should pass null as folderId
      fireEvent.click(screen.getByText('All Notes (No Folder)'));
      fireEvent.click(screen.getByRole('button', { name: 'Move' }));

      expect(onConfirm).toHaveBeenCalledWith('sd-1', null);
    });

    it('should call onConfirm with newly selected folder', () => {
      const onConfirm = jest.fn();
      render(<FolderPickerDialog {...defaultProps} onConfirm={onConfirm} />);

      fireEvent.click(screen.getByText('Personal'));
      fireEvent.click(screen.getByRole('button', { name: 'Move' }));

      expect(onConfirm).toHaveBeenCalledWith('sd-1', 'f2');
    });

    it('should call onClose when cancel is clicked', () => {
      const onClose = jest.fn();
      render(<FolderPickerDialog {...defaultProps} onClose={onClose} />);

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('should disable confirm when no selection is made', () => {
      render(<FolderPickerDialog {...defaultProps} />);

      // No preSelectedSdId or preSelectedFolderId, no click — nothing selected
      expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled();
    });

    it('should disable confirm when selection matches source location', () => {
      render(
        <FolderPickerDialog {...defaultProps} preSelectedSdId="sd-1" preSelectedFolderId="f1" />
      );

      // Pre-selected folder is Work (f1), which is auto-selected on open
      // Button should be disabled because you can't move to the same location
      expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled();

      // Select a different folder
      fireEvent.click(screen.getByText('Personal'));

      // Now button should be enabled
      expect(screen.getByRole('button', { name: 'Move' })).toBeEnabled();
    });
  });

  describe('Disabled Folders', () => {
    it('should disable specified folder', () => {
      render(<FolderPickerDialog {...defaultProps} disabledFolderIds={['f1']} />);

      const workItem = screen.getByText('Work').closest('[role="treeitem"]');
      expect(workItem).toHaveAttribute('aria-disabled', 'true');
    });

    it('should not allow selecting a disabled folder', () => {
      const onConfirm = jest.fn();
      render(
        <FolderPickerDialog
          {...defaultProps}
          onConfirm={onConfirm}
          disabledFolderIds={['f1']}
          preSelectedSdId="sd-1"
          preSelectedFolderId={null}
        />
      );

      // First select a valid folder (Personal/f2)
      fireEvent.click(screen.getByText('Personal'));

      // Try to click the disabled folder (Work/f1)
      fireEvent.click(screen.getByText('Work'));

      // Selection should not change to disabled folder — confirm should still give f2
      fireEvent.click(screen.getByRole('button', { name: 'Move' }));
      expect(onConfirm).toHaveBeenCalledWith('sd-1', 'f2');
    });
  });

  describe('Empty State', () => {
    it('should show only "All Notes" when SD has no folders', () => {
      const emptyFolders = [{ sdId: 'sd-1', sdName: 'Empty SD', folders: [] }];

      render(<FolderPickerDialog {...defaultProps} folders={emptyFolders} />);

      expect(screen.getByText('All Notes (No Folder)')).toBeInTheDocument();
    });
  });
});
