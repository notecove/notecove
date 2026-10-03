/**
 * NotesListPanel Note Move Handling Tests
 *
 * Tests for note move behavior in All Notes view.
 * Extracted from NotesListPanel.test.tsx for modularity.
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotesListPanel } from '../NotesListPanel';
import {
  mockElectronAPI,
  defaultProps,
  TestWrapper,
  setupMocks,
  noteMovedCallbacks,
} from './test-utils';

describe('NotesListPanel - Note Move Handling in All Notes view', () => {
  beforeEach(() => {
    setupMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should keep note in list when moved to a folder while viewing All Notes', async () => {
    jest.useRealTimers();

    const mockFolders = [{ id: 'folder1', name: 'Projects', parentId: null, deleted: false }];

    const mockNotes = [
      {
        id: 'note1',
        title: 'Test Note',
        sdId: 'default',
        folderId: null, // Note starts in root
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Test content',
        contentText: 'Test content text',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.folder.list.mockResolvedValue(mockFolders);
    mockElectronAPI.folder.listAll.mockResolvedValue([
      {
        sdId: 'default',
        sdName: 'Personal',
        folders: mockFolders.map((f) => ({ ...f, sdId: 'default', order: 0 })),
      },
    ]);
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for note to load
    await waitFor(() => {
      expect(screen.getByText('Test Note')).toBeInTheDocument();
    });

    // Simulate note being moved to a folder
    noteMovedCallbacks.forEach((cb) => {
      cb({ noteId: 'note1', oldFolderId: null, newFolderId: 'folder1' });
    });

    // Note should still be in the list (not removed)
    await waitFor(() => {
      expect(screen.getByText('Test Note')).toBeInTheDocument();
    });

    unmount();
  });

  it('should update folder path display when note is moved to a folder', async () => {
    jest.useRealTimers();

    const mockFolders = [{ id: 'folder1', name: 'Projects', parentId: null, deleted: false }];

    const mockNotes = [
      {
        id: 'note1',
        title: 'Test Note',
        sdId: 'default',
        folderId: null, // Note starts in root (no folder)
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Test content',
        contentText: 'Test content text',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.folder.list.mockResolvedValue(mockFolders);
    mockElectronAPI.folder.listAll.mockResolvedValue([
      {
        sdId: 'default',
        sdName: 'Personal',
        folders: mockFolders.map((f) => ({ ...f, sdId: 'default', order: 0 })),
      },
    ]);
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for note to load
    await waitFor(() => {
      expect(screen.getByText('Test Note')).toBeInTheDocument();
    });

    // Initially no folder path should be displayed
    expect(screen.queryByText('Projects')).not.toBeInTheDocument();

    // Simulate note being moved to the Projects folder
    noteMovedCallbacks.forEach((cb) => {
      cb({ noteId: 'note1', oldFolderId: null, newFolderId: 'folder1' });
    });

    // Folder path should now be displayed
    await waitFor(
      () => {
        expect(screen.getByText('Projects')).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    unmount();
  });

  it('should clear folder path when note is moved back to root', async () => {
    jest.useRealTimers();

    const mockFolders = [{ id: 'folder1', name: 'Projects', parentId: null, deleted: false }];

    const mockNotes = [
      {
        id: 'note1',
        title: 'Test Note',
        sdId: 'default',
        folderId: 'folder1', // Note starts in a folder
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Test content',
        contentText: 'Test content text',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.folder.list.mockResolvedValue(mockFolders);
    mockElectronAPI.folder.listAll.mockResolvedValue([
      {
        sdId: 'default',
        sdName: 'Personal',
        folders: mockFolders.map((f) => ({ ...f, sdId: 'default', order: 0 })),
      },
    ]);
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for note to load with folder path
    await waitFor(() => {
      expect(screen.getByText('Test Note')).toBeInTheDocument();
    });

    // Wait for context to load and folder path to appear
    await waitFor(
      () => {
        expect(screen.getByText('Projects')).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    // Simulate note being moved back to root (null folderId, empty string in event)
    noteMovedCallbacks.forEach((cb) => {
      cb({ noteId: 'note1', oldFolderId: 'folder1', newFolderId: '' });
    });

    // Folder path should be cleared
    await waitFor(() => {
      expect(screen.queryByText('Projects')).not.toBeInTheDocument();
    });

    unmount();
  });

  it('should update folder path when note is moved between folders', async () => {
    jest.useRealTimers();

    const mockFolders = [
      { id: 'folder1', name: 'Projects', parentId: null, deleted: false },
      { id: 'folder2', name: 'Archive', parentId: null, deleted: false },
    ];

    const mockNotes = [
      {
        id: 'note1',
        title: 'Test Note',
        sdId: 'default',
        folderId: 'folder1', // Note starts in Projects folder
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Test content',
        contentText: 'Test content text',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.folder.list.mockResolvedValue(mockFolders);
    mockElectronAPI.folder.listAll.mockResolvedValue([
      {
        sdId: 'default',
        sdName: 'Personal',
        folders: mockFolders.map((f) => ({ ...f, sdId: 'default', order: 0 })),
      },
    ]);
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for note to load
    await waitFor(() => {
      expect(screen.getByText('Test Note')).toBeInTheDocument();
    });

    // Wait for context to load and initial folder path to appear
    await waitFor(
      () => {
        expect(screen.getByText('Projects')).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    // Simulate note being moved to Archive folder
    noteMovedCallbacks.forEach((cb) => {
      cb({ noteId: 'note1', oldFolderId: 'folder1', newFolderId: 'folder2' });
    });

    // Folder path should update to Archive
    await waitFor(() => {
      expect(screen.queryByText('Projects')).not.toBeInTheDocument();
      expect(screen.getByText('Archive')).toBeInTheDocument();
    });

    unmount();
  });

  it('should keep note in list when viewing all-notes:sdId variant', async () => {
    jest.useRealTimers();

    const mockFolders = [{ id: 'folder1', name: 'Projects', parentId: null, deleted: false }];

    const mockNotes = [
      {
        id: 'note1',
        title: 'Test Note',
        sdId: 'sd-123',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Test content',
        contentText: 'Test content text',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.folder.list.mockResolvedValue(mockFolders);
    mockElectronAPI.folder.listAll.mockResolvedValue([
      {
        sdId: 'default',
        sdName: 'Personal',
        folders: mockFolders.map((f) => ({ ...f, sdId: 'default', order: 0 })),
      },
    ]);
    mockElectronAPI.sd.list.mockResolvedValue([
      { id: 'sd-123', name: 'Test SD', path: '/path/to/sd-123' },
    ]);
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'selectedFolderId') return Promise.resolve('all-notes:sd-123');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const { unmount } = render(
      <NotesListPanel {...defaultProps} activeSdId="sd-123" selectedFolderId="all-notes:sd-123" />,
      { wrapper: TestWrapper }
    );

    // Wait for note to load
    await waitFor(() => {
      expect(screen.getByText('Test Note')).toBeInTheDocument();
    });

    // Simulate note being moved to a folder
    noteMovedCallbacks.forEach((cb) => {
      cb({ noteId: 'note1', oldFolderId: null, newFolderId: 'folder1' });
    });

    // Note should still be in the list
    await waitFor(() => {
      expect(screen.getByText('Test Note')).toBeInTheDocument();
    });

    // And folder path should be displayed
    await waitFor(
      () => {
        expect(screen.getByText('Projects')).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    unmount();
  });
});

describe('NotesListPanel - Note moved INTO the open folder (e.g. from another window)', () => {
  beforeEach(() => {
    setupMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('refetches and shows a note that was moved into the currently selected folder', async () => {
    jest.useRealTimers();

    const mockFolders = [
      { id: 'folder1', name: 'Projects', parentId: null, deleted: false },
      { id: 'folder2', name: 'Archive', parentId: null, deleted: false },
    ];
    const movedNote = {
      id: 'note1',
      title: 'Moved In Note',
      sdId: 'default',
      folderId: 'folder1',
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'Test content',
      contentText: 'Test content text',
    };

    // Folder starts empty; the note lives in another folder until the move event arrives
    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.folder.list.mockResolvedValue(mockFolders);
    mockElectronAPI.folder.listAll.mockResolvedValue([
      {
        sdId: 'default',
        sdName: 'Personal',
        folders: mockFolders.map((f) => ({ ...f, sdId: 'default', order: 0 })),
      },
    ]);
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'selectedFolderId') return Promise.resolve('folder1');
      if (key === 'searchQuery') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder1" />, {
      wrapper: TestWrapper,
    });

    await waitFor(() => {
      expect(mockElectronAPI.note.list).toHaveBeenCalled();
    });
    expect(screen.queryByText('Moved In Note')).not.toBeInTheDocument();

    // The move happened in another window; the DB now has the note in folder1
    mockElectronAPI.note.list.mockClear();
    mockElectronAPI.note.list.mockResolvedValue([movedNote]);

    noteMovedCallbacks.forEach((cb) => {
      cb({ noteId: 'note1', oldFolderId: 'folder2', newFolderId: 'folder1' });
    });

    await waitFor(() => {
      expect(screen.getByText('Moved In Note')).toBeInTheDocument();
    });
    // Exactly one refetch for one move event
    expect(mockElectronAPI.note.list).toHaveBeenCalledTimes(1);

    unmount();
  });
});
