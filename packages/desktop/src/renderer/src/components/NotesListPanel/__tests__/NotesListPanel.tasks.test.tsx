/**
 * NotesListPanel Task Integration Tests
 *
 * Tests for task display and interaction in the notes list panel.
 * Extracted from NotesListPanel.test.tsx for modularity.
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotesListPanel } from '../NotesListPanel';
import { mockElectronAPI, defaultProps, TestWrapper, setupMocks } from './test-utils';

describe('NotesListPanel - Task Integration', () => {
  beforeEach(() => {
    setupMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // Use a valid UUID format for task ID
  const mockTaskId = '12345678-1234-1234-1234-123456789abc';
  const mockTask = {
    id: mockTaskId,
    title: 'Test Task',
    sdId: 'default',
    folderId: 'folder-1',
    created: Date.now() - 100000,
    modified: Date.now() - 10000,
    deleted: false,
    pinned: false,
    projectId: 'project-1',
    stateId: 'state-1',
    priority: 3 as const,
    typeId: 'type-1',
    color: 'red' as const,
    parentTaskId: null,
    contentPreview: 'Task description preview',
    stateName: 'In Progress',
    stateColor: '#0000ff',
    isTerminal: false,
    typeName: 'Bug',
    childCount: 0,
    hasUncompletedBlockers: false,
    projectSlugPrefix: 'TEST',
  };

  it('should display tasks alongside notes for regular folders', async () => {
    jest.useRealTimers();

    const mockNotes = [
      {
        id: 'note1',
        title: 'Test Note',
        sdId: 'default',
        folderId: 'folder-1',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Note preview',
        contentText: 'Note content',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.task.list.mockResolvedValue([mockTask]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
      wrapper: TestWrapper,
    });

    // Wait for notes and tasks to load
    await waitFor(() => {
      expect(screen.getByText('Test Note')).toBeInTheDocument();
    });

    // Task should also be visible
    await waitFor(() => {
      expect(screen.getByText('Test Task')).toBeInTheDocument();
    });

    unmount();
  });

  it('should show view filter toggle for regular folders', async () => {
    jest.useRealTimers();

    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.task.list.mockResolvedValue([]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
      wrapper: TestWrapper,
    });

    // Wait for component to load
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /show all/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /show notes only/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /show tasks only/i })).toBeInTheDocument();
    });

    unmount();
  });

  it('should show view filter for all-notes folder', async () => {
    jest.useRealTimers();

    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.task.list.mockResolvedValue([]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for component to load - view filter should be visible for all-notes
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /show all/i })).toBeInTheDocument();
    });

    unmount();
  });

  it('should show view filter for recently-deleted folder', async () => {
    jest.useRealTimers();

    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.task.list.mockResolvedValue([]);

    const { unmount } = render(
      <NotesListPanel {...defaultProps} selectedFolderId="recently-deleted" />,
      { wrapper: TestWrapper }
    );

    // Wait for component to load - view filter should be visible for recently-deleted (like all-notes)
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /show all/i })).toBeInTheDocument();
    });

    unmount();
  });

  it('should fetch deleted tasks for recently-deleted folder', async () => {
    jest.useRealTimers();

    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.task.list.mockClear();

    const { unmount } = render(
      <NotesListPanel {...defaultProps} selectedFolderId="recently-deleted" />,
      { wrapper: TestWrapper }
    );

    // Wait for component to load
    await waitFor(() => {
      expect(mockElectronAPI.note.list).toHaveBeenCalled();
    });

    // Task.list should be called with deleted filter for recently-deleted folder
    expect(mockElectronAPI.task.list).toHaveBeenCalledWith({ sdId: 'default', deleted: true });

    unmount();
  });

  it('should fetch all tasks for all-notes folder', async () => {
    jest.useRealTimers();

    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.task.list.mockResolvedValue([mockTask]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Wait for component to load
    await waitFor(() => {
      expect(mockElectronAPI.note.list).toHaveBeenCalled();
    });

    // Task.list should be called with sdId filter for all-notes view
    await waitFor(() => {
      expect(mockElectronAPI.task.list).toHaveBeenCalledWith({ sdId: 'default' });
    });

    unmount();
  });

  it('should call onTaskSelect when task is clicked', async () => {
    jest.useRealTimers();

    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.task.list.mockResolvedValue([mockTask]);

    const onTaskSelect = jest.fn();
    const { unmount } = render(
      <NotesListPanel {...defaultProps} selectedFolderId="folder-1" onTaskSelect={onTaskSelect} />,
      { wrapper: TestWrapper }
    );

    // Wait for task to load
    await waitFor(() => {
      expect(screen.getByText('Test Task')).toBeInTheDocument();
    });

    // Click the task card
    const taskCard = screen.getByTestId(`task-card-${mockTaskId}`);
    taskCard.click();

    await waitFor(() => {
      expect(onTaskSelect).toHaveBeenCalledWith(mockTaskId);
    });

    unmount();
  });

  it('should clear note selection when task is clicked', async () => {
    jest.useRealTimers();

    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.task.list.mockResolvedValue([mockTask]);

    const onNoteSelect = jest.fn();
    const onTaskSelect = jest.fn();
    const { unmount } = render(
      <NotesListPanel
        {...defaultProps}
        selectedFolderId="folder-1"
        onNoteSelect={onNoteSelect}
        onTaskSelect={onTaskSelect}
      />,
      { wrapper: TestWrapper }
    );

    // Wait for task to load
    await waitFor(() => {
      expect(screen.getByText('Test Task')).toBeInTheDocument();
    });

    // Click the task card
    const taskCard = screen.getByTestId(`task-card-${mockTaskId}`);
    taskCard.click();

    await waitFor(() => {
      // Note selection should be cleared
      expect(onNoteSelect).toHaveBeenCalledWith(null);
      // Task should be selected
      expect(onTaskSelect).toHaveBeenCalledWith(mockTaskId);
    });

    unmount();
  });

  it('should show task count in header', async () => {
    jest.useRealTimers();

    const mockNotes = [
      {
        id: 'note1',
        title: 'Test Note',
        sdId: 'default',
        folderId: 'folder-1',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Preview',
        contentText: 'Content',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.task.list.mockResolvedValue([mockTask]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
      wrapper: TestWrapper,
    });

    // Wait for content to load - should show total count
    await waitFor(() => {
      expect(screen.getByText('Items (2)')).toBeInTheDocument();
    });

    // Toggle buttons should show individual counts
    expect(screen.getByText(/Notes \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/Tasks \(1\)/)).toBeInTheDocument();

    unmount();
  });

  it('should show divider between notes and tasks', async () => {
    jest.useRealTimers();

    const mockNotes = [
      {
        id: 'note1',
        title: 'Test Note',
        sdId: 'default',
        folderId: 'folder-1',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Preview',
        contentText: 'Content',
      },
    ];

    mockElectronAPI.note.list.mockResolvedValue(mockNotes);
    mockElectronAPI.task.list.mockResolvedValue([mockTask]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
      wrapper: TestWrapper,
    });

    // Wait for content to load
    await waitFor(() => {
      expect(screen.getByText('Test Note')).toBeInTheDocument();
      expect(screen.getByText('Test Task')).toBeInTheDocument();
    });

    // Should show "Tasks" divider
    expect(screen.getByText('Tasks')).toBeInTheDocument();

    unmount();
  });
});
