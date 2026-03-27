/**
 * NotesListPanel Task Move Dialog Tests
 *
 * Verifies the "Move to folder..." task context menu action
 * uses a tree-style folder picker (FolderPickerDialog / role="tree")
 * instead of the old flat RadioGroup.
 */

import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotesListPanel } from '../NotesListPanel';
import { mockElectronAPI, defaultProps, TestWrapper, setupMocks } from './test-utils';

describe('NotesListPanel - Task Move to Folder Dialog', () => {
  const mockTaskId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const mockTask = {
    id: mockTaskId,
    title: 'My Task',
    sdId: 'default',
    folderId: 'folder-123',
    created: Date.now() - 100000,
    modified: Date.now() - 10000,
    deleted: false,
    pinned: false,
    projectId: null,
    stateId: 'todo',
    priority: 3 as const,
    typeId: null,
    color: null,
    parentTaskId: null,
    contentPreview: '',
    stateName: 'To Do',
    stateColor: '#6B7280',
    isTerminal: false,
    typeName: null,
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    projectSlugPrefix: null,
    slug: {
      full: 'aaa:aaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      short: 'aaa',
      uniquePrefix: 'aaa',
      rest: 'aaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    },
  };

  const mockFolders = [
    {
      id: 'folder-123',
      name: 'Projects',
      parentId: null,
      sdId: 'default',
      order: 0,
      deleted: false,
    },
    {
      id: 'folder-456',
      name: 'Archive',
      parentId: null,
      sdId: 'default',
      order: 1,
      deleted: false,
    },
    {
      id: 'folder-789',
      name: 'Work',
      parentId: 'folder-123',
      sdId: 'default',
      order: 0,
      deleted: false,
    },
  ];

  beforeEach(() => {
    setupMocks();
    mockElectronAPI.task.list.mockResolvedValue([mockTask]);
    // Mock folder.list to return folders for the task move flow
    mockElectronAPI.folder.list.mockResolvedValue(mockFolders);
    // Ensure task.move is available
    (mockElectronAPI.task as unknown as Record<string, jest.Mock>)['move'] = jest
      .fn()
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should show a folder tree (role=tree) when "Move to folder..." is clicked', async () => {
    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-123" />, {
      wrapper: TestWrapper,
    });

    // Wait for task to render
    await waitFor(() => {
      expect(screen.getByText('My Task')).toBeInTheDocument();
    });

    // Right-click the task to open context menu
    await act(async () => {
      fireEvent.contextMenu(screen.getByText('My Task'));
    });

    // Click "Move to folder..." in the context menu
    const moveToFolder = await waitFor(() => screen.getByText(/move to folder/i));

    await act(async () => {
      fireEvent.click(moveToFolder);
    });

    // Wait for the folder picker dialog with tree widget to appear
    await waitFor(() => {
      expect(screen.getByRole('tree')).toBeInTheDocument();
    });

    unmount();
  });

  it('should NOT use RadioGroup in the task move dialog', async () => {
    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-123" />, {
      wrapper: TestWrapper,
    });

    await waitFor(() => {
      expect(screen.getByText('My Task')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.contextMenu(screen.getByText('My Task'));
    });

    const moveToFolder = await waitFor(() => screen.getByText(/move to folder/i));

    await act(async () => {
      fireEvent.click(moveToFolder);
    });

    // RadioGroup should NOT be present
    await waitFor(() => {
      expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    });

    unmount();
  });

  it('should show folder names as tree items in the task move dialog', async () => {
    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-123" />, {
      wrapper: TestWrapper,
    });

    await waitFor(() => {
      expect(screen.getByText('My Task')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.contextMenu(screen.getByText('My Task'));
    });

    const moveToFolder = await waitFor(() => screen.getByText(/move to folder/i));

    await act(async () => {
      fireEvent.click(moveToFolder);
    });

    // Wait for folders to load and appear as tree items
    await waitFor(() => {
      expect(screen.getByText('Archive')).toBeInTheDocument();
    });

    const treeItems = screen.getAllByRole('treeitem');
    expect(treeItems.length).toBeGreaterThan(0);

    unmount();
  });
});
