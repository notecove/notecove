/**
 * Tests for useNoteContextMenu hook — handleCopyNoteId and handleCopyNoteLink.
 */

import { renderHook, act } from '@testing-library/react';
import { useNoteContextMenu } from '../useNoteContextMenu';
import type { Note } from '../../NotesListPanelUtils';
import { setWindowElectronAPI } from '../../../../__tests__/test-utils';

// Mock clipboard API
const mockWriteText = jest.fn().mockResolvedValue(undefined);
Object.defineProperty(navigator, 'clipboard', {
  value: { writeText: mockWriteText },
  writable: true,
  configurable: true,
});

// Minimal electronAPI stubs required by the hook
beforeAll(() => {
  setWindowElectronAPI({
    note: {
      delete: jest.fn().mockResolvedValue(undefined),
      duplicate: jest.fn().mockResolvedValue([]),
      togglePin: jest.fn().mockResolvedValue(undefined),
      restore: jest.fn().mockResolvedValue(undefined),
      permanentDelete: jest.fn().mockResolvedValue(undefined),
      openInNewWindow: jest.fn().mockResolvedValue(undefined),
      move: jest.fn().mockResolvedValue(undefined),
    },
    sd: { list: jest.fn().mockResolvedValue([]) },
    folder: { list: jest.fn().mockResolvedValue([]) },
  });
});

afterEach(() => {
  jest.clearAllMocks();
});

function mockNote(id: string, overrides: Partial<Note> = {}): Note {
  return {
    id,
    title: `Note ${id}`,
    sdId: 'sd-1',
    folderId: null,
    created: Date.now(),
    modified: Date.now(),
    deleted: false,
    pinned: false,
    contentPreview: '',
    contentText: '',
    ...overrides,
  };
}

describe('useNoteContextMenu', () => {
  const notes = [mockNote('note-1'), mockNote('note-2')];
  const setError = jest.fn();
  const setSelectedNoteIds = jest.fn();
  const onNoteSelect = jest.fn();
  const fetchNotes = jest.fn().mockResolvedValue(undefined);

  const defaultHookArgs = {
    notes,
    selectedNoteIds: new Set<string>(),
    selectedNoteId: null,
    activeSdId: 'sd-1',
    selectedFolderId: null,
    setSelectedNoteIds,
    onNoteSelect,
    fetchNotes,
    setError,
  };

  function makeMouseEvent(x = 100, y = 100): React.MouseEvent {
    return {
      preventDefault: jest.fn(),
      clientX: x,
      clientY: y,
    } as unknown as React.MouseEvent;
  }

  describe('handleCopyNoteId', () => {
    it('copies the note id to clipboard', async () => {
      const { result } = renderHook(() => useNoteContextMenu(defaultHookArgs));

      // Open context menu on note-1
      act(() => {
        result.current.handleContextMenu(makeMouseEvent(), 'note-1');
      });

      // Call copy handler
      await act(async () => {
        await result.current.handleCopyNoteId();
      });

      expect(mockWriteText).toHaveBeenCalledTimes(1);
      expect(mockWriteText).toHaveBeenCalledWith('note-1');
    });

    it('closes the context menu after copying', async () => {
      const { result } = renderHook(() => useNoteContextMenu(defaultHookArgs));

      act(() => {
        result.current.handleContextMenu(makeMouseEvent(), 'note-1');
      });
      expect(result.current.contextMenu).not.toBeNull();

      await act(async () => {
        await result.current.handleCopyNoteId();
      });

      expect(result.current.contextMenu).toBeNull();
    });

    it('does nothing when no context menu is open', async () => {
      const { result } = renderHook(() => useNoteContextMenu(defaultHookArgs));

      await act(async () => {
        await result.current.handleCopyNoteId();
      });

      expect(mockWriteText).not.toHaveBeenCalled();
    });
  });

  describe('handleCopyNoteLink', () => {
    it('copies [[noteId|title]] to clipboard and closes the menu', async () => {
      const { result } = renderHook(() => useNoteContextMenu(defaultHookArgs));

      act(() => {
        result.current.handleContextMenu(makeMouseEvent(), 'note-1');
      });
      await act(async () => {
        await result.current.handleCopyNoteLink();
      });

      expect(mockWriteText).toHaveBeenCalledWith('[[note-1|Note note-1]]');
      expect(result.current.contextMenu).toBeNull();
    });

    it('falls back to "Untitled" when the note has no title', async () => {
      const untitled = [mockNote('note-3', { title: '' })];
      const { result } = renderHook(() =>
        useNoteContextMenu({ ...defaultHookArgs, notes: untitled })
      );

      act(() => {
        result.current.handleContextMenu(makeMouseEvent(), 'note-3');
      });
      await act(async () => {
        await result.current.handleCopyNoteLink();
      });

      expect(mockWriteText).toHaveBeenCalledWith('[[note-3|Untitled]]');
    });

    it('does nothing when no context menu is open', async () => {
      const { result } = renderHook(() => useNoteContextMenu(defaultHookArgs));

      await act(async () => {
        await result.current.handleCopyNoteLink();
      });

      expect(mockWriteText).not.toHaveBeenCalled();
    });
  });
});
