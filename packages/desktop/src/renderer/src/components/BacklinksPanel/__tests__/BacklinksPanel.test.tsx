/**
 * BacklinksPanel Component Tests
 *
 * TDD RED phase: Tests written before component implementation.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { BacklinksPanel } from '../BacklinksPanel';
import type { BacklinkListItem } from '../../../types/electron';

// ---- electronAPI mock -------------------------------------------------------

const mockGetBacklinksEnriched = jest.fn();

const mockElectronAPI = {
  link: {
    getBacklinksEnriched: mockGetBacklinksEnriched,
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  (window as any).electronAPI = mockElectronAPI;
});

// ---- Test fixtures ----------------------------------------------------------

const noteBacklink: BacklinkListItem = {
  id: 'note-1',
  title: 'My First Note',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: 1700000000000,
  modified: 1700000000000,
  deleted: false,
  pinned: false,
  contentPreview: 'This note links to the current note with some preview text',
  contentText: 'Full text content',
};

const taskBacklink: BacklinkListItem = {
  id: 'task-note-1',
  title: 'Fix the login bug',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: 1700000000000,
  modified: 1700000000000,
  deleted: false,
  pinned: false,
  contentPreview: 'Task content that links here',
  contentText: 'Full task text',
  task: {
    projectSlugPrefix: 'BUG',
    slug: 'BUG-abc',
    stateName: 'Open',
    stateColor: '#22C55E',
  },
};

// ---- Tests ------------------------------------------------------------------

describe('BacklinksPanel', () => {
  it('renders note backlinks with title and content preview', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([noteBacklink]);

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('My First Note')).toBeInTheDocument();
    });
    expect(screen.getByText(/This note links to the current note/)).toBeInTheDocument();
  });

  it('renders task backlinks with slug colored by state and title', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([taskBacklink]);

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Fix the login bug')).toBeInTheDocument();
    });
    // The slug chip should show the full short slug
    expect(screen.getByText('BUG-abc')).toBeInTheDocument();
  });

  it('shows empty state message when no backlinks', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([]);

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/No other notes link to this note/)).toBeInTheDocument();
    });
  });

  it('shows loading spinner while fetching', () => {
    // Never resolve the promise to keep loading state
    mockGetBacklinksEnriched.mockReturnValue(new Promise(() => {}));

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('calls onNavigateToNote when clicking a note backlink', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([noteBacklink]);
    const onNavigateToNote = jest.fn();

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={onNavigateToNote}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('My First Note')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('My First Note'));
    expect(onNavigateToNote).toHaveBeenCalledWith('note-1');
  });

  it('calls onTaskClick when clicking a task backlink', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([taskBacklink]);
    const onTaskClick = jest.fn();

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={onTaskClick}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Fix the login bug')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Fix the login bug'));
    expect(onTaskClick).toHaveBeenCalledWith('task-note-1');
  });

  it('calls onClose when close button is clicked', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([]);
    const onClose = jest.fn();

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={onClose}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Close backlinks' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close backlinks' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows count chip with correct number', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([noteBacklink, taskBacklink]);

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('2')).toBeInTheDocument();
    });
  });

  it('does not show count chip when no backlinks', async () => {
    mockGetBacklinksEnriched.mockResolvedValue([]);

    render(
      <BacklinksPanel
        noteId="target-note"
        onClose={jest.fn()}
        onNavigateToNote={jest.fn()}
        onTaskClick={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/No other notes link to this note/)).toBeInTheDocument();
    });
    // Count chip should not be present
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });
});
