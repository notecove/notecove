/**
 * FolderPickerList Tests
 *
 * Tests for the standalone folder tree list component (no dialog chrome).
 * Used inline in ImportDialog and internally by FolderPickerDialog.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FolderPickerList } from '../FolderPickerList';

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

describe('FolderPickerList', () => {
  const defaultProps = {
    folders: singleSdFolders,
    onSelect: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Rendering', () => {
    it('should show "All Notes (No Folder)" option', () => {
      render(<FolderPickerList {...defaultProps} />);
      expect(screen.getByText('All Notes (No Folder)')).toBeInTheDocument();
    });

    it('should show root folders', () => {
      render(<FolderPickerList {...defaultProps} />);
      expect(screen.getByText('Work')).toBeInTheDocument();
      expect(screen.getByText('Personal')).toBeInTheDocument();
    });

    it('should show child folders when parent is expanded', () => {
      render(<FolderPickerList {...defaultProps} />);
      // Parent folders with children are expanded by default
      expect(screen.getByText('Projects')).toBeInTheDocument();
      expect(screen.getByText('Meetings')).toBeInTheDocument();
    });

    it('should show SD headers in multi-SD mode', () => {
      render(<FolderPickerList {...defaultProps} folders={multiSdFolders} />);
      expect(screen.getByText('My Notes')).toBeInTheDocument();
      expect(screen.getByText('Work Notes')).toBeInTheDocument();
    });

    it('should not show SD header in single-SD mode', () => {
      render(<FolderPickerList {...defaultProps} />);
      expect(screen.queryByText('My Notes')).not.toBeInTheDocument();
    });

    it('should show "All Notes (No Folder)" under each SD in multi-SD mode', () => {
      render(<FolderPickerList {...defaultProps} folders={multiSdFolders} />);
      const allNotesItems = screen.getAllByText('All Notes (No Folder)');
      expect(allNotesItems).toHaveLength(2);
    });
  });

  describe('Selection', () => {
    it('should mark pre-selected folder as selected', () => {
      render(<FolderPickerList {...defaultProps} selectedSdId="sd-1" selectedFolderId="f1" />);
      const workItem = screen.getByText('Work').closest('[role="treeitem"]');
      expect(workItem).toHaveAttribute('aria-selected', 'true');
    });

    it('should mark "All Notes" as selected when selectedFolderId is null', () => {
      render(<FolderPickerList {...defaultProps} selectedSdId="sd-1" selectedFolderId={null} />);
      const allNotesItem = screen.getByText('All Notes (No Folder)').closest('[role="treeitem"]');
      expect(allNotesItem).toHaveAttribute('aria-selected', 'true');
    });

    it('should call onSelect with sdId and folderId when folder is clicked', () => {
      const onSelect = jest.fn();
      render(<FolderPickerList {...defaultProps} onSelect={onSelect} />);

      fireEvent.click(screen.getByText('Personal'));

      expect(onSelect).toHaveBeenCalledWith('sd-1', 'f2');
    });

    it('should call onSelect with null folderId when "All Notes" is clicked', () => {
      const onSelect = jest.fn();
      render(<FolderPickerList {...defaultProps} onSelect={onSelect} />);

      fireEvent.click(screen.getByText('All Notes (No Folder)'));

      expect(onSelect).toHaveBeenCalledWith('sd-1', null);
    });

    it('should not call onSelect for disabled folders', () => {
      const onSelect = jest.fn();
      render(<FolderPickerList {...defaultProps} onSelect={onSelect} disabledFolderIds={['f1']} />);

      fireEvent.click(screen.getByText('Work'));

      expect(onSelect).not.toHaveBeenCalled();
    });
  });

  describe('Disabled Folders', () => {
    it('should mark disabled folder with aria-disabled', () => {
      render(<FolderPickerList {...defaultProps} disabledFolderIds={['f1']} />);
      const workItem = screen.getByText('Work').closest('[role="treeitem"]');
      expect(workItem).toHaveAttribute('aria-disabled', 'true');
    });
  });

  describe('Empty State', () => {
    it('should show only "All Notes" when SD has no folders', () => {
      const emptyFolders = [{ sdId: 'sd-1', sdName: 'Empty', folders: [] }];
      render(<FolderPickerList {...defaultProps} folders={emptyFolders} />);
      expect(screen.getByText('All Notes (No Folder)')).toBeInTheDocument();
      expect(screen.queryByText('Work')).not.toBeInTheDocument();
    });
  });
});
