/**
 * NotesListPanel Date Filter Tests
 *
 * Tests for the date filter dropdown functionality.
 * Extracted from NotesListPanel.test.tsx for modularity.
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NotesListPanel } from '../NotesListPanel';
import { mockElectronAPI, defaultProps, TestWrapper, setupMocks } from './test-utils';

describe('NotesListPanel - Date Filter', () => {
  beforeEach(() => {
    setupMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;

  // Base task template for date filter tests
  const baseTask = {
    id: '12345678-1234-1234-1234-123456789abc',
    title: 'Test Task',
    sdId: 'default',
    folderId: 'folder-1',
    created: now,
    modified: now,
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
    typeNames: ['Bug'],
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    projectSlugPrefix: 'TEST',
    slug: {
      full: 'TEST-123:45678-1234-1234-1234-123456789abc',
      short: 'TEST-123',
      uniquePrefix: '123',
      rest: '45678-1234-1234-1234-123456789abc',
    },
  };

  it('should render date filter dropdown', async () => {
    jest.useRealTimers();
    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.task.list.mockResolvedValue([]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
      wrapper: TestWrapper,
    });

    // Wait for render - find by the select element's id
    await waitFor(() => {
      expect(screen.getByLabelText('Modified')).toBeInTheDocument();
    });

    // Default should be "Any time"
    expect(screen.getByText('Any time')).toBeInTheDocument();

    unmount();
  });

  it('should filter notes by modified date', async () => {
    jest.useRealTimers();

    const recentNote = {
      id: 'recent-note',
      title: 'Recent Note',
      sdId: 'default',
      folderId: 'folder-1',
      created: now,
      modified: now - 2 * day, // 2 days ago
      deleted: false,
      pinned: false,
      contentPreview: 'Preview',
      contentText: 'Content',
    };

    const oldNote = {
      id: 'old-note',
      title: 'Old Note',
      sdId: 'default',
      folderId: 'folder-1',
      created: now - 60 * day,
      modified: now - 60 * day, // 60 days ago
      deleted: false,
      pinned: false,
      contentPreview: 'Preview',
      contentText: 'Content',
    };

    mockElectronAPI.note.list.mockResolvedValue([recentNote, oldNote]);
    mockElectronAPI.task.list.mockResolvedValue([]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
      wrapper: TestWrapper,
    });

    // Wait for both notes to appear
    await waitFor(() => {
      expect(screen.getByText('Recent Note')).toBeInTheDocument();
      expect(screen.getByText('Old Note')).toBeInTheDocument();
    });

    // Open dropdown and select "Last 7 days" - use the select id
    const dropdown = screen.getByLabelText('Modified');
    fireEvent.mouseDown(dropdown);

    const weekOption = await screen.findByRole('option', { name: 'Last 7 days' });
    fireEvent.click(weekOption);

    // Only recent note should be visible
    await waitFor(() => {
      expect(screen.getByText('Recent Note')).toBeInTheDocument();
      expect(screen.queryByText('Old Note')).not.toBeInTheDocument();
    });

    // Header count should update
    expect(screen.getByText('Notes (1)')).toBeInTheDocument();

    unmount();
  });

  it('should filter tasks by modified date', async () => {
    jest.useRealTimers();

    const recentTask = {
      ...baseTask,
      id: '12345678-1234-1234-1234-123456789abc',
      title: 'Recent Task',
      modified: now - 2 * day, // 2 days ago
    };

    const oldTask = {
      ...baseTask,
      id: '12345678-1234-1234-1234-123456789def',
      title: 'Old Task',
      modified: now - 60 * day, // 60 days ago
    };

    mockElectronAPI.note.list.mockResolvedValue([]);
    mockElectronAPI.task.list.mockResolvedValue([recentTask, oldTask]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
      wrapper: TestWrapper,
    });

    // Wait for both tasks to appear
    await waitFor(() => {
      expect(screen.getByText('Recent Task')).toBeInTheDocument();
      expect(screen.getByText('Old Task')).toBeInTheDocument();
    });

    // Open dropdown and select "Last 30 days"
    const dropdown = screen.getByLabelText('Modified');
    fireEvent.mouseDown(dropdown);

    const monthOption = await screen.findByRole('option', { name: 'Last 30 days' });
    fireEvent.click(monthOption);

    // Only recent task should be visible
    await waitFor(() => {
      expect(screen.getByText('Recent Task')).toBeInTheDocument();
      expect(screen.queryByText('Old Task')).not.toBeInTheDocument();
    });

    unmount();
  });

  it('should show empty message when no items match date filter', async () => {
    jest.useRealTimers();

    const oldNote = {
      id: 'old-note',
      title: 'Old Note',
      sdId: 'default',
      folderId: 'folder-1',
      created: now - 60 * day,
      modified: now - 60 * day, // 60 days ago
      deleted: false,
      pinned: false,
      contentPreview: 'Preview',
      contentText: 'Content',
    };

    mockElectronAPI.note.list.mockResolvedValue([oldNote]);
    mockElectronAPI.task.list.mockResolvedValue([]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="folder-1" />, {
      wrapper: TestWrapper,
    });

    // Wait for both note and date filter dropdown to appear (indicates loading complete)
    await waitFor(() => {
      expect(screen.getByText('Old Note')).toBeInTheDocument();
      expect(screen.getByLabelText('Modified')).toBeInTheDocument();
    });

    // Open dropdown and select "Today"
    const dropdown = screen.getByLabelText('Modified');
    fireEvent.mouseDown(dropdown);

    const todayOption = await screen.findByRole('option', { name: 'Today' });
    fireEvent.click(todayOption);

    // Should show empty message specific to date filter (uses 'items' since viewFilter defaults to 'all')
    await waitFor(
      () => {
        expect(screen.getByText('No items match the date filter')).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    unmount();
  });

  it('should show date filter dropdown for special folders', async () => {
    jest.useRealTimers();
    mockElectronAPI.note.list.mockResolvedValue([]);

    const { unmount } = render(<NotesListPanel {...defaultProps} selectedFolderId="all-notes" />, {
      wrapper: TestWrapper,
    });

    // Date filter should still be visible for special folders
    await waitFor(() => {
      expect(screen.getByLabelText('Modified')).toBeInTheDocument();
    });

    unmount();
  });
});
