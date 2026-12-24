/**
 * NotesListPanel Sorting Tests
 *
 * Tests for the sort option functionality added in Phase 5.1.
 * Tests sorting via the useNotesListFiltering hook directly and via component render.
 */

import { render, screen, within, act, renderHook, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  setupMocks,
  mockElectronAPI,
  defaultProps,
  TestWrapper,
  createTestNote,
} from './test-utils';

// Import the component AFTER mock setup
import { NotesListPanel } from '../NotesListPanel';
import { useNotesListFiltering } from '../hooks/useNotesListFiltering';

describe('NotesListPanel sorting', () => {
  beforeEach(() => {
    setupMocks();
  });

  const testNotes = [
    createTestNote({ id: 'note-a', title: 'Apple', created: 1000, modified: 3000 }),
    createTestNote({ id: 'note-b', title: 'Banana', created: 3000, modified: 1000 }),
    createTestNote({ id: 'note-c', title: 'Cherry', created: 2000, modified: 2000 }),
  ];

  it('should sort by modified date descending by default', async () => {
    mockElectronAPI.note.list.mockResolvedValue(testNotes);

    await act(async () => {
      render(
        <TestWrapper>
          <NotesListPanel {...defaultProps} selectedFolderId="folder-123" />
        </TestWrapper>
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Apple')).toBeInTheDocument();
    });

    const list = screen.getByTestId('notes-list');
    const items = within(list).getAllByRole('listitem');

    // Default sort is modified-desc: Apple (3000), Cherry (2000), Banana (1000)
    expect(items[0]).toHaveTextContent('Apple');
    expect(items[1]).toHaveTextContent('Cherry');
    expect(items[2]).toHaveTextContent('Banana');
  });

  it('exposes list size and position on each row (WCAG 1.3.1, virtualized list)', async () => {
    mockElectronAPI.note.list.mockResolvedValue(testNotes);

    await act(async () => {
      render(
        <TestWrapper>
          <NotesListPanel {...defaultProps} selectedFolderId="folder-123" />
        </TestWrapper>
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Apple')).toBeInTheDocument();
    });

    const items = within(screen.getByTestId('notes-list')).getAllByRole('listitem');
    expect(items.length).toBeGreaterThan(0);
    items.forEach((item, i) => {
      expect(item).toHaveAttribute('aria-setsize', '3');
      expect(item).toHaveAttribute('aria-posinset', String(i + 1));
    });
  });

  it('should always show pinned items first regardless of sort', async () => {
    const notesWithPinned = [
      createTestNote({ id: 'note-a', title: 'Apple', modified: 1000, pinned: false }),
      createTestNote({ id: 'note-b', title: 'Banana', modified: 3000, pinned: false }),
      createTestNote({ id: 'note-c', title: 'Cherry', modified: 2000, pinned: true }),
    ];
    mockElectronAPI.note.list.mockResolvedValue(notesWithPinned);

    await act(async () => {
      render(
        <TestWrapper>
          <NotesListPanel {...defaultProps} selectedFolderId="folder-123" />
        </TestWrapper>
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Cherry')).toBeInTheDocument();
    });

    const list = screen.getByTestId('notes-list');
    const items = within(list).getAllByRole('listitem');

    // Pinned first (Cherry), then by modified desc (Banana, Apple)
    expect(items[0]).toHaveTextContent('Cherry');
    expect(items[1]).toHaveTextContent('Banana');
    expect(items[2]).toHaveTextContent('Apple');
  });

  it('should render a sort dropdown in the header', async () => {
    mockElectronAPI.note.list.mockResolvedValue([]);

    await act(async () => {
      render(
        <TestWrapper>
          <NotesListPanel {...defaultProps} selectedFolderId="folder-123" />
        </TestWrapper>
      );
    });

    expect(screen.getByLabelText('sort by')).toBeInTheDocument();
    expect(screen.getByText('Modified (newest)')).toBeInTheDocument();
  });
});

describe('useNotesListFiltering sorting', () => {
  const testNotes = [
    { ...createTestNote({ id: 'a', title: 'Apple', created: 1000, modified: 3000 }) },
    { ...createTestNote({ id: 'b', title: 'Banana', created: 3000, modified: 1000 }) },
    { ...createTestNote({ id: 'c', title: 'Cherry', created: 2000, modified: 2000 }) },
  ];

  it('should sort by modified-desc by default', () => {
    const { result } = renderHook(() =>
      useNotesListFiltering({ notes: testNotes, tasks: [], selectedFolderId: 'folder-1' })
    );

    const titles = result.current.filteredNotes.map((n) => n.title);
    expect(titles).toEqual(['Apple', 'Cherry', 'Banana']);
  });

  it('should sort by modified-asc', () => {
    const { result } = renderHook(() =>
      useNotesListFiltering({ notes: testNotes, tasks: [], selectedFolderId: 'folder-1' })
    );

    act(() => {
      result.current.setSortOption('modified-asc');
    });

    const titles = result.current.filteredNotes.map((n) => n.title);
    expect(titles).toEqual(['Banana', 'Cherry', 'Apple']);
  });

  it('should sort by title-asc', () => {
    const { result } = renderHook(() =>
      useNotesListFiltering({ notes: testNotes, tasks: [], selectedFolderId: 'folder-1' })
    );

    act(() => {
      result.current.setSortOption('title-asc');
    });

    const titles = result.current.filteredNotes.map((n) => n.title);
    expect(titles).toEqual(['Apple', 'Banana', 'Cherry']);
  });

  it('should sort by title-desc', () => {
    const { result } = renderHook(() =>
      useNotesListFiltering({ notes: testNotes, tasks: [], selectedFolderId: 'folder-1' })
    );

    act(() => {
      result.current.setSortOption('title-desc');
    });

    const titles = result.current.filteredNotes.map((n) => n.title);
    expect(titles).toEqual(['Cherry', 'Banana', 'Apple']);
  });

  it('should sort by created-desc', () => {
    const { result } = renderHook(() =>
      useNotesListFiltering({ notes: testNotes, tasks: [], selectedFolderId: 'folder-1' })
    );

    act(() => {
      result.current.setSortOption('created-desc');
    });

    const titles = result.current.filteredNotes.map((n) => n.title);
    expect(titles).toEqual(['Banana', 'Cherry', 'Apple']);
  });

  it('should sort by created-asc', () => {
    const { result } = renderHook(() =>
      useNotesListFiltering({ notes: testNotes, tasks: [], selectedFolderId: 'folder-1' })
    );

    act(() => {
      result.current.setSortOption('created-asc');
    });

    const titles = result.current.filteredNotes.map((n) => n.title);
    expect(titles).toEqual(['Apple', 'Cherry', 'Banana']);
  });

  it('should keep pinned items first for any sort option', () => {
    const notesWithPinned = [
      createTestNote({ id: 'a', title: 'Apple', modified: 1000, pinned: false }),
      createTestNote({ id: 'b', title: 'Banana', modified: 3000, pinned: false }),
      createTestNote({ id: 'c', title: 'Cherry', modified: 2000, pinned: true }),
    ];

    const { result } = renderHook(() =>
      useNotesListFiltering({ notes: notesWithPinned, tasks: [], selectedFolderId: 'folder-1' })
    );

    act(() => {
      result.current.setSortOption('title-asc');
    });

    const titles = result.current.filteredNotes.map((n) => n.title);
    // Cherry is pinned → first, then A-Z: Apple, Banana
    expect(titles).toEqual(['Cherry', 'Apple', 'Banana']);
  });

  it('should save sort preference when changed', () => {
    const { result } = renderHook(() =>
      useNotesListFiltering({ notes: testNotes, tasks: [], selectedFolderId: 'folder-1' })
    );

    act(() => {
      result.current.setSortOption('title-asc');
    });

    expect(mockElectronAPI.appState.set).toHaveBeenCalledWith(
      'folder-prefs:folder-1',
      expect.stringContaining('"sortOption":"title-asc"')
    );
  });

  it('should load saved sort preference when folder changes', async () => {
    mockElectronAPI.appState.get.mockImplementation((key: string) => {
      if (key === 'folder-prefs:folder-2') {
        return Promise.resolve(
          JSON.stringify({ sortOption: 'created-desc', viewFilter: 'notes', dateFilter: 'week' })
        );
      }
      return Promise.resolve(null);
    });

    const { result, rerender } = renderHook(
      ({ folderId }: { folderId: string }) =>
        useNotesListFiltering({ notes: testNotes, tasks: [], selectedFolderId: folderId }),
      { initialProps: { folderId: 'folder-1' } }
    );

    // Change to folder-2 which has saved prefs
    await act(async () => {
      rerender({ folderId: 'folder-2' });
    });

    // Wait for async load
    await waitFor(() => {
      expect(result.current.sortOption).toBe('created-desc');
    });

    expect(result.current.viewFilter).toBe('notes');
    expect(result.current.dateFilter).toBe('week');
  });

  it('should reset to defaults when folder has no saved prefs', async () => {
    // First set a non-default sort
    const { result, rerender } = renderHook(
      ({ folderId }: { folderId: string }) =>
        useNotesListFiltering({ notes: testNotes, tasks: [], selectedFolderId: folderId }),
      { initialProps: { folderId: 'folder-1' } }
    );

    act(() => {
      result.current.setSortOption('title-desc');
    });
    expect(result.current.sortOption).toBe('title-desc');

    // Change to folder with no saved prefs
    await act(async () => {
      rerender({ folderId: 'folder-no-prefs' });
    });

    await waitFor(() => {
      expect(result.current.sortOption).toBe('modified-desc');
    });

    expect(result.current.viewFilter).toBe('all');
    expect(result.current.dateFilter).toBe('any');
  });

  describe('manual sort', () => {
    it('should sort by folderListPosition when mode is manual', () => {
      const notes = [
        createTestNote({ id: 'a', title: 'Apple', modified: 3000, folderListPosition: 'c0' }),
        createTestNote({ id: 'b', title: 'Banana', modified: 1000, folderListPosition: 'a0' }),
        createTestNote({ id: 'c', title: 'Cherry', modified: 2000, folderListPosition: 'b0' }),
      ];

      const { result } = renderHook(() =>
        useNotesListFiltering({ notes, tasks: [], selectedFolderId: 'folder-1' })
      );

      act(() => {
        result.current.setSortOption('manual');
      });

      const titles = result.current.filteredNotes.map((n) => n.title);
      // Sorted by position: a0 < b0 < c0 → Banana, Cherry, Apple
      expect(titles).toEqual(['Banana', 'Cherry', 'Apple']);
    });

    it('should put items with positions before items without', () => {
      const notes = [
        createTestNote({ id: 'a', title: 'Apple', modified: 3000, folderListPosition: 'b0' }),
        createTestNote({ id: 'b', title: 'Banana', modified: 2000 }), // no position
        createTestNote({ id: 'c', title: 'Cherry', modified: 1000, folderListPosition: 'a0' }),
      ];

      const { result } = renderHook(() =>
        useNotesListFiltering({ notes, tasks: [], selectedFolderId: 'folder-1' })
      );

      act(() => {
        result.current.setSortOption('manual');
      });

      const titles = result.current.filteredNotes.map((n) => n.title);
      // Cherry (a0), Apple (b0), then Banana (no position, last)
      expect(titles).toEqual(['Cherry', 'Apple', 'Banana']);
    });

    it('should sort items without positions by modified desc', () => {
      const notes = [
        createTestNote({ id: 'a', title: 'Apple', modified: 1000 }), // no position
        createTestNote({ id: 'b', title: 'Banana', modified: 3000 }), // no position
        createTestNote({ id: 'c', title: 'Cherry', modified: 2000 }), // no position
      ];

      const { result } = renderHook(() =>
        useNotesListFiltering({ notes, tasks: [], selectedFolderId: 'folder-1' })
      );

      act(() => {
        result.current.setSortOption('manual');
      });

      const titles = result.current.filteredNotes.map((n) => n.title);
      // All without positions: fall back to modified desc
      expect(titles).toEqual(['Banana', 'Cherry', 'Apple']);
    });

    it('should still put pinned items first in manual sort', () => {
      const notes = [
        createTestNote({
          id: 'a',
          title: 'Apple',
          modified: 1000,
          folderListPosition: 'c0',
          pinned: false,
        }),
        createTestNote({
          id: 'b',
          title: 'Banana',
          modified: 2000,
          folderListPosition: 'a0',
          pinned: true,
        }),
        createTestNote({
          id: 'c',
          title: 'Cherry',
          modified: 3000,
          folderListPosition: 'b0',
          pinned: false,
        }),
      ];

      const { result } = renderHook(() =>
        useNotesListFiltering({ notes, tasks: [], selectedFolderId: 'folder-1' })
      );

      act(() => {
        result.current.setSortOption('manual');
      });

      const titles = result.current.filteredNotes.map((n) => n.title);
      // Banana is pinned → first, then by position: a0=Banana already shown, b0=Cherry, c0=Apple
      expect(titles[0]).toBe('Banana');
    });
  });
});
