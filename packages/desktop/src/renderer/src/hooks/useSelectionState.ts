/**
 * Hook for note/task selection state, folder persistence, and deletion handlers.
 *
 * Manages selectedNoteId, selectedTaskId, pendingHeadingId, folder selection,
 * active SD tracking, and auto-selection logic when notes/SDs are deleted.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { AppStateKey } from '@notecove/shared';
import { IS_PROJECT_WINDOW, IS_MINIMAL_WINDOW } from './useWindowMode';
import { pickNextNote } from '../utils/pickNextNote';
import { useNavigationHistory } from './useNavigationHistory';

interface SelectionStateResult {
  selectedNoteId: string | null;
  setSelectedNoteId: React.Dispatch<React.SetStateAction<string | null>>;
  selectedTaskId: string | null;
  setSelectedTaskId: React.Dispatch<React.SetStateAction<string | null>>;
  selectedChannelId: string | null;
  setSelectedChannelId: React.Dispatch<React.SetStateAction<string | null>>;
  pendingHeadingId: string | undefined;
  setPendingHeadingId: React.Dispatch<React.SetStateAction<string | undefined>>;
  selectedFolderId: string | null;
  setSelectedFolderId: React.Dispatch<React.SetStateAction<string | null>>;
  activeSdId: string | undefined;
  setActiveSdId: React.Dispatch<React.SetStateAction<string | undefined>>;
  activeSdName: string | undefined;
  newlyCreatedNoteId: string | null;
  setNewlyCreatedNoteId: React.Dispatch<React.SetStateAction<string | null>>;
  tagFilters: Record<string, 'include' | 'exclude'>;
  setTagFilters: React.Dispatch<React.SetStateAction<Record<string, 'include' | 'exclude'>>>;
  searchPanelOpen: boolean;
  setSearchPanelOpen: React.Dispatch<React.SetStateAction<boolean>>;
  historyPanelOpen: boolean;
  setHistoryPanelOpen: React.Dispatch<React.SetStateAction<boolean>>;
  // Comments, backlinks, and attachments share a single side-panel slot in
  // EditorPanel, so opening one must close the other two (gh#106 stacking bug) —
  // enforced here instead of at each call site, since callers forgot the pairing
  // for `attachments` when it was added.
  commentPanelOpen: boolean;
  openCommentPanel: () => void;
  closeCommentPanel: () => void;
  backlinksPanelOpen: boolean;
  toggleBacklinksPanel: () => void;
  closeBacklinksPanel: () => void;
  attachmentsPanelOpen: boolean;
  toggleAttachmentsPanel: () => void;
  closeAttachmentsPanel: () => void;
  exportTrigger: 'selected' | 'all' | 'selected-docx' | null;
  setExportTrigger: React.Dispatch<
    React.SetStateAction<'selected' | 'all' | 'selected-docx' | null>
  >;
  importDialogOpen: boolean;
  setImportDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;
  initialImportFilePath: string | null;
  setInitialImportFilePath: React.Dispatch<React.SetStateAction<string | null>>;
  handleNoteSelect: (noteId: string | null) => void;
  handleTaskSelect: (taskId: string | null) => void;
  handleChannelSelect: (channelId: string | null) => void;
  handleFolderSelect: (folderId: string | null) => void;
  handleNavigateToNote: (noteId: string, headingId?: string) => void;
  handleNoteLoaded: () => void;
  handleTagSelect: (tagId: string) => void;
  handleClearTagFilters: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  goBack: () => void;
  goForward: () => void;
}

export interface SelectionStateConfig {
  minimalMode: boolean;
  projectWindowMode: boolean;
  initialNoteId: string | null;
  initialHeadingId: string | null;
  initialFolderId: string | null;
  initialTaskId?: string | null;
}

export function useSelectionState(config: SelectionStateConfig): SelectionStateResult {
  const {
    minimalMode,
    projectWindowMode,
    initialNoteId,
    initialHeadingId,
    initialFolderId,
    initialTaskId,
  } = config;

  // Initialize directly from URL-parsed values so the correct content shows on first render
  // (no flash). Synchronous state derivation below handles pool windows where values
  // arrive later via window:configure IPC.
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(initialNoteId ?? null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(initialTaskId ?? null);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [pendingHeadingId, setPendingHeadingId] = useState<string | undefined>(
    initialHeadingId ?? undefined
  );
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [selectedFolderLoaded, setSelectedFolderLoaded] = useState(false);
  const folderFromUrlParam = useRef(false);
  const [activeSdId, setActiveSdId] = useState<string | undefined>(undefined);
  const [activeSdName, setActiveSdName] = useState<string | undefined>(undefined);
  const [newlyCreatedNoteId, setNewlyCreatedNoteId] = useState<string | null>(null);
  const [tagFilters, setTagFilters] = useState<Record<string, 'include' | 'exclude'>>({});
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [historyPanelOpen, setHistoryPanelOpen] = useState(false);
  const [commentPanelOpen, setCommentPanelOpen] = useState(false);
  const [backlinksPanelOpen, setBacklinksPanelOpen] = useState(false);
  const [attachmentsPanelOpen, setAttachmentsPanelOpen] = useState(false);

  const openCommentPanel = useCallback(() => {
    setBacklinksPanelOpen(false);
    setAttachmentsPanelOpen(false);
    setCommentPanelOpen(true);
  }, []);
  const closeCommentPanel = useCallback(() => {
    setCommentPanelOpen(false);
  }, []);
  const toggleBacklinksPanel = useCallback(() => {
    setBacklinksPanelOpen((prev) => {
      const next = !prev;
      if (next) {
        setCommentPanelOpen(false);
        setAttachmentsPanelOpen(false);
      }
      return next;
    });
  }, []);
  const closeBacklinksPanel = useCallback(() => {
    setBacklinksPanelOpen(false);
  }, []);
  const toggleAttachmentsPanel = useCallback(() => {
    setAttachmentsPanelOpen((prev) => {
      const next = !prev;
      if (next) {
        setCommentPanelOpen(false);
        setBacklinksPanelOpen(false);
      }
      return next;
    });
  }, []);
  const closeAttachmentsPanel = useCallback(() => {
    setAttachmentsPanelOpen(false);
  }, []);
  const [exportTrigger, setExportTrigger] = useState<'selected' | 'all' | 'selected-docx' | null>(
    null
  );
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [initialImportFilePath, setInitialImportFilePath] = useState<string | null>(null);

  // Navigation history (browser-style back/forward)
  const {
    canGoBack,
    canGoForward,
    isEmpty: historyIsEmpty,
    push: pushHistory,
    reset: resetHistory,
    goBack: historyGoBack,
    goForward: historyGoForward,
  } = useNavigationHistory();

  // Flag set synchronously before a goBack/goForward setState call so that the
  // selection-change handlers don't double-push the entry being restored.
  const navigatingHistoryRef = useRef(false);

  // Seed the history with the initial selection.
  // Uses `historyIsEmpty` as a gate (becomes false after first push, so this
  // never double-pushes). Deps include selectedNoteId/selectedTaskId so that
  // pool windows — which start blank and receive the real note via
  // window:configure — still seed when the selection arrives after mount.
  useEffect(() => {
    if (!historyIsEmpty) return;
    if (selectedNoteId) {
      pushHistory({ type: 'note', id: selectedNoteId });
    } else if (selectedTaskId) {
      pushHistory({ type: 'task', id: selectedTaskId });
    }
  }, [historyIsEmpty, selectedNoteId, selectedTaskId, pushHistory]);

  // When window:configure (re)assigns the note/task after mount, start history fresh at that
  // entry. This also discards a saved note that a pooled window restored before configure
  // arrived (the restore effect races window:configure, and its result gets seeded as history[0]). Declared after the seed effect so a configure-driven change wins. The first run is
  // skipped: on mount the seed effect already handles the URL-provided selection.
  const isFirstConfigureRunRef = useRef(true);
  useEffect(() => {
    if (isFirstConfigureRunRef.current) {
      isFirstConfigureRunRef.current = false;
      return;
    }
    if (initialNoteId) {
      resetHistory({ type: 'note', id: initialNoteId, headingId: initialHeadingId ?? undefined });
    } else if (initialTaskId) {
      resetHistory({ type: 'task', id: initialTaskId });
    }
    // Only react to the configured ids changing, not to heading-only updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialNoteId, initialTaskId, resetHistory]);

  const goBack = useCallback(() => {
    const entry = historyGoBack();
    if (!entry) return;
    navigatingHistoryRef.current = true;
    if (entry.type === 'note') {
      setSelectedNoteId(entry.id);
      setSelectedTaskId(null);
      setSelectedChannelId(null);
      setPendingHeadingId(entry.headingId);
    } else if (entry.type === 'task') {
      setSelectedTaskId(entry.id);
      setSelectedNoteId(null);
      setSelectedChannelId(null);
    } else {
      setSelectedChannelId(entry.id);
      setSelectedNoteId(null);
      setSelectedTaskId(null);
    }
    navigatingHistoryRef.current = false;
  }, [historyGoBack]);

  const goForward = useCallback(() => {
    const entry = historyGoForward();
    if (!entry) return;
    navigatingHistoryRef.current = true;
    if (entry.type === 'note') {
      setSelectedNoteId(entry.id);
      setSelectedTaskId(null);
      setSelectedChannelId(null);
      setPendingHeadingId(entry.headingId);
    } else if (entry.type === 'task') {
      setSelectedTaskId(entry.id);
      setSelectedNoteId(null);
      setSelectedChannelId(null);
    } else {
      setSelectedChannelId(entry.id);
      setSelectedNoteId(null);
      setSelectedTaskId(null);
    }
    navigatingHistoryRef.current = false;
  }, [historyGoForward]);

  // Expose setSearchPanelOpen for E2E tests
  useEffect(() => {
    (
      window as unknown as { __test_setSearchPanelOpen: typeof setSearchPanelOpen }
    ).__test_setSearchPanelOpen = setSearchPanelOpen;
  }, []);

  // Synchronous state derivation: when initial values change (e.g. pool window
  // receives window:configure IPC), update selection state during render — not in
  // a useEffect. This eliminates the one-frame gap where the window is visible
  // (useLayoutEffect ack already sent) but selectedNoteId is still null, which
  // caused the breadcrumb bar to be missing.
  const [prevInitialNoteId, setPrevInitialNoteId] = useState(initialNoteId);
  const [prevInitialTaskId, setPrevInitialTaskId] = useState(initialTaskId);
  const [prevInitialHeadingId, setPrevInitialHeadingId] = useState(initialHeadingId);
  const [prevInitialFolderId, setPrevInitialFolderId] = useState(initialFolderId);

  // selectedNoteId/selectedTaskId are mutually exclusive (gh#104): without clearing
  // the opposite id when a new initialNoteId/initialTaskId arrives (e.g. via
  // window:configure on a reused pooled window), a stale selection from the
  // previous note/task would remain alongside the new one and Print (and anything
  // else reading "the selected thing") could show the wrong content.
  if (initialNoteId !== prevInitialNoteId) {
    setPrevInitialNoteId(initialNoteId);
    if (initialNoteId) {
      setSelectedNoteId(initialNoteId);
      setSelectedTaskId(null);
    }
  }
  if (initialHeadingId !== prevInitialHeadingId) {
    setPrevInitialHeadingId(initialHeadingId);
    if (initialHeadingId) {
      setPendingHeadingId(initialHeadingId);
    }
  }
  if (initialTaskId !== prevInitialTaskId) {
    setPrevInitialTaskId(initialTaskId);
    if (initialTaskId) {
      setSelectedTaskId(initialTaskId);
      setSelectedNoteId(null);
    }
  }
  if (initialFolderId !== prevInitialFolderId) {
    setPrevInitialFolderId(initialFolderId);
    if (initialFolderId) {
      folderFromUrlParam.current = true;
      setSelectedFolderId(initialFolderId);
    }
  }

  // Debug: Log when activeSdId changes
  useEffect(() => {
    console.log('[App] activeSdId changed to:', activeSdId);
  }, [activeSdId]);

  // Fetch SD name when activeSdId changes
  useEffect(() => {
    if (!activeSdId) {
      setActiveSdName(undefined);
      return;
    }

    void (async () => {
      try {
        const allSds = await window.electronAPI.sd.list();
        const sd = allSds.find((s) => s.id === activeSdId);
        setActiveSdName(sd?.name);
      } catch (err) {
        console.error('[App] Failed to fetch SD name:', err);
        setActiveSdName(undefined);
      }
    })();
  }, [activeSdId]);

  // Close search panel when note or task changes
  useEffect(() => {
    setSearchPanelOpen(false);
  }, [selectedNoteId, selectedTaskId]);

  // Load selected folder from appState on mount (for window isolation)
  useEffect(() => {
    const loadSelectedFolder = async (): Promise<void> => {
      try {
        if (folderFromUrlParam.current) {
          setSelectedFolderLoaded(true);
          return;
        }
        const saved = await window.electronAPI.appState.get(AppStateKey.SelectedFolderId);
        if (saved) {
          setSelectedFolderId(saved);
        } else {
          setSelectedFolderId('all-notes');
        }
      } catch (error: unknown) {
        console.error(
          'Failed to load selected folder:',
          error instanceof Error ? error.message : String(error)
        );
        setSelectedFolderId('all-notes');
      } finally {
        setSelectedFolderLoaded(true);
      }
    };

    void loadSelectedFolder();
  }, []);

  // Save selected folder to appState when it changes (after initial load)
  useEffect(() => {
    if (!selectedFolderLoaded || selectedFolderId === null) return;

    const saveSelectedFolder = async (): Promise<void> => {
      try {
        await window.electronAPI.appState.set(AppStateKey.SelectedFolderId, selectedFolderId);
      } catch (error: unknown) {
        console.error(
          'Failed to save selected folder:',
          error instanceof Error ? error.message : String(error)
        );
      }
    };

    void saveSelectedFolder();
  }, [selectedFolderId, selectedFolderLoaded]);

  // Auto-select saved note on first load (not in project/minimal window mode)
  useEffect(() => {
    if (IS_PROJECT_WINDOW || projectWindowMode || IS_MINIMAL_WINDOW || minimalMode) return;
    if (initialNoteId) return; // Don't overwrite note opened via CLI/URL parameter
    if (initialTaskId) return; // Don't overwrite task opened via URL parameter

    let cancelled = false;
    const loadSavedNote = async (): Promise<void> => {
      try {
        const savedNoteId = await window.electronAPI.appState.get('selectedNoteId');
        if (cancelled) return;
        if (savedNoteId) {
          const noteInfo = await window.electronAPI.note.getInfo(savedNoteId);
          if (cancelled) return;
          if (noteInfo) {
            setSelectedNoteId(savedNoteId);
          }
        }
      } catch (error: unknown) {
        console.error(
          'Failed to load saved note:',
          error instanceof Error ? error.message : String(error)
        );
      }
    };

    void loadSavedNote();
    return () => {
      cancelled = true;
    };
  }, [projectWindowMode, initialNoteId, initialTaskId, minimalMode]);

  // Refs to track current values for event handlers (avoids stale closure issues)
  const selectedNoteIdRef = useRef(selectedNoteId);
  const selectedTaskIdRef = useRef(selectedTaskId);
  const selectedFolderIdRef = useRef(selectedFolderId);
  const activeSdIdRef = useRef(activeSdId);
  const minimalModeRef = useRef(minimalMode);

  // Keep refs in sync with state
  useEffect(() => {
    selectedNoteIdRef.current = selectedNoteId;
  }, [selectedNoteId]);

  useEffect(() => {
    selectedTaskIdRef.current = selectedTaskId;
  }, [selectedTaskId]);

  useEffect(() => {
    selectedFolderIdRef.current = selectedFolderId;
  }, [selectedFolderId]);

  useEffect(() => {
    activeSdIdRef.current = activeSdId;
  }, [activeSdId]);

  useEffect(() => {
    minimalModeRef.current = minimalMode;
  }, [minimalMode]);

  // Locking an SD tears it down in main; drop a selected note/task that lives in it
  useEffect(() => {
    return window.electronAPI.sd.onLockStateChanged(({ sdId, state }) => {
      if (state === 'unlocked') {
        // First unlock of a password SD: startup couldn't select anything in it, so land where an
        // unencrypted SD would (its All Notes, with the note main picked, e.g. the welcome note)
        if (selectedNoteIdRef.current || selectedTaskIdRef.current || minimalModeRef.current) {
          return;
        }
        void (async () => {
          try {
            const savedNoteId = await window.electronAPI.appState.get('selectedNoteId');
            if (!savedNoteId || selectedNoteIdRef.current || selectedTaskIdRef.current) return;
            const metadata = await window.electronAPI.note.getInfo(savedNoteId);
            if (!metadata) return;
            setActiveSdId(sdId);
            setSelectedFolderId(`all-notes:${sdId}`);
            setSelectedNoteId(savedNoteId);
          } catch (error: unknown) {
            console.error(
              'Failed to select note after unlock:',
              error instanceof Error ? error.message : String(error)
            );
          }
        })();
        return;
      }
      if (state !== 'locked') return;
      void (async () => {
        if (selectedNoteIdRef.current) {
          const metadata = await window.electronAPI.note
            .getMetadata(selectedNoteIdRef.current)
            .catch(() => null);
          if (metadata?.sdId === sdId) {
            if (minimalModeRef.current) {
              window.close();
              return;
            }
            setSelectedNoteId(null);
          }
        }
        if (selectedTaskIdRef.current) {
          const task = await window.electronAPI.task
            .get(selectedTaskIdRef.current)
            .catch(() => null);
          if (task?.sdId === sdId) setSelectedTaskId(null);
        }
      })();
    });
  }, []);

  // Handle SD deletion - clear selected note if it belongs to deleted SD, switch active SD
  useEffect(() => {
    const cleanup = window.electronAPI.sd.onUpdated((data) => {
      void (async () => {
        if (data.operation !== 'delete') {
          return;
        }

        const deletedSdId = data.sdId;
        console.log('[App] SD deleted:', deletedSdId);

        // Check if currently selected note belongs to deleted SD
        if (selectedNoteIdRef.current) {
          try {
            const metadata = await window.electronAPI.note.getMetadata(selectedNoteIdRef.current);
            if (metadata.sdId === deletedSdId) {
              if (minimalModeRef.current) {
                console.log('[App] Closing minimal window - note belongs to deleted SD');
                window.close();
                return;
              }
              console.log('[App] Clearing selectedNoteId - note belongs to deleted SD');
              setSelectedNoteId(null);
            }
          } catch {
            if (minimalModeRef.current) {
              console.log('[App] Closing minimal window - note no longer exists');
              window.close();
              return;
            }
            console.log('[App] Clearing selectedNoteId - note no longer exists');
            setSelectedNoteId(null);
          }
        }

        // Check if currently selected task belongs to deleted SD
        if (selectedTaskIdRef.current) {
          try {
            const task = await window.electronAPI.task.get(selectedTaskIdRef.current);
            if (!task || task.sdId === deletedSdId) {
              console.log('[App] Clearing selectedTaskId - task belongs to deleted SD');
              setSelectedTaskId(null);
            }
          } catch {
            console.log('[App] Clearing selectedTaskId - task no longer exists');
            setSelectedTaskId(null);
          }
        }

        // Check if active SD was deleted - switch to another SD
        if (!minimalModeRef.current && activeSdIdRef.current === deletedSdId) {
          console.log('[App] Active SD was deleted, switching to another SD');
          try {
            const remainingSds = await window.electronAPI.sd.list();
            if (remainingSds.length > 0 && remainingSds[0]) {
              const newSdId = remainingSds[0].id;
              setActiveSdId(newSdId);

              const notesInNewSd = await window.electronAPI.note.list('all-notes');
              const nextNoteId = pickNextNote(notesInNewSd);
              if (nextNoteId) {
                console.log('[App] Auto-selected note from new SD:', nextNoteId);
                setSelectedNoteId(nextNoteId);
              } else {
                console.log('[App] No notes in new SD, clearing selection');
                setSelectedNoteId(null);
              }
            } else {
              setActiveSdId(undefined);
              setSelectedNoteId(null);
            }
          } catch (error) {
            console.error('[App] Failed to fetch remaining SDs:', error);
            setActiveSdId(undefined);
            setSelectedNoteId(null);
          }
        }
      })();
    });

    return cleanup;
  }, [selectedNoteId, activeSdId, minimalMode]);

  // Handle note deletion - auto-select next note when selected note is deleted
  useEffect(() => {
    const selectNextNote = async (deletedNoteId: string): Promise<void> => {
      const currentSelection = selectedNoteIdRef.current;
      if (currentSelection && currentSelection !== deletedNoteId) {
        return;
      }

      if (minimalModeRef.current) {
        window.close();
        return;
      }

      try {
        const sdId = activeSdIdRef.current;
        if (!sdId) {
          setSelectedNoteId(null);
          return;
        }

        const folderId = selectedFolderIdRef.current;
        const notesInFolder = await window.electronAPI.note.list(sdId, folderId);
        const nextNoteId = pickNextNote(notesInFolder, [deletedNoteId]);

        if (nextNoteId) {
          setSelectedNoteId(nextNoteId);
          return;
        }

        const allNotes = await window.electronAPI.note.list(sdId, undefined);
        const fallbackNoteId = pickNextNote(allNotes, [deletedNoteId]);

        if (fallbackNoteId) {
          setSelectedNoteId(fallbackNoteId);
          return;
        }

        setSelectedNoteId(null);
      } catch (error) {
        console.error('[App] Error auto-selecting next note:', error);
        setSelectedNoteId(null);
      }
    };

    const cleanupDeleted = window.electronAPI.note.onDeleted((noteId) => {
      void selectNextNote(noteId);
    });

    const cleanupPermanentDeleted = window.electronAPI.note.onPermanentDeleted((noteId) => {
      if (selectedNoteIdRef.current === noteId) {
        if (minimalModeRef.current) {
          window.close();
        } else {
          setSelectedNoteId(null);
        }
      }
    });

    // A cross-SD move replaces the note with a new ID. Follow it so this tab keeps showing the
    // note. Main sends this before note:deleted for the old ID; updating the ref synchronously
    // makes that delete a no-op (it no longer matches the selection).
    const cleanupMigrated = window.electronAPI.note.onMigrated((data) => {
      if (selectedNoteIdRef.current === data.oldNoteId) {
        selectedNoteIdRef.current = data.newNoteId;
        setSelectedNoteId(data.newNoteId);
      }
    });

    return () => {
      cleanupDeleted();
      cleanupPermanentDeleted();
      cleanupMigrated();
    };
  }, []); // Empty deps - the handler uses refs for current values

  // Deselect task when it's deleted (handles case where onClose is not passed to TaskDetailPanel)
  useEffect(() => {
    const cleanupTaskDeleted = window.electronAPI.task.onDeleted((data) => {
      if (selectedTaskIdRef.current === data.taskId) {
        if (minimalModeRef.current) {
          window.close();
          return;
        }
        console.log('[App] Clearing selectedTaskId - task was deleted');
        setSelectedTaskId(null);
      }
    });

    return cleanupTaskDeleted;
  }, []);

  // Callbacks
  const handleNoteLoaded = useCallback(() => {
    setNewlyCreatedNoteId((currentNewlyCreatedId) => {
      if (currentNewlyCreatedId === selectedNoteId) {
        return null;
      }
      return currentNewlyCreatedId;
    });
  }, [selectedNoteId]);

  const handleNavigateToNote = useCallback(
    (noteId: string, headingId?: string) => {
      if (!navigatingHistoryRef.current) {
        pushHistory({ type: 'note', id: noteId, headingId });
      }
      setSelectedNoteId(noteId);
      setSelectedTaskId(null);
      setSelectedChannelId(null);
      setPendingHeadingId(headingId);
    },
    [pushHistory]
  );

  const handleNoteSelect = useCallback(
    (noteId: string | null) => {
      if (noteId && !navigatingHistoryRef.current) {
        pushHistory({ type: 'note', id: noteId });
      }
      setSelectedNoteId(noteId);
      if (noteId) {
        setSelectedTaskId(null);
        setSelectedChannelId(null);
        window.electronAPI.note.signalOpened(noteId);
      }
    },
    [pushHistory]
  );

  const handleTaskSelect = useCallback(
    (taskId: string | null) => {
      if (taskId && !navigatingHistoryRef.current) {
        pushHistory({ type: 'task', id: taskId });
      }
      setSelectedTaskId(taskId);
      if (taskId) {
        setSelectedNoteId(null);
        setSelectedChannelId(null);
        window.electronAPI.task.signalOpened(taskId);
      }
    },
    [pushHistory]
  );

  const handleChannelSelect = useCallback(
    (channelId: string | null) => {
      if (channelId && !navigatingHistoryRef.current) {
        pushHistory({ type: 'channel', id: channelId });
      }
      setSelectedChannelId(channelId);
      if (channelId) {
        setSelectedNoteId(null);
        setSelectedTaskId(null);
      }
    },
    [pushHistory]
  );

  // Folder-tree selection (including the "Channels" node) always clears any
  // open chat channel, so the right pane doesn't get stuck on a stale
  // ChatChannelView after the user navigates away from — or back into —
  // the Channels browser in the middle pane.
  const handleFolderSelect = useCallback((folderId: string | null) => {
    setSelectedFolderId(folderId);
    setSelectedChannelId(null);
  }, []);

  const handleTagSelect = useCallback((tagId: string) => {
    setTagFilters((prev) => {
      const current = prev[tagId];
      const newFilters = { ...prev };

      if (!current) {
        newFilters[tagId] = 'include';
      } else if (current === 'include') {
        newFilters[tagId] = 'exclude';
      } else {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { [tagId]: _, ...rest } = newFilters;
        return rest;
      }

      return newFilters;
    });
  }, []);

  const handleClearTagFilters = useCallback(() => {
    setTagFilters({});
  }, []);

  return {
    selectedNoteId,
    setSelectedNoteId,
    selectedTaskId,
    setSelectedTaskId,
    selectedChannelId,
    setSelectedChannelId,
    pendingHeadingId,
    setPendingHeadingId,
    selectedFolderId,
    setSelectedFolderId,
    activeSdId,
    setActiveSdId,
    activeSdName,
    newlyCreatedNoteId,
    setNewlyCreatedNoteId,
    tagFilters,
    setTagFilters,
    searchPanelOpen,
    setSearchPanelOpen,
    historyPanelOpen,
    setHistoryPanelOpen,
    commentPanelOpen,
    openCommentPanel,
    closeCommentPanel,
    backlinksPanelOpen,
    toggleBacklinksPanel,
    closeBacklinksPanel,
    attachmentsPanelOpen,
    toggleAttachmentsPanel,
    closeAttachmentsPanel,
    exportTrigger,
    setExportTrigger,
    importDialogOpen,
    setImportDialogOpen,
    initialImportFilePath,
    setInitialImportFilePath,
    handleNoteSelect,
    handleTaskSelect,
    handleChannelSelect,
    handleFolderSelect,
    handleNavigateToNote,
    handleNoteLoaded,
    handleTagSelect,
    handleClearTagFilters,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
  };
}
