/**
 * useSelectionState Hook Tests
 *
 * Tests for SD-deletion-triggered task detail dismissal.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useSelectionState, type SelectionStateConfig } from '../useSelectionState';

// Callbacks captured from mock subscriptions
let onSdUpdatedCallback: ((data: { operation: string; sdId: string }) => void) | null = null;
let onLockChangedCallback: ((data: { sdId: string; state: 'locked' | 'unlocked' }) => void) | null =
  null;
let onTaskDeletedCallback: ((data: { taskId: string; projectId: string }) => void) | null = null;

const mockSdOnUpdated = jest.fn().mockImplementation((cb) => {
  onSdUpdatedCallback = cb;
  return () => {
    onSdUpdatedCallback = null;
  };
});

const mockTaskOnDeleted = jest.fn().mockImplementation((cb) => {
  onTaskDeletedCallback = cb;
  return () => {
    onTaskDeletedCallback = null;
  };
});

const mockTaskGet = jest.fn();
const mockNoteGetMetadata = jest.fn();
const mockNoteGetInfo = jest.fn();
const mockNoteOnDeleted = jest.fn().mockReturnValue(() => {});
const mockNoteOnPermanentDeleted = jest.fn().mockReturnValue(() => {});
const mockNoteOnMigrated = jest.fn().mockReturnValue(() => {});
const mockSdList = jest.fn().mockResolvedValue([]);
const mockAppStateGet = jest.fn().mockResolvedValue(null);
const mockAppStateSet = jest.fn().mockResolvedValue(undefined);

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    sd: {
      onUpdated: mockSdOnUpdated,
      onLockStateChanged: jest.fn().mockImplementation((cb) => {
        onLockChangedCallback = cb;
        return () => {
          onLockChangedCallback = null;
        };
      }),
      list: mockSdList,
    },
    task: {
      get: mockTaskGet,
      onDeleted: mockTaskOnDeleted,
      signalOpened: jest.fn(),
    },
    note: {
      getMetadata: mockNoteGetMetadata,
      getInfo: mockNoteGetInfo,
      onDeleted: mockNoteOnDeleted,
      onPermanentDeleted: mockNoteOnPermanentDeleted,
      onMigrated: mockNoteOnMigrated,
      signalOpened: jest.fn(),
    },
    appState: {
      get: mockAppStateGet,
      set: mockAppStateSet,
    },
  },
});

const defaultConfig: SelectionStateConfig = {
  minimalMode: false,
  projectWindowMode: false,
  initialNoteId: null,
  initialHeadingId: null,
  initialFolderId: null,
};

describe('useSelectionState — SD deletion clears selectedTaskId', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onSdUpdatedCallback = null;
    onTaskDeletedCallback = null;
    mockSdOnUpdated.mockImplementation((cb) => {
      onSdUpdatedCallback = cb;
      return () => {
        onSdUpdatedCallback = null;
      };
    });
    mockTaskOnDeleted.mockImplementation((cb) => {
      onTaskDeletedCallback = cb;
      return () => {
        onTaskDeletedCallback = null;
      };
    });
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockAppStateGet.mockResolvedValue(null);
    mockSdList.mockResolvedValue([]);
    mockNoteGetMetadata.mockRejectedValue(new Error('not found'));
  });

  it('clears selectedTaskId when the selected task belongs to the deleted SD', async () => {
    mockTaskGet.mockResolvedValue({
      id: 'task-1',
      sdId: 'sd-to-delete',
      projectId: 'proj-1',
    });

    const { result } = renderHook(() => useSelectionState(defaultConfig));

    // Select a task
    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    expect(result.current.selectedTaskId).toBe('task-1');

    // Fire SD deletion event
    await act(async () => {
      onSdUpdatedCallback?.({ operation: 'delete', sdId: 'sd-to-delete' });
    });

    await waitFor(() => {
      expect(result.current.selectedTaskId).toBeNull();
    });
  });

  it('does not clear selectedTaskId when the task belongs to a different SD', async () => {
    mockTaskGet.mockResolvedValue({
      id: 'task-1',
      sdId: 'other-sd',
      projectId: 'proj-1',
    });

    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    expect(result.current.selectedTaskId).toBe('task-1');

    await act(async () => {
      onSdUpdatedCallback?.({ operation: 'delete', sdId: 'sd-to-delete' });
    });

    // Should still be set
    await waitFor(() => {
      expect(result.current.selectedTaskId).toBe('task-1');
    });
  });

  it('clears selectedTaskId when task.get fails (task no longer exists)', async () => {
    mockTaskGet.mockRejectedValue(new Error('not found'));

    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    expect(result.current.selectedTaskId).toBe('task-1');

    await act(async () => {
      onSdUpdatedCallback?.({ operation: 'delete', sdId: 'sd-to-delete' });
    });

    await waitFor(() => {
      expect(result.current.selectedTaskId).toBeNull();
    });
  });

  it('does not affect selectedTaskId when operation is not delete', async () => {
    mockTaskGet.mockResolvedValue({
      id: 'task-1',
      sdId: 'sd-1',
      projectId: 'proj-1',
    });

    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    await act(async () => {
      onSdUpdatedCallback?.({ operation: 'rename', sdId: 'sd-1' });
    });

    expect(result.current.selectedTaskId).toBe('task-1');
  });

  it('does not call task.get when no task is selected', async () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    // No task selected
    expect(result.current.selectedTaskId).toBeNull();

    await act(async () => {
      onSdUpdatedCallback?.({ operation: 'delete', sdId: 'sd-to-delete' });
    });

    expect(mockTaskGet).not.toHaveBeenCalled();
  });
});

describe('useSelectionState — task.onDeleted clears selectedTaskId', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onSdUpdatedCallback = null;
    onTaskDeletedCallback = null;
    mockSdOnUpdated.mockImplementation((cb) => {
      onSdUpdatedCallback = cb;
      return () => {
        onSdUpdatedCallback = null;
      };
    });
    mockTaskOnDeleted.mockImplementation((cb) => {
      onTaskDeletedCallback = cb;
      return () => {
        onTaskDeletedCallback = null;
      };
    });
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockAppStateGet.mockResolvedValue(null);
    mockSdList.mockResolvedValue([]);
    mockNoteGetMetadata.mockRejectedValue(new Error('not found'));
  });

  it('clears selectedTaskId when the selected task is deleted', async () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    expect(result.current.selectedTaskId).toBe('task-1');

    act(() => {
      onTaskDeletedCallback?.({ taskId: 'task-1', projectId: 'proj-1' });
    });

    expect(result.current.selectedTaskId).toBeNull();
  });

  it('does not clear selectedTaskId when a different task is deleted', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    act(() => {
      onTaskDeletedCallback?.({ taskId: 'task-2', projectId: 'proj-1' });
    });

    expect(result.current.selectedTaskId).toBe('task-1');
  });

  it('does nothing when no task is selected', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    expect(result.current.selectedTaskId).toBeNull();

    act(() => {
      onTaskDeletedCallback?.({ taskId: 'task-1', projectId: 'proj-1' });
    });

    expect(result.current.selectedTaskId).toBeNull();
  });

  it('calls window.close() instead of clearing selectedTaskId in minimal mode', () => {
    const closeSpy = jest.spyOn(window, 'close').mockImplementation(() => {});

    const minimalConfig: SelectionStateConfig = { ...defaultConfig, minimalMode: true };
    const { result } = renderHook(() => useSelectionState(minimalConfig));

    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    expect(result.current.selectedTaskId).toBe('task-1');

    act(() => {
      onTaskDeletedCallback?.({ taskId: 'task-1', projectId: 'proj-1' });
    });

    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(result.current.selectedTaskId).toBe('task-1'); // NOT cleared

    closeSpy.mockRestore();
  });

  it('does not call window.close() when a different task is deleted in minimal mode', () => {
    const closeSpy = jest.spyOn(window, 'close').mockImplementation(() => {});

    const minimalConfig: SelectionStateConfig = { ...defaultConfig, minimalMode: true };
    const { result } = renderHook(() => useSelectionState(minimalConfig));

    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    act(() => {
      onTaskDeletedCallback?.({ taskId: 'task-2', projectId: 'proj-1' });
    });

    expect(closeSpy).not.toHaveBeenCalled();
    expect(result.current.selectedTaskId).toBe('task-1');

    closeSpy.mockRestore();
  });
});

describe('useSelectionState — pool window initialNoteId reactivity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onSdUpdatedCallback = null;
    onTaskDeletedCallback = null;
    mockSdOnUpdated.mockImplementation((cb) => {
      onSdUpdatedCallback = cb;
      return () => {
        onSdUpdatedCallback = null;
      };
    });
    mockTaskOnDeleted.mockImplementation((cb) => {
      onTaskDeletedCallback = cb;
      return () => {
        onTaskDeletedCallback = null;
      };
    });
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockAppStateGet.mockResolvedValue(null);
    mockSdList.mockResolvedValue([]);
    mockNoteGetMetadata.mockRejectedValue(new Error('not found'));
  });

  it('updates selectedNoteId when initialNoteId changes from null to a value', () => {
    // Simulate pool window: mount with no noteId, then receive it via IPC
    const { result, rerender } = renderHook(
      (props: SelectionStateConfig) => useSelectionState(props),
      { initialProps: { ...defaultConfig } }
    );

    expect(result.current.selectedNoteId).toBeNull();

    // Simulate window:configure IPC arriving with noteId
    rerender({ ...defaultConfig, initialNoteId: 'note-123' });

    expect(result.current.selectedNoteId).toBe('note-123');
  });

  it('updates selectedNoteId and pendingHeadingId when both arrive via IPC', () => {
    const { result, rerender } = renderHook(
      (props: SelectionStateConfig) => useSelectionState(props),
      { initialProps: { ...defaultConfig } }
    );

    expect(result.current.selectedNoteId).toBeNull();

    rerender({
      ...defaultConfig,
      initialNoteId: 'note-456',
      initialHeadingId: 'heading-abc',
    });

    expect(result.current.selectedNoteId).toBe('note-456');
  });

  it('updates selectedFolderId when initialFolderId changes from null to a value', () => {
    const { result, rerender } = renderHook(
      (props: SelectionStateConfig) => useSelectionState(props),
      { initialProps: { ...defaultConfig } }
    );

    expect(result.current.selectedFolderId).toBeNull();

    rerender({ ...defaultConfig, initialFolderId: 'folder-789' });

    expect(result.current.selectedFolderId).toBe('folder-789');
  });
});

describe('useSelectionState — initialNoteId not overwritten by saved note', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onSdUpdatedCallback = null;
    onTaskDeletedCallback = null;
    mockSdOnUpdated.mockImplementation((cb) => {
      onSdUpdatedCallback = cb;
      return () => {
        onSdUpdatedCallback = null;
      };
    });
    mockTaskOnDeleted.mockImplementation((cb) => {
      onTaskDeletedCallback = cb;
      return () => {
        onTaskDeletedCallback = null;
      };
    });
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockSdList.mockResolvedValue([]);
    mockNoteGetMetadata.mockRejectedValue(new Error('not found'));
  });

  it('does not overwrite initialNoteId with saved note from appState', async () => {
    // Simulate a saved note in appState that differs from the requested note
    mockAppStateGet.mockResolvedValue('saved-note-999');
    mockNoteGetInfo.mockResolvedValue({ id: 'saved-note-999', title: 'Saved Note' });

    const { result } = renderHook(() =>
      useSelectionState({
        ...defaultConfig,
        initialNoteId: 'requested-note-123',
      })
    );

    // initialNoteId should be applied immediately
    expect(result.current.selectedNoteId).toBe('requested-note-123');

    // Wait for async saved-note effect to complete
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // Should still be the requested note, not the saved one
    expect(result.current.selectedNoteId).toBe('requested-note-123');
  });
});

describe('useSelectionState — auto-select blocked in minimal mode', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSdOnUpdated.mockReturnValue(() => {});
    mockTaskOnDeleted.mockReturnValue(() => {});
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockSdList.mockResolvedValue([]);
    mockNoteGetMetadata.mockRejectedValue(new Error('not found'));
  });

  it('does not load saved note from appState when minimalMode=true', async () => {
    // Simulate pool window: a saved note exists in appState, but this is a minimal
    // window opened via CLI — it should NOT load the saved main-window note.
    mockAppStateGet.mockResolvedValue('saved-note-from-main-window');
    mockNoteGetInfo.mockResolvedValue({ id: 'saved-note-from-main-window', title: 'Main Note' });

    const { result } = renderHook(() =>
      useSelectionState({
        ...defaultConfig,
        minimalMode: true,
        initialNoteId: null, // pool window: noteId not yet arrived
      })
    );

    // Wait for any async effects to settle
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // selectedNoteId must remain null — auto-select must not fire
    expect(result.current.selectedNoteId).toBeNull();
    expect(mockNoteGetInfo).not.toHaveBeenCalled();
  });
});

describe('useSelectionState — initialTaskId opens task detail', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSdOnUpdated.mockReturnValue(() => {});
    mockTaskOnDeleted.mockReturnValue(() => {});
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockAppStateGet.mockResolvedValue(null);
    mockSdList.mockResolvedValue([]);
    mockNoteGetMetadata.mockRejectedValue(new Error('not found'));
  });

  it('sets selectedTaskId from initialTaskId on mount', async () => {
    const { result } = renderHook(() =>
      useSelectionState({
        ...defaultConfig,
        initialTaskId: 'task-abc123',
      })
    );

    await waitFor(() => {
      expect(result.current.selectedTaskId).toBe('task-abc123');
    });
  });

  it('leaves selectedTaskId null when initialTaskId is null', async () => {
    const { result } = renderHook(() =>
      useSelectionState({
        ...defaultConfig,
        initialTaskId: null,
      })
    );

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(result.current.selectedTaskId).toBeNull();
  });

  it('does not set selectedNoteId when only initialTaskId is provided', async () => {
    const { result } = renderHook(() =>
      useSelectionState({
        ...defaultConfig,
        initialTaskId: 'task-abc123',
      })
    );

    await waitFor(() => {
      expect(result.current.selectedTaskId).toBe('task-abc123');
    });
    expect(result.current.selectedNoteId).toBeNull();
  });
});

describe('useSelectionState — note.onMigrated follows a cross-SD move', () => {
  type MigratedEvent = {
    oldNoteId: string;
    newNoteId: string;
    sdId: string;
    folderId: string | null;
  };
  let onMigratedCallback: ((data: MigratedEvent) => void) | null = null;
  let onNoteDeletedCallback: ((noteId: string) => void) | null = null;
  const unsubscribeMigrated = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    onMigratedCallback = null;
    onNoteDeletedCallback = null;
    mockSdOnUpdated.mockReturnValue(() => {});
    mockTaskOnDeleted.mockReturnValue(() => {});
    mockNoteOnMigrated.mockImplementation((cb: (data: MigratedEvent) => void) => {
      onMigratedCallback = cb;
      return unsubscribeMigrated;
    });
    mockNoteOnDeleted.mockImplementation((cb: (noteId: string) => void) => {
      onNoteDeletedCallback = cb;
      return () => {};
    });
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockAppStateGet.mockResolvedValue(null);
    mockSdList.mockResolvedValue([]);
    mockNoteGetMetadata.mockRejectedValue(new Error('not found'));
  });

  const migrated: MigratedEvent = {
    oldNoteId: 'note-X',
    newNoteId: 'note-Y',
    sdId: 'sd-target',
    folderId: 'folder-t',
  };

  it('switches the selection to the new note when the selected note is migrated', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));
    act(() => {
      result.current.setSelectedNoteId('note-X');
    });

    act(() => {
      onMigratedCallback?.(migrated);
    });

    expect(result.current.selectedNoteId).toBe('note-Y');
  });

  it('ignores migrations of other notes', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));
    act(() => {
      result.current.setSelectedNoteId('note-other');
    });

    act(() => {
      onMigratedCallback?.(migrated);
    });

    expect(result.current.selectedNoteId).toBe('note-other');
  });

  it('keeps following the new note when the old note is then deleted', async () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));
    act(() => {
      result.current.setSelectedNoteId('note-X');
    });

    // Main sends note:migrated immediately followed by note:deleted for the old note
    await act(async () => {
      onMigratedCallback?.(migrated);
      onNoteDeletedCallback?.('note-X');
    });

    expect(result.current.selectedNoteId).toBe('note-Y');
  });

  it('unsubscribes on unmount', () => {
    const { unmount } = renderHook(() => useSelectionState(defaultConfig));
    unmount();
    expect(unsubscribeMigrated).toHaveBeenCalled();
  });
});

describe('useSelectionState — locking an SD clears the selection inside it', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockAppStateGet.mockResolvedValue(null);
    mockSdList.mockResolvedValue([]);
  });

  it('clears the selected note when its SD is locked', async () => {
    mockNoteGetMetadata.mockResolvedValue({ sdId: 'locked-sd' });
    const { result } = renderHook(() => useSelectionState(defaultConfig));
    act(() => result.current.setSelectedNoteId('note-1'));
    await act(async () => onLockChangedCallback?.({ sdId: 'locked-sd', state: 'locked' }));
    await waitFor(() => expect(result.current.selectedNoteId).toBeNull());
  });

  it('keeps the selected note when another SD is locked', async () => {
    mockNoteGetMetadata.mockResolvedValue({ sdId: 'other-sd' });
    const { result } = renderHook(() => useSelectionState(defaultConfig));
    act(() => result.current.setSelectedNoteId('note-1'));
    await act(async () => onLockChangedCallback?.({ sdId: 'locked-sd', state: 'locked' }));
    expect(result.current.selectedNoteId).toBe('note-1');
  });

  it('clears the selected task when its SD is locked', async () => {
    mockNoteGetMetadata.mockRejectedValue(new Error('none'));
    mockTaskGet.mockResolvedValue({ id: 'task-1', sdId: 'locked-sd', projectId: 'p' });
    const { result } = renderHook(() => useSelectionState(defaultConfig));
    act(() => result.current.setSelectedTaskId('task-1'));
    await act(async () => onLockChangedCallback?.({ sdId: 'locked-sd', state: 'locked' }));
    await waitFor(() => expect(result.current.selectedTaskId).toBeNull());
  });

  it('ignores unlock events', async () => {
    mockNoteGetMetadata.mockResolvedValue({ sdId: 'locked-sd' });
    const { result } = renderHook(() => useSelectionState(defaultConfig));
    act(() => result.current.setSelectedNoteId('note-1'));
    await act(async () => onLockChangedCallback?.({ sdId: 'locked-sd', state: 'unlocked' }));
    expect(result.current.selectedNoteId).toBe('note-1');
  });
});

describe('useSelectionState — unlocking an SD with nothing selected', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockSdList.mockResolvedValue([]);
    mockAppStateGet.mockResolvedValue(null);
  });

  it("selects the SD's All Notes and opens the note main chose (e.g. the welcome note)", async () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));
    mockAppStateGet.mockImplementation(async (key: string) =>
      key === 'selectedNoteId' ? 'welcome-1' : null
    );
    mockNoteGetInfo.mockResolvedValue({ id: 'welcome-1' });
    await act(async () => onLockChangedCallback?.({ sdId: 'sd-1', state: 'unlocked' }));
    await waitFor(() => expect(result.current.selectedNoteId).toBe('welcome-1'));
    expect(result.current.selectedFolderId).toBe('all-notes:sd-1');
    expect(result.current.activeSdId).toBe('sd-1');
  });

  it('leaves an existing selection alone', async () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));
    act(() => result.current.setSelectedNoteId('note-1'));
    mockAppStateGet.mockImplementation(async (key: string) =>
      key === 'selectedNoteId' ? 'welcome-1' : null
    );
    mockNoteGetInfo.mockResolvedValue({ id: 'welcome-1' });
    await act(async () => onLockChangedCallback?.({ sdId: 'sd-1', state: 'unlocked' }));
    expect(result.current.selectedNoteId).toBe('note-1');
    expect(result.current.selectedFolderId).not.toBe('all-notes:sd-1');
  });
});

describe('useSelectionState — comment/backlinks/attachments side panels are mutually exclusive', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockSdList.mockResolvedValue([]);
    mockAppStateGet.mockResolvedValue(null);
  });

  it('closes comments and backlinks when attachments is opened', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => result.current.openCommentPanel());
    expect(result.current.commentPanelOpen).toBe(true);

    act(() => result.current.toggleAttachmentsPanel());

    expect(result.current.attachmentsPanelOpen).toBe(true);
    expect(result.current.commentPanelOpen).toBe(false);
    expect(result.current.backlinksPanelOpen).toBe(false);
  });

  it('closes comments and attachments when backlinks is opened', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => result.current.openCommentPanel());
    act(() => result.current.toggleAttachmentsPanel());
    expect(result.current.attachmentsPanelOpen).toBe(true);

    act(() => result.current.toggleBacklinksPanel());

    expect(result.current.backlinksPanelOpen).toBe(true);
    expect(result.current.commentPanelOpen).toBe(false);
    expect(result.current.attachmentsPanelOpen).toBe(false);
  });

  it('closes backlinks and attachments when comments is opened', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => result.current.toggleBacklinksPanel());
    act(() => result.current.toggleAttachmentsPanel());
    expect(result.current.attachmentsPanelOpen).toBe(true);
    expect(result.current.backlinksPanelOpen).toBe(false);

    act(() => result.current.openCommentPanel());

    expect(result.current.commentPanelOpen).toBe(true);
    expect(result.current.backlinksPanelOpen).toBe(false);
    expect(result.current.attachmentsPanelOpen).toBe(false);
  });

  it('toggling an already-open panel closes it without opening the others', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => result.current.toggleAttachmentsPanel());
    expect(result.current.attachmentsPanelOpen).toBe(true);

    act(() => result.current.toggleAttachmentsPanel());

    expect(result.current.attachmentsPanelOpen).toBe(false);
    expect(result.current.commentPanelOpen).toBe(false);
    expect(result.current.backlinksPanelOpen).toBe(false);
  });

  it('closeCommentPanel/closeBacklinksPanel/closeAttachmentsPanel only close their own panel', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => result.current.openCommentPanel());
    act(() => result.current.closeCommentPanel());
    expect(result.current.commentPanelOpen).toBe(false);

    act(() => result.current.toggleBacklinksPanel());
    act(() => result.current.closeBacklinksPanel());
    expect(result.current.backlinksPanelOpen).toBe(false);

    act(() => result.current.toggleAttachmentsPanel());
    act(() => result.current.closeAttachmentsPanel());
    expect(result.current.attachmentsPanelOpen).toBe(false);
  });
});

describe('useSelectionState — handleFolderSelect clears selectedChannelId', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockSdList.mockResolvedValue([]);
    mockAppStateGet.mockResolvedValue(null);
  });

  it('clears a previously selected chat channel when a plain folder is selected', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => result.current.handleChannelSelect('channel-1'));
    expect(result.current.selectedChannelId).toBe('channel-1');

    act(() => result.current.handleFolderSelect('folder-1'));

    expect(result.current.selectedFolderId).toBe('folder-1');
    expect(result.current.selectedChannelId).toBeNull();
  });

  it('clears selectedChannelId when the Channels folder itself is freshly selected', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => result.current.handleChannelSelect('channel-1'));
    act(() => result.current.handleFolderSelect('channels'));

    expect(result.current.selectedFolderId).toBe('channels');
    expect(result.current.selectedChannelId).toBeNull();
  });

  it('clears a previously selected chat channel when a note link is opened from within it (gh#131 bug fix)', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => result.current.handleChannelSelect('channel-1'));
    expect(result.current.selectedChannelId).toBe('channel-1');

    act(() => result.current.handleNavigateToNote('note-1'));

    expect(result.current.selectedNoteId).toBe('note-1');
    expect(result.current.selectedChannelId).toBeNull();
  });

  it('going back from a task link opened inside a chat channel returns to that channel (gh#131 bug fix)', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => result.current.handleChannelSelect('channel-1'));
    act(() => result.current.handleTaskSelect('task-1'));

    expect(result.current.selectedTaskId).toBe('task-1');
    expect(result.current.canGoBack).toBe(true);

    act(() => result.current.goBack());

    expect(result.current.selectedChannelId).toBe('channel-1');
    expect(result.current.selectedTaskId).toBeNull();
    expect(result.current.selectedNoteId).toBeNull();
  });

  it('going back from a note link opened inside a chat channel returns to that channel (gh#131 bug fix)', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => result.current.handleChannelSelect('channel-1'));
    act(() => result.current.handleNavigateToNote('note-1'));

    expect(result.current.selectedNoteId).toBe('note-1');
    expect(result.current.canGoBack).toBe(true);

    act(() => result.current.goBack());

    expect(result.current.selectedChannelId).toBe('channel-1');
    expect(result.current.selectedNoteId).toBeNull();
  });

  it('going forward from a channel returns to the task that was opened from it (gh#131 bug fix)', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => result.current.handleChannelSelect('channel-1'));
    act(() => result.current.handleTaskSelect('task-1'));
    act(() => result.current.goBack());
    expect(result.current.selectedChannelId).toBe('channel-1');

    act(() => result.current.goForward());

    expect(result.current.selectedTaskId).toBe('task-1');
    expect(result.current.selectedChannelId).toBeNull();
  });
});
