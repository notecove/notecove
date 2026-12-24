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

const mockAllFolders = [
  {
    sdId: 'sd-1',
    sdName: 'My Notes',
    folders: [
      { id: 'f1', name: 'Work', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
      { id: 'f2', name: 'Personal', parentId: null, sdId: 'sd-1', order: 1, deleted: false },
      { id: 'f3', name: 'Projects', parentId: 'f1', sdId: 'sd-1', order: 0, deleted: false },
    ],
  },
];

const mockElectronAPI = {
  sd: {
    getActive: jest.fn().mockResolvedValue('sd-1'),
  },
  folder: {
    listAll: jest.fn().mockResolvedValue(mockAllFolders),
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
    getPendingOpenFile: jest.fn().mockResolvedValue(null),
    onOpenFile: jest.fn().mockReturnValue(() => {}),
  },
};

/** Helper: render ImportDialog and advance to the configure step */
const renderAtConfigureStep = async () => {
  render(<ImportDialog open={true} onClose={jest.fn()} />);

  // Wait for folder data to load
  await waitFor(() => {
    expect(mockElectronAPI.folder.listAll).toHaveBeenCalled();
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

  it('should NOT use a combobox for folder or SD selection', async () => {
    await renderAtConfigureStep();

    // No combobox dropdowns should exist — folder selection uses a tree, not a dropdown
    const comboboxes = screen.queryAllByRole('combobox');
    expect(comboboxes).toHaveLength(0);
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

  it('should show select buttons when no initialFilePath provided', async () => {
    render(<ImportDialog open={true} onClose={jest.fn()} />);

    await waitFor(() => {
      expect(mockElectronAPI.folder.listAll).toHaveBeenCalled();
    });

    expect(screen.getByRole('button', { name: /select file/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /select folder/i })).toBeInTheDocument();
  });

  it('should show multi-SD tree with SD headers when multiple SDs exist', async () => {
    // Override mock to return multiple SDs
    const multiSdFolders = [
      {
        sdId: 'sd-1',
        sdName: 'My Notes',
        folders: [
          { id: 'f1', name: 'Work', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
        ],
      },
      {
        sdId: 'sd-2',
        sdName: 'Shared Notes',
        folders: [
          { id: 'f4', name: 'Team', parentId: null, sdId: 'sd-2', order: 0, deleted: false },
        ],
      },
    ];
    mockElectronAPI.folder.listAll.mockResolvedValueOnce(multiSdFolders);

    await renderAtConfigureStep();

    // folder.listAll should have been called
    expect(mockElectronAPI.folder.listAll).toHaveBeenCalled();

    // Both SD names should appear in the tree as headers
    await waitFor(() => {
      expect(screen.getByText('My Notes')).toBeInTheDocument();
      expect(screen.getByText('Shared Notes')).toBeInTheDocument();
    });

    // No combobox for SD selection should exist
    const comboboxes = screen.queryAllByRole('combobox');
    expect(comboboxes).toHaveLength(0);
  });
});

describe('ImportDialog - initialFilePath prop', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockElectronAPI.import.scanSource.mockResolvedValue({
      success: true,
      result: {
        rootPath: '/Users/drew/notes/meeting.md',
        isDirectory: false,
        totalFiles: 1,
        totalSize: 512,
      },
    });
    Object.defineProperty(window, 'electronAPI', {
      value: mockElectronAPI,
      writable: true,
    });
  });

  it('auto-scans the initialFilePath when dialog opens', async () => {
    render(
      <ImportDialog
        open={true}
        onClose={jest.fn()}
        initialFilePath="/Users/drew/notes/meeting.md"
      />
    );

    await waitFor(() => {
      expect(mockElectronAPI.import.scanSource).toHaveBeenCalledWith(
        '/Users/drew/notes/meeting.md'
      );
    });
  });

  it('skips to the configure step (shows Source section, not Select buttons)', async () => {
    render(
      <ImportDialog
        open={true}
        onClose={jest.fn()}
        initialFilePath="/Users/drew/notes/meeting.md"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Source')).toBeInTheDocument();
    });

    // Select step buttons must NOT be present
    expect(screen.queryByRole('button', { name: /select file/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /select folder/i })).not.toBeInTheDocument();
  });

  it('does not auto-scan when initialFilePath is not provided', async () => {
    render(<ImportDialog open={true} onClose={jest.fn()} />);

    await waitFor(() => {
      expect(mockElectronAPI.folder.listAll).toHaveBeenCalled();
    });

    expect(mockElectronAPI.import.scanSource).not.toHaveBeenCalled();
  });

  it('resets to select step when dialog is closed and reopened without initialFilePath', async () => {
    const { rerender } = render(
      <ImportDialog
        open={true}
        onClose={jest.fn()}
        initialFilePath="/Users/drew/notes/meeting.md"
      />
    );

    // Confirm configure step reached
    await waitFor(() => {
      expect(screen.getByText('Source')).toBeInTheDocument();
    });

    // Close dialog
    rerender(<ImportDialog open={false} onClose={jest.fn()} />);

    // Reopen without initialFilePath
    rerender(<ImportDialog open={true} onClose={jest.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /select file/i })).toBeInTheDocument();
    });
  });
});
