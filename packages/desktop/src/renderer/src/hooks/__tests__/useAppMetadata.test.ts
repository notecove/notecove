/**
 * Tests for useAppMetadata hook.
 *
 * Covers the metadata error handling fix: when getMetadata IPC throws,
 * selectedNoteSdId must become null (not stay undefined), so NoteBreadcrumb
 * exits the "loading" state rather than showing skeleton indefinitely.
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { useAppMetadata } from '../useAppMetadata';

const mockGetMetadata = jest.fn();
const mockGetInfo = jest.fn();
const mockAppGetInfo = jest.fn();
const mockOnTitleUpdated = jest.fn(() => () => {});
const mockOnMoved = jest.fn(() => () => {});
const mockTaskGet = jest.fn();
const mockOnTaskUpdated = jest.fn(() => () => {});
const mockOnTaskMovedToProject = jest.fn(() => () => {});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    app: { getInfo: mockAppGetInfo },
    note: {
      getMetadata: mockGetMetadata,
      getInfo: mockGetInfo,
      onTitleUpdated: mockOnTitleUpdated,
      onMoved: mockOnMoved,
    },
    task: {
      get: mockTaskGet,
      onUpdated: mockOnTaskUpdated,
      onMovedToProject: mockOnTaskMovedToProject,
    },
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  mockAppGetInfo.mockResolvedValue({ isDevBuild: false, profileName: '', version: '1.0.0' });
  mockOnTitleUpdated.mockReturnValue(() => {});
  mockOnMoved.mockReturnValue(() => {});
  mockOnTaskUpdated.mockReturnValue(() => {});
  mockOnTaskMovedToProject.mockReturnValue(() => {});
  mockTaskGet.mockResolvedValue(null);
});

describe('useAppMetadata — metadata fetch error handling', () => {
  it('sets selectedNoteSdId to null (not undefined) when getMetadata throws', async () => {
    mockGetMetadata.mockRejectedValue(new Error('Note not found'));

    const { result } = renderHook(() => useAppMetadata('note-123', false, undefined));

    // Initially undefined (loading state)
    expect(result.current.selectedNoteSdId).toBeUndefined();

    // Wait for async fetch to complete (and fail)
    await waitFor(() => {
      expect(result.current.selectedNoteSdId).not.toBeUndefined();
    });

    // Must be null (load failed), NOT undefined (still loading)
    expect(result.current.selectedNoteSdId).toBeNull();
  });

  it('sets selectedNoteSdId to the sdId on success', async () => {
    mockGetMetadata.mockResolvedValue({
      noteId: 'note-123',
      sdId: 'sd-abc',
      title: 'My Note',
      folderId: 'folder-1',
      createdAt: 0,
      modifiedAt: 0,
      deleted: false,
      pinned: false,
    });

    const { result } = renderHook(() => useAppMetadata('note-123', false, undefined));

    await waitFor(() => {
      expect(result.current.selectedNoteSdId).toBe('sd-abc');
    });
  });
});

describe('useAppMetadata — window title', () => {
  beforeEach(() => {
    mockGetMetadata.mockResolvedValue(null);
  });

  it('titles the attachments browser with the dev prefix and profile name', async () => {
    mockAppGetInfo.mockResolvedValue({ isDevBuild: true, profileName: 'devprod', version: '1' });
    renderHook(() => useAppMetadata(null, false, undefined, true));
    await waitFor(() => {
      expect(document.title).toBe('[DEV] Attachments Browser - devprod');
    });
  });

  it('titles a normal window NoteCove with the profile name', async () => {
    mockAppGetInfo.mockResolvedValue({ isDevBuild: false, profileName: 'devprod', version: '1' });
    renderHook(() => useAppMetadata(null, false, undefined));
    await waitFor(() => {
      expect(document.title).toBe('NoteCove - devprod');
    });
  });
});

describe('useAppMetadata — live title updates', () => {
  type TitleEvent = { noteId: string; title?: string; modified?: number };
  let emitTitle: (data: TitleEvent) => void;

  const renderWithNote = async () => {
    mockGetMetadata.mockResolvedValue({
      noteId: 'note-1',
      sdId: 'sd-1',
      title: 'Original',
      folderId: 'folder-1',
      deleted: false,
      pinned: false,
    });
    const hook = renderHook(() => useAppMetadata('note-1', false, undefined));
    await waitFor(() => {
      expect(hook.result.current.selectedNoteTitle).toBe('Original');
    });
    return hook;
  };

  beforeEach(() => {
    mockOnTitleUpdated.mockImplementation(((cb: (data: TitleEvent) => void) => {
      emitTitle = cb;
      return () => {};
    }) as never);
  });

  it('updates selectedNoteTitle when a title event arrives for the selected note', async () => {
    const { result } = await renderWithNote();
    act(() => emitTitle({ noteId: 'note-1', title: 'Renamed', modified: 1 }));
    expect(result.current.selectedNoteTitle).toBe('Renamed');
  });

  it('ignores title events for other notes', async () => {
    const { result } = await renderWithNote();
    act(() => emitTitle({ noteId: 'other', title: 'Nope', modified: 1 }));
    expect(result.current.selectedNoteTitle).toBe('Original');
  });

  it('does not reset the title to Untitled when the payload carries no title', async () => {
    const { result } = await renderWithNote();
    // e.g. a pin toggle or move for the selected note arriving on a shared channel
    act(() => emitTitle({ noteId: 'note-1' }));
    expect(result.current.selectedNoteTitle).toBe('Original');
  });

  it('shows Untitled when the title is an explicit empty string', async () => {
    const { result } = await renderWithNote();
    act(() => emitTitle({ noteId: 'note-1', title: '', modified: 1 }));
    expect(result.current.selectedNoteTitle).toBe('Untitled');
  });
});

describe('useAppMetadata — ticket (task) tab title', () => {
  it('titles a ticket tab with the slug and title (gh#96)', async () => {
    mockTaskGet.mockResolvedValue({
      id: 'task-1',
      title: 'Fix the bug',
      projectSlugPrefix: 'proj',
      slug: { full: 'proj-abc:rest', short: 'proj-abc', uniquePrefix: 'abc', rest: 'rest' },
    });

    renderHook(() => useAppMetadata(null, false, undefined, false, 'task-1'));

    await waitFor(() => {
      expect(document.title).toBe('NoteCove - proj-abc Fix the bug');
    });
  });

  it('keeps the ticket tab title in sync when the task is renamed', async () => {
    mockTaskGet.mockResolvedValue({
      id: 'task-1',
      title: 'Original',
      projectSlugPrefix: 'proj',
      slug: { full: 'proj-abc:rest', short: 'proj-abc', uniquePrefix: 'abc', rest: 'rest' },
    });

    let emitUpdated: (data: { task: unknown }) => void = () => {};
    mockOnTaskUpdated.mockImplementation(((cb: (data: { task: unknown }) => void) => {
      emitUpdated = cb;
      return () => {};
    }) as never);

    renderHook(() => useAppMetadata(null, false, undefined, false, 'task-1'));

    await waitFor(() => {
      expect(document.title).toBe('NoteCove - proj-abc Original');
    });

    act(() =>
      emitUpdated({
        task: {
          id: 'task-1',
          title: 'Renamed',
          projectSlugPrefix: 'proj',
          slug: { full: 'proj-abc:rest', short: 'proj-abc', uniquePrefix: 'abc', rest: 'rest' },
        },
      })
    );

    expect(document.title).toBe('NoteCove - proj-abc Renamed');
  });
});

describe('useAppMetadata — live folder updates on move', () => {
  type MovedEvent = { noteId: string; oldFolderId: string | null; newFolderId: string };
  let emitMoved: (data: MovedEvent) => void;
  const unsubscribeMoved = jest.fn();

  const renderWithNote = async () => {
    mockGetMetadata.mockResolvedValue({
      noteId: 'note-1',
      sdId: 'sd-1',
      title: 'Original',
      folderId: 'folder-1',
      deleted: false,
      pinned: false,
    });
    const hook = renderHook(() => useAppMetadata('note-1', false, undefined));
    await waitFor(() => {
      expect(hook.result.current.selectedNoteFolderId).toBe('folder-1');
    });
    return hook;
  };

  beforeEach(() => {
    mockOnMoved.mockImplementation(((cb: (data: MovedEvent) => void) => {
      emitMoved = cb;
      return unsubscribeMoved;
    }) as never);
  });

  it('updates selectedNoteFolderId when the selected note is moved', async () => {
    const { result } = await renderWithNote();
    act(() => emitMoved({ noteId: 'note-1', oldFolderId: 'folder-1', newFolderId: 'folder-2' }));
    expect(result.current.selectedNoteFolderId).toBe('folder-2');
  });

  it('ignores moves of other notes', async () => {
    const { result } = await renderWithNote();
    act(() => emitMoved({ noteId: 'other', oldFolderId: 'folder-1', newFolderId: 'folder-2' }));
    expect(result.current.selectedNoteFolderId).toBe('folder-1');
  });

  it('normalizes an empty-string newFolderId to null (root / no folder)', async () => {
    const { result } = await renderWithNote();
    act(() => emitMoved({ noteId: 'note-1', oldFolderId: 'folder-1', newFolderId: '' }));
    expect(result.current.selectedNoteFolderId).toBeNull();
  });

  it('ignores payloads that carry no newFolderId', async () => {
    const { result } = await renderWithNote();
    act(() => emitMoved({ noteId: 'note-1' } as unknown as MovedEvent));
    expect(result.current.selectedNoteFolderId).toBe('folder-1');
  });

  it('unsubscribes on unmount', async () => {
    const { unmount } = await renderWithNote();
    unmount();
    expect(unsubscribeMoved).toHaveBeenCalled();
  });
});
