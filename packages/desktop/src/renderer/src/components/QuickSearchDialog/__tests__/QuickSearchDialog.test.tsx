/**
 * QuickSearchDialog Tests
 *
 * Tests for the Cmd+O quick search and open dialog.
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { QuickSearchDialog } from '../QuickSearchDialog';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';
import type { UnifiedSearchResult } from '@notecove/shared';

const mockSearchUnified = jest.fn().mockResolvedValue([]);
const mockGetRecentlyModified = jest.fn().mockResolvedValue([]);
const mockGetMetadata = jest.fn();
const mockTaskGet = jest.fn();

const mockElectronAPI = {
  note: {
    searchUnified: mockSearchUnified,
    getRecentlyModified: mockGetRecentlyModified,
    getMetadata: mockGetMetadata,
  },
  task: {
    get: mockTaskGet,
  },
  folder: {
    get: jest.fn().mockResolvedValue(null),
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  setWindowElectronAPI(mockElectronAPI);
});

afterEach(() => {
  jest.useRealTimers();
});

const defaultProps = {
  open: true,
  onClose: jest.fn(),
  onSelectNote: jest.fn(),
  onSelectTask: jest.fn(),
  recentItems: [] as { id: string; type: 'note' | 'task' }[],
};

const mockNoteResult: UnifiedSearchResult = {
  type: 'note',
  noteId: 'note-1',
  title: 'My Test Note',
  snippet: 'Some content here',
  rank: 1,
  folderId: 'folder-1',
  created: Date.now(),
  modified: Date.now(),
  sdId: 'sd-1',
};

const mockTaskResult: UnifiedSearchResult = {
  type: 'task',
  taskId: 'task-1',
  noteId: 'task-1',
  title: 'My Test Task',
  snippet: 'Task description',
  rank: 2,
  projectId: 'project-1',
  projectSlugPrefix: 'NOTE',
  stateId: 'state-1',
  stateName: 'Doing',
  stateColor: '#0088ff',
  priority: 3 as const,
  folderId: 'folder-1',
  created: Date.now(),
  modified: Date.now(),
  sdId: 'sd-1',
};

describe('QuickSearchDialog', () => {
  it('should render when open=true', () => {
    render(<QuickSearchDialog {...defaultProps} />);
    expect(screen.getByPlaceholderText(/search notes and tasks/i)).toBeInTheDocument();
  });

  it('should not render when open=false', () => {
    render(<QuickSearchDialog {...defaultProps} open={false} />);
    expect(screen.queryByPlaceholderText(/search notes and tasks/i)).not.toBeInTheDocument();
  });

  it('should call onClose when Escape is pressed', () => {
    render(<QuickSearchDialog {...defaultProps} />);
    const input = screen.getByPlaceholderText(/search notes and tasks/i);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(defaultProps.onClose).toHaveBeenCalled();
  });

  it('should call searchUnified when typing (debounced)', async () => {
    mockSearchUnified.mockResolvedValue([mockNoteResult]);
    render(<QuickSearchDialog {...defaultProps} />);

    const input = screen.getByPlaceholderText(/search notes and tasks/i);
    fireEvent.change(input, { target: { value: 'test' } });

    // Advance past debounce timer
    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(mockSearchUnified).toHaveBeenCalledWith('test', expect.any(Number));
    });
  });

  it('should display search results', async () => {
    mockSearchUnified.mockResolvedValue([mockNoteResult, mockTaskResult]);
    render(<QuickSearchDialog {...defaultProps} />);

    const input = screen.getByPlaceholderText(/search notes and tasks/i);
    fireEvent.change(input, { target: { value: 'test' } });

    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(screen.getByText('My Test Note')).toBeInTheDocument();
      expect(screen.getByText('My Test Task')).toBeInTheDocument();
    });
  });

  describe('screen reader announcements (WCAG 4.1.3)', () => {
    const search = async (): Promise<void> => {
      render(<QuickSearchDialog {...defaultProps} />);
      fireEvent.change(screen.getByPlaceholderText(/search notes and tasks/i), {
        target: { value: 'test' },
      });
      act(() => {
        jest.advanceTimersByTime(300);
      });
    };

    it('announces the number of results', async () => {
      mockSearchUnified.mockResolvedValue([mockNoteResult, mockTaskResult]);
      await search();
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('2 results');
      });
    });

    it('announces a single result in the singular', async () => {
      mockSearchUnified.mockResolvedValue([mockNoteResult]);
      await search();
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('1 result');
      });
      expect(screen.getByRole('status')).not.toHaveTextContent('1 results');
    });

    it('announces when there are no results', async () => {
      mockSearchUnified.mockResolvedValue([]);
      await search();
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('No results found');
      });
    });

    it('announces nothing before the user has typed a query', () => {
      render(<QuickSearchDialog {...defaultProps} />);
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });
  });

  it('should call onSelectNote when a note result is clicked', async () => {
    mockSearchUnified.mockResolvedValue([mockNoteResult]);
    render(<QuickSearchDialog {...defaultProps} />);

    const input = screen.getByPlaceholderText(/search notes and tasks/i);
    fireEvent.change(input, { target: { value: 'test' } });

    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(screen.getByText('My Test Note')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('My Test Note'));
    expect(defaultProps.onSelectNote).toHaveBeenCalledWith('note-1');
    expect(defaultProps.onClose).toHaveBeenCalled();
  });

  it('should call onSelectTask when a task result is clicked', async () => {
    mockSearchUnified.mockResolvedValue([mockTaskResult]);
    render(<QuickSearchDialog {...defaultProps} />);

    const input = screen.getByPlaceholderText(/search notes and tasks/i);
    fireEvent.change(input, { target: { value: 'test' } });

    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(screen.getByText('My Test Task')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('My Test Task'));
    expect(defaultProps.onSelectTask).toHaveBeenCalledWith('task-1');
    expect(defaultProps.onClose).toHaveBeenCalled();
  });

  it('should display task slug prefix for task results', async () => {
    mockSearchUnified.mockResolvedValue([mockTaskResult]);
    render(<QuickSearchDialog {...defaultProps} />);

    const input = screen.getByPlaceholderText(/search notes and tasks/i);
    fireEvent.change(input, { target: { value: 'test' } });

    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(screen.getByText('My Test Task')).toBeInTheDocument();
    });

    // Should show the project slug prefix somewhere
    expect(screen.getByText(/NOTE/)).toBeInTheDocument();
  });

  it('should navigate results with arrow keys', async () => {
    mockSearchUnified.mockResolvedValue([mockNoteResult, mockTaskResult]);
    render(<QuickSearchDialog {...defaultProps} />);

    const input = screen.getByPlaceholderText(/search notes and tasks/i);
    fireEvent.change(input, { target: { value: 'test' } });

    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(screen.getByText('My Test Note')).toBeInTheDocument();
    });

    // Arrow down to select first result
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    // Arrow down to select second result
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    // Enter to select
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(defaultProps.onSelectTask).toHaveBeenCalledWith('task-1');
  });

  it('should show recently modified items in empty state', async () => {
    mockGetRecentlyModified.mockResolvedValue([mockNoteResult]);
    render(<QuickSearchDialog {...defaultProps} />);

    await waitFor(() => {
      expect(screen.getByText(/recently modified/i)).toBeInTheDocument();
      expect(screen.getByText('My Test Note')).toBeInTheDocument();
    });
  });

  it('should show recently opened items in empty state', async () => {
    mockGetMetadata.mockResolvedValue({
      noteId: 'note-1',
      title: 'Recent Note',
      sdId: 'sd-1',
      folderId: null,
    });

    render(<QuickSearchDialog {...defaultProps} recentItems={[{ id: 'note-1', type: 'note' }]} />);

    await waitFor(() => {
      expect(screen.getByText(/recently opened/i)).toBeInTheDocument();
      expect(screen.getByText('Recent Note')).toBeInTheDocument();
    });
  });

  it('should clear search and show empty state when input is cleared', async () => {
    mockSearchUnified.mockResolvedValue([mockNoteResult]);
    mockGetRecentlyModified.mockResolvedValue([mockTaskResult]);
    render(<QuickSearchDialog {...defaultProps} />);

    const input = screen.getByPlaceholderText(/search notes and tasks/i);

    // Type to trigger search
    fireEvent.change(input, { target: { value: 'test' } });
    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(screen.getByText('My Test Note')).toBeInTheDocument();
    });

    // Clear input
    fireEvent.change(input, { target: { value: '' } });

    await waitFor(() => {
      expect(screen.getByText(/recently modified/i)).toBeInTheDocument();
    });
  });
});
