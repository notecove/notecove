/**
 * Hook for menu command and keyboard shortcut handlers.
 *
 * Registers listeners for all Electron menu commands (New Note, New Folder,
 * Find, Toggle panels, Snapshot, Export, Import, Print, etc.) and keyboard
 * shortcuts (Cmd+,  Cmd+F, Cmd+Option+H, Shift+Cmd+F).
 */

import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { MENU_CHANNELS } from '@notecove/shared';
import { focusGuardedMenuHandler } from '../utils/menu-command-guard';

interface MenuHandlerDeps {
  /**
   * True while this window is a hidden WindowPool-prewarmed window not yet
   * claimed/configured for a real note or task (GH #72). document.hasFocus()
   * reports true for such windows (show: false windows never lose OS focus),
   * so the focus guard alone can't exclude them — this flag must be checked
   * too for every window-scoped menu command.
   */
  isPooledPendingConfigure: boolean;
  /**
   * True when this window is rendering ProjectWindow (gh#104). ProjectWindow
   * registers its own focus-guarded menu:print listener, so this hook's Print
   * handler must no-op here — otherwise both listeners would fire for the
   * same broadcast in the same (focused) window and open two print previews.
   */
  projectWindowMode: boolean;
  selectedNoteId: string | null;
  selectedNoteSdId: string | null | undefined;
  selectedTaskId: string | null;
  selectedChannelId: string | null;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setSettingsInitialTab: Dispatch<SetStateAction<string | undefined>>;
  setFeatureFlagsOpen: Dispatch<SetStateAction<boolean>>;
  setCliDialogOpen: Dispatch<SetStateAction<boolean>>;
  setCliDialogMode: Dispatch<SetStateAction<'install' | 'uninstall' | 'status' | 'reinstall'>>;
  setRemoteCliInstallDialogOpen: Dispatch<SetStateAction<boolean>>;
  setRemoteHeadlessInstallDialogOpen: Dispatch<SetStateAction<boolean>>;
  setManageRemoteInstallsDialogOpen: Dispatch<SetStateAction<boolean>>;
  setHistoryPanelOpen: Dispatch<SetStateAction<boolean>>;
  searchPanelOpen: boolean;
  setSearchPanelOpen: Dispatch<SetStateAction<boolean>>;
  setShowLeftSidebar: Dispatch<SetStateAction<boolean>>;
  setShowNotesListPanel: Dispatch<SetStateAction<boolean>>;
  setExportTrigger: Dispatch<SetStateAction<'selected' | 'all' | 'selected-docx' | null>>;
  setImportDialogOpen: Dispatch<SetStateAction<boolean>>;
  setSelectedNoteId: Dispatch<SetStateAction<string | null>>;
  toggleBacklinksPanel: () => void;
  setQuickSearchOpen: Dispatch<SetStateAction<boolean>>;
  setAdvancedSearchOpen: Dispatch<SetStateAction<boolean>>;
  setAdvancedSearchEditId: Dispatch<SetStateAction<string | null>>;
  setSemanticIndexStatusOpen: Dispatch<SetStateAction<boolean>>;
  setReferenceLibraryOpen: Dispatch<SetStateAction<boolean>>;
  setActivityLogOpen: Dispatch<SetStateAction<boolean>>;
  bibtexEntitled: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  goBack: () => void;
  goForward: () => void;
}

