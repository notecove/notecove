/**
 * ImportDialog Tests
 *
 * Tests for the import dialog's folder picker in the configure step.
 * Verifies the tree-style folder picker (FolderPickerList) is used
 * instead of the old flat Select dropdown.
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ImportDialog } from '../ImportDialog';

const mockFolders = [
  { id: 'f1', name: 'Work', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
  { id: 'f2', name: 'Personal', parentId: null, sdId: 'sd-1', order: 1, deleted: false },
  { id: 'f3', name: 'Projects', parentId: 'f1', sdId: 'sd-1', order: 0, deleted: false },
];

const mockElectronAPI = {
  sd: {
    list: jest.fn().mockResolvedValue([{ id: 'sd-1', name: 'My Notes', path: '/path' }]),
    getActive: jest.fn().mockResolvedValue('sd-1'),
  },
  folder: {
    list: jest.fn().mockResolvedValue(mockFolders),
  },
  import: {
    selectSource: jest.fn().mockResolvedValue('/path/to/test.md'),
    scanSource: jest.fn().mockResolvedValue({
      success: true,
      result: {
        rootPath: '/path/to/test.md',
        isDirectory: false,
        totalFiles: 1,
        totalSize: 1024,
      },
    }),
    onProgress: jest.fn().mockReturnValue(() => {}),
    execute: jest.fn(),
    cancel: jest.fn(),
  },
};

/** Helper: render ImportDialog and advance to the configure step */
const renderAtConfigureStep = async () => {
  render(<ImportDialog open={true} onClose={jest.fn()} />);

  // Wait for SD/folder data to load
  await waitFor(() => {
    expect(mockElectronAPI.sd.list).toHaveBeenCalled();
  });

  // Click "Select File" to trigger scan → configure step
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /select file/i }));
  });

  // Wait for configure step to render (source info section is unique to configure step)
  await waitFor(() => {
    expect(screen.getByText('Source')).toBeInTheDocument();
  });
};

describe('ImportDialog - folder picker', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(window, 'electronAPI', {
      value: mockElectronAPI,
      writable: true,
    });
  });

  it('should show folder tree (role=tree) in configure step', async () => {
    await renderAtConfigureStep();

    expect(screen.getByRole('tree')).toBeInTheDocument();
  });

  it('should NOT use a flat combobox for folder selection', async () => {
    await renderAtConfigureStep();

    // The old flat Select for folders had label "Import into folder"
    // and would render as a combobox. Verify it's gone.
    const comboboxes = screen.queryAllByRole('combobox');
    // Only the SD selector combobox should remain, not the folder one
    // (SD selector still uses MUI Select which renders as combobox)
    for (const cb of comboboxes) {
      expect(cb).not.toHaveAccessibleName(/import into folder/i);
    }
  });

  it('should show folders as tree items', async () => {
    await renderAtConfigureStep();

    // Folders should appear as tree items (role=treeitem)
    await waitFor(() => {
      expect(screen.getByText('Work')).toBeInTheDocument();
      expect(screen.getByText('Personal')).toBeInTheDocument();
    });

    const treeItems = screen.getAllByRole('treeitem');
    expect(treeItems.length).toBeGreaterThan(0);
  });

  it('should show "All Notes (No Folder)" option in tree', async () => {
    await renderAtConfigureStep();

    await waitFor(() => {
      expect(screen.getByText('All Notes (No Folder)')).toBeInTheDocument();
    });
  });

  it('should update selection when folder tree item is clicked', async () => {
    await renderAtConfigureStep();

    await waitFor(() => {
      expect(screen.getByText('Personal')).toBeInTheDocument();
    });

    // Click a folder in the tree
    fireEvent.click(screen.getByText('Personal'));

    // The Personal folder should be selected (aria-selected=true)
    const personalItem = screen.getByText('Personal').closest('[role="treeitem"]');
    expect(personalItem).toHaveAttribute('aria-selected', 'true');
  });
});