export function useMenuHandlers(deps: MenuHandlerDeps): void {
  const {
    isPooledPendingConfigure,
    projectWindowMode,
    selectedNoteId,
    selectedNoteSdId,
    selectedTaskId,
    selectedChannelId,
    setSettingsOpen,
    setSettingsInitialTab,
    setFeatureFlagsOpen,
    setCliDialogOpen,
    setCliDialogMode,
    setRemoteCliInstallDialogOpen,
    setRemoteHeadlessInstallDialogOpen,
    setManageRemoteInstallsDialogOpen,
    setHistoryPanelOpen,
    searchPanelOpen,
    setSearchPanelOpen,
    setShowLeftSidebar,
    setShowNotesListPanel,
    setExportTrigger,
    setImportDialogOpen,
    setSelectedNoteId,
    toggleBacklinksPanel,
    setQuickSearchOpen,
    setAdvancedSearchOpen,
    setAdvancedSearchEditId,
    setSemanticIndexStatusOpen,
    setReferenceLibraryOpen,
    setActivityLogOpen,
    bibtexEntitled,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
  } = deps;

  // Refs so IPC listener effects don't re-run on every note switch.
  // The handlers read from refs at call time, so they always see the latest values.
  const bibtexEntitledRef = useRef(bibtexEntitled);
  const selectedNoteIdRef = useRef(selectedNoteId);
  const selectedNoteSdIdRef = useRef(selectedNoteSdId);
  const selectedTaskIdRef = useRef(selectedTaskId);
  const selectedChannelIdRef = useRef(selectedChannelId);
  const canGoBackRef = useRef(canGoBack);
  const canGoForwardRef = useRef(canGoForward);
  const goBackRef = useRef(goBack);
  const goForwardRef = useRef(goForward);
  const isPooledPendingConfigureRef = useRef(isPooledPendingConfigure);
  const projectWindowModeRef = useRef(projectWindowMode);
  useEffect(() => {
    isPooledPendingConfigureRef.current = isPooledPendingConfigure;
  }, [isPooledPendingConfigure]);
  useEffect(() => {
    projectWindowModeRef.current = projectWindowMode;
  }, [projectWindowMode]);
  useEffect(() => {
    bibtexEntitledRef.current = bibtexEntitled;
  }, [bibtexEntitled]);
  useEffect(() => {
    selectedNoteIdRef.current = selectedNoteId;
  }, [selectedNoteId]);
  useEffect(() => {
    selectedNoteSdIdRef.current = selectedNoteSdId;
  }, [selectedNoteSdId]);
  useEffect(() => {
    selectedTaskIdRef.current = selectedTaskId;
  }, [selectedTaskId]);
  useEffect(() => {
    selectedChannelIdRef.current = selectedChannelId;
  }, [selectedChannelId]);
  useEffect(() => {
    canGoBackRef.current = canGoBack;
  }, [canGoBack]);
  useEffect(() => {
    canGoForwardRef.current = canGoForward;
  }, [canGoForward]);
  useEffect(() => {
    goBackRef.current = goBack;
  }, [goBack]);
  useEffect(() => {
    goForwardRef.current = goForward;
  }, [goForward]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      // Check for Cmd+, (macOS) or Ctrl+, (Windows/Linux)
      if (event.key === ',' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setSettingsOpen(true);
      }
      // Check for Cmd+Option+H (macOS) or Ctrl+Alt+H (Windows/Linux) to toggle History
      // Note: Cmd+Y is reserved for redo in the editor
      if (event.key === 'h' && event.altKey && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        if (selectedNoteId ?? selectedTaskId ?? selectedChannelId) {
          setHistoryPanelOpen((prev) => !prev);
        }
      }
      // Check for Cmd+Option+Shift+F (macOS) or Ctrl+Alt+Shift+F (Windows/Linux) to focus folder search.
      // Use event.code instead of event.key because Option+Shift+F on macOS produces 'Ï' not 'f'.
      if (
        event.code === 'KeyF' &&
        event.altKey &&
        event.shiftKey &&
        (event.metaKey || event.ctrlKey)
      ) {
        event.preventDefault();
        event.stopPropagation();
        // Ensure the sidebar is visible before dispatching the focus event
        setShowLeftSidebar(true);
        window.dispatchEvent(new CustomEvent('notecove:focusFolderSearch'));
        return;
      }
      // Check for Cmd+Option+F (macOS) or Ctrl+Alt+F (Windows/Linux) to open Advanced Search
      if (event.key.toLowerCase() === 'f' && event.altKey && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setAdvancedSearchEditId(null);
        setAdvancedSearchOpen(true);
      }
      // Check for Cmd+O (macOS) or Ctrl+O (Windows/Linux) to open quick search
      if (event.key.toLowerCase() === 'o' && !event.shiftKey && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setQuickSearchOpen(true);
      }
      // Check for Cmd+Shift+R (macOS) or Ctrl+Shift+R (Windows/Linux) to open Reference Library
      if (
        event.key.toLowerCase() === 'r' &&
        event.shiftKey &&
        !event.altKey &&
        (event.metaKey || event.ctrlKey)
      ) {
        event.preventDefault();
        if (bibtexEntitledRef.current) {
          setReferenceLibraryOpen((prev) => !prev);
        }
      }
      // Check for Cmd+F (macOS) or Ctrl+F (Windows/Linux) to open in-editor search
      if (
        event.key.toLowerCase() === 'f' &&
        !event.shiftKey &&
        !event.altKey &&
        (event.metaKey || event.ctrlKey)
      ) {
        event.preventDefault();
        if (selectedNoteId || selectedTaskId) {
          if (searchPanelOpen) {
            // Panel already visible — focus the search input
            window.dispatchEvent(new CustomEvent('notecove:focusSearchInput'));
          } else {
            setSearchPanelOpen(true);
          }
        }
      }
      // Cmd+[ / Ctrl+[ — Go Back
      if (
        event.key === '[' &&
        !event.shiftKey &&
        !event.altKey &&
        (event.metaKey || event.ctrlKey)
      ) {
        event.preventDefault();
        if (canGoBackRef.current) {
          goBackRef.current();
        }
      }
      // Cmd+] / Ctrl+] — Go Forward
      if (
        event.key === ']' &&
        !event.shiftKey &&
        !event.altKey &&
        (event.metaKey || event.ctrlKey)
      ) {
        event.preventDefault();
        if (canGoForwardRef.current) {
          goForwardRef.current();
        }
      }
    };

    // Use capture phase to intercept events before they reach the editor
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [
    selectedNoteId,
    selectedTaskId,
    selectedChannelId,
    setSettingsOpen,
    setHistoryPanelOpen,
    setShowLeftSidebar,
    searchPanelOpen,
    setSearchPanelOpen,
    setQuickSearchOpen,
    setAdvancedSearchEditId,
    setAdvancedSearchOpen,
    setReferenceLibraryOpen,
  ]);

  // Listen for menu command to open Settings
  useEffect(() => {
    const cleanup = window.electronAPI.sd.onOpenSettings(() => {
      setSettingsInitialTab(undefined);
      setSettingsOpen(true);
    });

    return cleanup;
  }, [setSettingsOpen, setSettingsInitialTab]);

  // Listen for Help > Keyboard Shortcuts menu command
  useEffect(() => {
    const cleanup = window.electronAPI.menu.onKeyboardShortcuts(() => {
      setSettingsInitialTab('Keyboard Shortcuts');
      setSettingsOpen(true);
    });

    return cleanup;
  }, [setSettingsOpen, setSettingsInitialTab]);

  // Wraps a window-scoped Tools-menu handler with both the OS-focus guard and
  // the pool-window guard (see MenuHandlerDeps.isPooledPendingConfigure).
  const guardWindowScoped = <Args extends unknown[]>(
    handler: (...args: Args) => void,
    label: string
  ): ((...args: Args) => void) =>
    focusGuardedMenuHandler<Args>((...args) => {
      if (isPooledPendingConfigureRef.current) return;
      handler(...args);
    }, label);

  // Listen for menu commands
  useEffect(() => {
    // New Note — dispatch event instead of DOM querying for the button
    // NotesListPanel listens for this and calls handleCreateNote directly
    const cleanupNewNote = window.electronAPI.menu.onNewNote(() => {
      window.dispatchEvent(new CustomEvent('notecove:createNote'));
    });

    // New Folder
    const cleanupNewFolder = window.electronAPI.menu.onNewFolder(() => {
      const createButton = document.querySelector<HTMLButtonElement>(
        'button[title="Create folder"]'
      );
      createButton?.click();
    });

    // Quick Open (Cmd+O menu item)
    const cleanupQuickOpen = window.electronAPI.menu.onQuickOpen(() => {
      setQuickSearchOpen(true);
    });

    // Find (clear search and focus search box)
    const cleanupFind = window.electronAPI.menu.onFind(() => {
      window.dispatchEvent(new CustomEvent('notecove:clearAndFocusSearch'));
    });

    // Find in Editor (notes and tasks)
    const cleanupFindInNote = window.electronAPI.menu.onFindInNote(() => {
      if (selectedNoteIdRef.current || selectedTaskIdRef.current) {
        setSearchPanelOpen(true);
      }
    });

    // Toggle Left Sidebar (Cmd-Shift-1)
    const cleanupToggleFolderPanel = window.electronAPI.menu.onToggleFolderPanel(() => {
      setShowLeftSidebar((prev) => !prev);
    });

    // Toggle Notes List Panel
    const cleanupToggleNotesListPanel = window.electronAPI.menu.onToggleNotesListPanel(() => {
      setShowNotesListPanel((prev) => !prev);
    });

    // Create Snapshot
    const cleanupCreateSnapshot = window.electronAPI.menu.onCreateSnapshot(
      guardWindowScoped(() => {
        const noteId = selectedNoteIdRef.current;
        if (noteId) {
          window.electronAPI.note
            .createSnapshot(noteId)
            .then((result) => {
              if (result.success) {
                console.log(`[Menu] Snapshot created: ${result.filename}`);
              } else {
                console.error(`[Menu] Failed to create snapshot: ${result.error}`);
              }
            })
            .catch((error: unknown) => {
              console.error(
                '[Menu] Error creating snapshot:',
                error instanceof Error ? error.message : String(error)
              );
            });
        } else {
          console.log('[Menu] No note selected for snapshot creation');
        }
      }, MENU_CHANNELS.createSnapshot)
    );

    // Item Info - opens a new window instead of a dialog
    const cleanupItemInfo = window.electronAPI.menu.onItemInfo(
      guardWindowScoped(() => {
        const targetId = selectedNoteIdRef.current ?? selectedTaskIdRef.current;
        if (targetId) {
          void window.electronAPI.window.openNoteInfo(targetId).then((result) => {
            if (!result.success) {
              console.error('[Menu] Failed to open Item Info window:', result.error);
            }
          });
        } else {
          console.log('[Menu] No note or task selected for Item Info');
        }
      }, MENU_CHANNELS.itemInfo)
    );

    // View History (works for notes, tasks, and chat channels)
    const cleanupViewHistory = window.electronAPI.menu.onViewHistory(
      guardWindowScoped(() => {
        if (
          selectedNoteIdRef.current ??
          selectedTaskIdRef.current ??
          selectedChannelIdRef.current
        ) {
          setHistoryPanelOpen(true);
        } else {
          console.log('[Menu] No note, task, or channel selected for View History');
        }
      }, MENU_CHANNELS.viewHistory)
    );

    // View Backlinks (works for both notes and tasks)
    const cleanupViewBacklinks = window.electronAPI.menu.onViewBacklinks(
      guardWindowScoped(() => {
        if (selectedNoteIdRef.current ?? selectedTaskIdRef.current) {
          toggleBacklinksPanel();
        } else {
          console.log('[Menu] No note or task selected for View Backlinks');
        }
      }, MENU_CHANNELS.viewBacklinks)
    );

    // Export Selected Notes
    const cleanupExportSelected = window.electronAPI.menu.onExportSelectedNotes(() => {
      setExportTrigger('selected');
    });

    // Export All Notes
    const cleanupExportAll = window.electronAPI.menu.onExportAllNotes(() => {
      setExportTrigger('all');
    });

    // Export Current Note to DOCX
    const cleanupExportNoteDocx = window.electronAPI.menu.onExportNoteDocx(() => {
      const noteId = selectedNoteIdRef.current;
      const noteSdId = selectedNoteSdIdRef.current;
      if (noteId && noteSdId) {
        void window.electronAPI.export.noteToDocx(noteId, noteSdId).then((result) => {
          if (result && !result.success) {
            console.error('[Menu] Failed to export note to DOCX:', result.error);
          }
        });
      } else {
        console.log('[Menu] No note selected for DOCX export');
      }
    });

    // Export Selected Notes to DOCX
    const cleanupExportSelectedDocx = window.electronAPI.menu.onExportSelectedNotesDocx(() => {
      setExportTrigger('selected-docx');
    });

    // Import Markdown
    const cleanupImportMarkdown = window.electronAPI.menu.onImportMarkdown(() => {
      setImportDialogOpen(true);
    });

    // Reload from CRDT Logs (Advanced)
    const cleanupReloadFromCRDTLogs = window.electronAPI.menu.onReloadFromCRDTLogs(() => {
      const noteId = selectedNoteIdRef.current;
      if (noteId) {
        console.log('[Menu] Reloading note from CRDT logs:', noteId);
        void (async () => {
          try {
            const result = await window.electronAPI.note.reloadFromCRDTLogs(noteId);
            if (result.success) {
              console.log('[Menu] Successfully reloaded note from CRDT logs');
              setSelectedNoteId(null);
              setTimeout(() => {
                setSelectedNoteId(noteId);
              }, 10);
            } else {
              console.error('[Menu] Failed to reload from CRDT logs:', result.error);
            }
          } catch (error: unknown) {
            console.error(
              '[Menu] Error reloading from CRDT logs:',
              error instanceof Error ? error.message : String(error)
            );
          }
        })();
      } else {
        console.log('[Menu] No note selected for Reload from CRDT Logs');
      }
    });

    // Reindex Notes
    const cleanupReindexNotes = window.electronAPI.menu.onReindexNotes(() => {
      console.log('[Menu] Reindexing notes');
      void window.electronAPI.tools.reindexNotes();
    });

    // Repair Folder Tree
    const cleanupRepairFolderTree = window.electronAPI.menu.onRepairFolderTree(() => {
      console.log('[Menu] Checking folder tree health');
      void (async () => {
        try {
          const result = await window.electronAPI.diagnostics.checkFolderTreeHealth();
          if (result.totalIssues === 0) {
            console.log('[Menu] Folder tree health check: all healthy');
            return;
          }
          console.log(
            `[Menu] Folder tree health check: ${result.totalIssues} issue(s) found, repairing`
          );
          const repairResult = await window.electronAPI.diagnostics.repairFolderTree();
          if (repairResult.success) {
            console.log(
              `[Menu] Folder tree repair complete: ${repairResult.actionsApplied} action(s) applied`
            );
          } else {
            console.error('[Menu] Folder tree repair failed:', repairResult.error);
          }
        } catch (error) {
          console.error('[Menu] Folder tree repair error:', error);
        }
      })();
    });

    // Feature Flags
    const cleanupFeatureFlags = window.electronAPI.menu.onFeatureFlags(() => {
      setFeatureFlagsOpen(true);
    });

    // Advanced Search
    const cleanupAdvancedSearch = window.electronAPI.menu.onAdvancedSearch(() => {
      setAdvancedSearchEditId(null);
      setAdvancedSearchOpen(true);
    });

    // Semantic Index Status
    const cleanupSemanticIndexStatus = window.electronAPI.menu.onSemanticIndexStatus(() => {
      setSemanticIndexStatusOpen(true);
    });

    // Activity Log
    const cleanupActivityLog = window.electronAPI.menu.onViewActivityLog(() => {
      setActivityLogOpen(true);
    });

    // Navigate Back / Forward (menu items). Guarded the same as the other
    // Tools-menu commands (GH #72): with 2+ windows open, an unguarded
    // safeBroadcast would navigate every window at once.
    const cleanupNavigateBack = window.electronAPI.menu.onNavigateBack(
      guardWindowScoped(() => {
        if (canGoBackRef.current) {
          goBackRef.current();
        }
      }, 'menu:navigate-back')
    );
    const cleanupNavigateForward = window.electronAPI.menu.onNavigateForward(
      guardWindowScoped(() => {
        if (canGoForwardRef.current) {
          goForwardRef.current();
        }
      }, 'menu:navigate-forward')
    );

    // CLI Integration
    const cleanupCliInstall = window.electronAPI.menu.onCliInstall(() => {
      setCliDialogMode('install');
      setCliDialogOpen(true);
    });
    const cleanupCliUninstall = window.electronAPI.menu.onCliUninstall(() => {
      setCliDialogMode('uninstall');
      setCliDialogOpen(true);
    });
    const cleanupCliStatus = window.electronAPI.menu.onCliStatus(() => {
      setCliDialogMode('status');
      setCliDialogOpen(true);
    });
    const cleanupCliReinstall = window.electronAPI.menu.onCliReinstall(() => {
      setCliDialogMode('reinstall');
      setCliDialogOpen(true);
    });
    const cleanupInstallCliOnRemoteHost = window.electronAPI.menu.onInstallCliOnRemoteHost(() => {
      setRemoteCliInstallDialogOpen(true);
    });
    const cleanupInstallHeadlessOnRemoteHost =
      window.electronAPI.menu.onInstallHeadlessOnRemoteHost(() => {
        setRemoteHeadlessInstallDialogOpen(true);
      });
    const cleanupManageRemoteInstalls = window.electronAPI.menu.onManageRemoteInstalls(() => {
      setManageRemoteInstallsDialogOpen(true);
    });

    // Print (works for both notes and tasks). gh#104: ProjectWindow registers its own
    // focus-guarded menu:print listener, so this one must no-op in projectWindowMode —
    // otherwise both listeners would fire for the same broadcast in the same window.
    const cleanupPrint = window.electronAPI.menu.onPrint(() => {
      if (projectWindowModeRef.current) {
        return;
      }
      const noteId = selectedNoteIdRef.current;
      const taskId = selectedTaskIdRef.current;
      if (noteId) {
        void window.electronAPI.window.openPrintPreview(noteId).then((result) => {
          if (!result.success) {
            console.error('[Menu] Failed to open print preview:', result.error);
          }
        });
      } else if (taskId) {
        void window.electronAPI.window.openPrintPreviewForTask(taskId).then((result) => {
          if (!result.success) {
            console.error('[Menu] Failed to open print preview for task:', result.error);
          }
        });
      } else {
        console.log('[Menu] Print: No note or task selected');
      }
    });

    // Present
    const cleanupPresent = window.electronAPI.menu.onPresent(() => {
      const noteId = selectedNoteIdRef.current;
      if (noteId) {
        void window.electronAPI.window.openPresentation(noteId).then((result) => {
          if (!result.success) {
            console.error('[Menu] Failed to open presentation:', result.error);
          }
        });
      } else {
        console.log('[Menu] Present: No note selected');
      }
    });

    return () => {
      cleanupNewNote();
      cleanupNewFolder();
      cleanupFind();
      cleanupQuickOpen();
      cleanupFindInNote();
      cleanupToggleFolderPanel();
      cleanupToggleNotesListPanel();
      cleanupCreateSnapshot();
      cleanupItemInfo();
      cleanupViewHistory();
      cleanupViewBacklinks();
      cleanupExportSelected();
      cleanupExportAll();
      cleanupExportNoteDocx();
      cleanupExportSelectedDocx();
      cleanupImportMarkdown();
      cleanupReloadFromCRDTLogs();
      cleanupReindexNotes();
      cleanupRepairFolderTree();
      cleanupFeatureFlags();
      cleanupCliInstall();
      cleanupCliUninstall();
      cleanupCliStatus();
      cleanupCliReinstall();
      cleanupInstallCliOnRemoteHost();
      cleanupInstallHeadlessOnRemoteHost();
      cleanupManageRemoteInstalls();
      cleanupPrint();
      cleanupPresent();
      cleanupAdvancedSearch();
      cleanupSemanticIndexStatus();
      cleanupActivityLog();
      cleanupNavigateBack();
      cleanupNavigateForward();
    };
  }, [
    setSearchPanelOpen,
    setShowLeftSidebar,
    setShowNotesListPanel,
    setHistoryPanelOpen,
    setExportTrigger,
    setImportDialogOpen,
    setSelectedNoteId,
    setFeatureFlagsOpen,
    setCliDialogOpen,
    setCliDialogMode,
    setRemoteCliInstallDialogOpen,
    setRemoteHeadlessInstallDialogOpen,
    setManageRemoteInstallsDialogOpen,
    toggleBacklinksPanel,
    setAdvancedSearchOpen,
    setAdvancedSearchEditId,
    setSemanticIndexStatusOpen,
    setActivityLogOpen,
    setQuickSearchOpen,
  ]);
}
