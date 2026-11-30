/**
 * Main App Component
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CssBaseline, ThemeProvider, Box } from '@mui/material';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

import './hmr-cleanup';
import { createAppTheme } from './theme';
import { getPresetById } from './themePresets';
import './i18n';
import { ThreePanelLayout } from './components/Layout/ThreePanelLayout';
import { CloudSyncWarningBanner } from './components/CloudSyncWarningBanner';
import { SdMigratedBanner } from './components/SdMigratedBanner';
import { SdLockBanner } from './components/SdLockBanner';
import { BottomStatusbar } from './components/Layout/BottomStatusbar';
import { WordCountDisplay } from './components/Layout/WordCountDisplay';
import { PomodoroTimerDisplay } from './components/Layout/PomodoroTimerDisplay';
import { PomodoroTimerNotification } from './components/Layout/PomodoroTimerNotification';
import { usePomodoroTimer } from './hooks/usePomodoroTimer';
import type { PomodoroPhase } from './hooks/usePomodoroTimer';
import { playCompletionSound } from './utils/pomodoroSound';
import { isElectron } from './utils/platform';
import { LeftSidebar } from './components/LeftSidebar/LeftSidebar';
import { NotesListPanel } from './components/NotesListPanel/NotesListPanel';
import { NoteDragLayer } from './components/NotesListPanel/NoteDragLayer';
import { TaskDragLayer } from './components/NotesListPanel/TaskDragLayer';
import { SmartFolderItemDragLayer } from './components/NotesListPanel/SmartFolderItemDragLayer';
import { ProjectItemDragLayer } from './components/FolderPanel/ProjectItemDragLayer';
import { EditorPanel } from './components/EditorPanel/EditorPanel';
import { TaskDetailPanel } from './components/TaskDetailPanel';
import { SettingsDialog } from './components/Settings/SettingsDialog';
import { FeatureFlagsDialog } from './components/FeatureFlagsDialog';
import { CliDialog } from './components/Settings/CliDialog';
import { RemoteCliInstallDialog } from './components/RemoteCliInstallDialog/RemoteCliInstallDialog';
import { RemoteHeadlessInstallDialog } from './components/RemoteHeadlessInstallDialog/RemoteHeadlessInstallDialog';
import { ManageRemoteInstallsDialog } from './components/ManageRemoteInstallsDialog/ManageRemoteInstallsDialog';
import { FeatureFlagsProvider } from './contexts/FeatureFlagsContext';
import {
  LinkDisplayPreferenceProvider,
  LinkDisplayPreferenceSync,
} from './contexts/LinkDisplayPreferenceContext';
import { CheckboxSettingsProvider, CheckboxSettingsSync } from './contexts/CheckboxSettingsContext';
import { FontSettingsProvider } from './contexts/FontSettingsContext';
import { PageWidthProvider } from './contexts/PageWidthContext';
import { SpellcheckSettingsProvider } from './contexts/SpellcheckSettingsContext';
import { WordCountSettingsProvider } from './contexts/WordCountSettingsContext';
import { PomodoroSettingsProvider, usePomodoroSettings } from './contexts/PomodoroSettingsContext';
import { OutlineTocSettingsProvider } from './contexts/OutlineTocSettingsContext';
import { SemanticSearchSettingsProvider } from './contexts/SemanticSearchSettingsContext';
import { ProfileModeProvider } from './contexts/ProfileModeContext';
import { StorageDirectoryProvider } from './contexts/StorageDirectoryContext';
import { SDInitProgressDialog } from './components/SDInitProgress/SDInitProgressDialog';
import { ShutdownProgressDialog } from './components/ShutdownProgress/ShutdownProgressDialog';
import { ReindexProgressDialog } from './components/ReindexProgress/ReindexProgressDialog';
import { NoteInfoWindow } from './components/NoteInfoWindow';
import {
  StorageInspectorWindow,
  SDPickerWindow,
  InspectorErrorBoundary,
} from './components/StorageInspector';
import { AttachmentsBrowserWindow } from './components/AttachmentsBrowser';
import { AboutWindow } from './components/AboutWindow';
import { SyncStatusPanel } from './components/SyncStatusPanel';
import { SyncNearbyPanel } from './components/SyncNearbyPanel/SyncNearbyPanel';
import { PrintPreviewWindow } from './components/PrintPreview';
import { PresentationWindow, SpeakerNotesWindow } from './components/Presentation';
import { ImportDialog } from './components/ImportDialog';
import { CLIAuthDialog } from './components/CLIAuthDialog';
import { ProjectWindow } from './components/ProjectWindow';
import { UpdateNotification } from './components/UpdateNotification';
import { WhatsNewDialog } from './components/WhatsNewDialog';
import { UpgradeRemoteInstallsPrompt } from './components/UpgradeRemoteInstallsPrompt/UpgradeRemoteInstallsPrompt';
import { getChangelogsSince, type ChangelogEntry } from './utils/version';
import allChangelogs from '../../changelogs.json';
import { DidYouKnowDialog } from './components/DidYouKnow/DidYouKnowDialog';
import { TIPS } from './components/DidYouKnow/tips';
import { createTipOrder } from './components/DidYouKnow/tipOrder';
import { useWindowState } from './hooks/useWindowState';
import { useProject } from './hooks/useTasks';
import { useAppMetadata } from './hooks/useAppMetadata';
import { useDialogState } from './hooks/useDialogState';
import { useMenuHandlers } from './hooks/useMenuHandlers';
import { usePanelLayout } from './hooks/usePanelLayout';
import { useProgressDialogs } from './hooks/useProgressDialogs';
import { useSelectionState } from './hooks/useSelectionState';
import { useTheme } from './hooks/useTheme';
import { useSystemTheme } from './hooks/useSystemTheme';
import { useWindowMode } from './hooks/useWindowMode';
import { useRecentlyOpened } from './hooks/useRecentlyOpened';
import { QuickSearchDialog } from './components/QuickSearchDialog/QuickSearchDialog';
import { WindowSwitcherHost } from './components/WindowSwitcherDialog/WindowSwitcherDialog';
import { AdvancedSearchDialog } from './components/AdvancedSearchDialog/AdvancedSearchDialog';
import { SemanticIndexStatusDialog } from './components/SemanticIndexStatusDialog/SemanticIndexStatusDialog';
import { ActivityLogModal } from './components/ActivityLogModal/ActivityLogModal';
import { ReferenceLibraryDialog } from './components/ReferenceLibrary/ReferenceLibraryDialog';

const DIDJA_KNOW_DISABLED_KEY = 'didjaKnow:disabled';
const DIDJA_KNOW_ORDER_KEY = 'didjaKnow:order';

/**
 * Syncs notification settings from PomodoroSettingsContext into refs held by the outer App.
 * Needed because usePomodoroTimer is called outside PomodoroSettingsProvider.
 */
function PomodoroNotificationBridge({
  soundRef,
  osNotifRef,
}: {
  soundRef: React.MutableRefObject<boolean>;
  osNotifRef: React.MutableRefObject<boolean>;
}): null {
  const { pomodoroSoundEnabled, pomodoroOsNotificationEnabled } = usePomodoroSettings();
  soundRef.current = pomodoroSoundEnabled;
  osNotifRef.current = pomodoroOsNotificationEnabled;
  return null;
}

function App(): React.ReactElement | null {
  // Get windowId for per-window panel state
  const { windowId, reportCurrentTask } = useWindowState();

  // Window mode detection (minimal, sync status, note info, etc.)
  const {
    isPooledPendingConfigure,
    minimalMode,
    syncStatusMode,
    noteInfoMode,
    noteInfoTargetNoteId,
    storageInspectorMode,
    storageInspectorSdId,
    storageInspectorSdPath,
    storageInspectorSdName,
    sdPickerMode,
    aboutMode,
    printPreviewMode,
    printPreviewNoteId,
    printPreviewTaskId,
    presentationMode,
    presentationNoteId,
    speakerNotesMode,
    speakerNotesNoteId,
    projectWindowMode,
    projectWindowId,
    nearbySyncMode,
    attachmentsBrowserMode,
    initialNoteId,
    initialHeadingId,
    initialFolderId,
    initialTaskId,
  } = useWindowMode();

  // Theme — system preference informs fallback when no user preference is saved
  const systemTheme = useSystemTheme();
  const { themePreset } = useTheme();
  const theme = useMemo(() => createAppTheme(themePreset, systemTheme), [themePreset, systemTheme]);

  // Panel layout (sizes, visibility, persistence)
  const {
    initialPanelSizes,
    leftSidebarSizes,
    panelSizesLoaded,
    setShowLeftSidebar,
    setShowNotesListPanel,
    leftPaneCollapsed,
    middlePaneCollapsed,
    handleLayoutChange,
    handleLeftSidebarLayoutChange,
  } = usePanelLayout(windowId);

  // Selection state (notes, tasks, folders, SD, tags, side panels)
  const {
    selectedNoteId,
    setSelectedNoteId,
    selectedTaskId,
    pendingHeadingId,
    selectedFolderId,
    setSelectedFolderId,
    activeSdId,
    setActiveSdId,
    activeSdName,
    newlyCreatedNoteId,
    setNewlyCreatedNoteId,
    tagFilters,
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
    handleNavigateToNote,
    handleNoteLoaded,
    handleTagSelect,
    handleClearTagFilters,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
  } = useSelectionState({
    minimalMode,
    projectWindowMode,
    initialNoteId,
    initialHeadingId,
    initialFolderId,
    initialTaskId,
  });

  // Dialog state (settings, feature flags, CLI, auth)
  const {
    settingsOpen,
    setSettingsOpen,
    featureFlagsOpen,
    setFeatureFlagsOpen,
    cliDialogOpen,
    setCliDialogOpen,
    cliDialogMode,
    setCliDialogMode,
    remoteCliInstallDialogOpen,
    setRemoteCliInstallDialogOpen,
    remoteHeadlessInstallDialogOpen,
    setRemoteHeadlessInstallDialogOpen,
    manageRemoteInstallsDialogOpen,
    setManageRemoteInstallsDialogOpen,
    cliAuthRequest,
    handleCLIAuthApprove,
    handleCLIAuthDeny,
  } = useDialogState();

  // Track which tab to open in SettingsDialog (undefined = first tab)
  const [settingsInitialTab, setSettingsInitialTab] = useState<string | undefined>(undefined);

  // Encrypted copies chosen at startup to replace a missing/migrated storage space (GH #42):
  // show the add dialog for each, one at a time
  const [attachQueue, setAttachQueue] = useState<{ name: string; path: string }[]>([]);
  useEffect(() => {
    void window.electronAPI.sd
      .takeAttachSuggestions()
      .then((list) => {
        if (list.length === 0) return;
        setAttachQueue(list);
        setSettingsInitialTab('Storage Directories');
        setSettingsOpen(true);
      })
      .catch((err: unknown) => {
        console.error('Failed to read attach suggestions:', err);
      });
  }, [setSettingsOpen]);

  // Quick search dialog state
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);

  // Advanced search dialog state
  const [advancedSearchOpen, setAdvancedSearchOpen] = useState(false);
  const [advancedSearchEditId, setAdvancedSearchEditId] = useState<string | null>(null);
  const [semanticIndexStatusOpen, setSemanticIndexStatusOpen] = useState(false);
  const [referenceLibraryOpen, setReferenceLibraryOpen] = useState(false);
  const [activityLogOpen, setActivityLogOpen] = useState(false);
  const { recentItems, addRecentItem } = useRecentlyOpened();

  // Pomodoro timer notification state
  const [pomodoroNotifOpen, setPomodoroNotifOpen] = useState(false);
  const [pomodoroCompletedPhase, setPomodoroCompletedPhase] = useState<PomodoroPhase>('work');
  const [pomodoroCompletedWords, setPomodoroCompletedWords] = useState(0);

  // Refs hold notification settings synced from inside PomodoroSettingsProvider via bridge component
  const pomodoroSoundEnabledRef = useRef(false);
  const pomodoroOsNotifEnabledRef = useRef(false);

  const pomodoroTimer = usePomodoroTimer({
    sdId: activeSdId ?? null,
    onPhaseComplete: (phase, wordsTyped) => {
      setPomodoroCompletedPhase(phase);
      setPomodoroCompletedWords(wordsTyped);
      setPomodoroNotifOpen(true);
      if (pomodoroSoundEnabledRef.current) {
        playCompletionSound();
      }
      if (pomodoroOsNotifEnabledRef.current && isElectron()) {
        const title = 'NoteCove';
        const body =
          phase === 'work'
            ? wordsTyped > 0
              ? `Work session complete! You typed ${wordsTyped} word${wordsTyped === 1 ? '' : 's'}.`
              : 'Work session complete!'
            : phase === 'short_break'
              ? 'Short break over — ready to work?'
              : 'Long break over — ready to work?';
        void window.electronAPI.pomodoro.showNotification(title, body);
      }
    },
  });

  // Progress dialogs
  const { sdInitProgress, shutdownProgress, reindexProgress } = useProgressDialogs();

  // Project data for window title
  const { project: projectWindowProject } = useProject(projectWindowMode ? projectWindowId : null);

  // App metadata (title, note metadata)
  const { selectedNoteTitle, selectedNoteFolderId, selectedNoteSdId } = useAppMetadata(
    selectedNoteId,
    projectWindowMode,
    projectWindowProject?.name,
    attachmentsBrowserMode,
    selectedTaskId
  );

  // Menu command and keyboard shortcut handlers
  useMenuHandlers({
    isPooledPendingConfigure,
    projectWindowMode,
    selectedNoteId,
    selectedNoteSdId,
    selectedTaskId,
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
    bibtexEntitled: true,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
  });

  // Handle "Open With" from macOS Finder: pull any pending file on startup, and
  // subscribe for hot-path pushes (when the app is already running).
  useEffect(() => {
    const openFile = (filePath: string) => {
      setInitialImportFilePath(filePath);
      setImportDialogOpen(true);
    };

    // Cold-start path: file was queued before the window was ready
    void window.electronAPI.import.getPendingOpenFile().then((filePath) => {
      if (filePath) openFile(filePath);
    });

    // Hot path: app was already running when user opened a file via Finder
    return window.electronAPI.import.onOpenFile(openFile);
  }, [setInitialImportFilePath, setImportDialogOpen]);

  // Handle folder navigation from folder link chips — select the folder in the sidebar
  useEffect(() => {
    return window.electronAPI.folder.onSelected((folderId) => {
      setSelectedFolderId(folderId);
    });
  }, [setSelectedFolderId]);

  // Keep the "View History" menu label in sync with the current selection type
  // so it reads "View Note History" or "View Task History" as appropriate.
  useEffect(() => {
    const type = selectedTaskId ? 'task' : selectedNoteId ? 'note' : null;
    window.electronAPI.menu.notifySelectionType(type);
  }, [selectedNoteId, selectedTaskId]);

  // Report task selection to window state for session restoration.
  // (Note selection is reported separately by EditorPanel via useEditorStateRestoration.)
  useEffect(() => {
    if (selectedTaskId) {
      reportCurrentTask(selectedTaskId);
    }
  }, [selectedTaskId, reportCurrentTask]);

  // Track recently opened items for quick search
  useEffect(() => {
    if (selectedNoteId) {
      addRecentItem(selectedNoteId, 'note');
    }
  }, [selectedNoteId, addRecentItem]);

  useEffect(() => {
    if (selectedTaskId) {
      addRecentItem(selectedTaskId, 'task');
    }
  }, [selectedTaskId, addRecentItem]);

  // Quick search selection handlers
  const handleQuickSearchSelectNote = useCallback(
    (noteId: string) => {
      handleNoteSelect(noteId);
    },
    [handleNoteSelect]
  );

  const handleQuickSearchSelectTask = useCallback(
    (taskId: string) => {
      handleTaskSelect(taskId);
    },
    [handleTaskSelect]
  );

  // What's New dialog — shown once per version upgrade (not on fresh install)
  const [whatsNewEntries, setWhatsNewEntries] = useState<ChangelogEntry[]>([]);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);

  useEffect(() => {
    // Only check in the main window (skip special windows)
    if (
      syncStatusMode ||
      nearbySyncMode ||
      attachmentsBrowserMode ||
      noteInfoMode ||
      storageInspectorMode ||
      sdPickerMode ||
      aboutMode ||
      printPreviewMode ||
      projectWindowMode
    ) {
      return;
    }

    let cancelled = false;

    const checkVersion = async (): Promise<void> => {
      try {
        // Only the first window per session shows the changelog. macOS native
        // tabs are separate windows, each mounting this effect — without this
        // claim, opening a new tab would re-show the What's New dialog.
        const claimed = await window.electronAPI.app.claimStartupWhatsNew();
        if (cancelled) return;
        if (!claimed) return;

        const [appInfo, lastSeenVersion] = await Promise.all([
          window.electronAPI.app.getInfo(),
          window.electronAPI.config.getLastSeenVersion(),
        ]);

        if (cancelled) return;

        const currentVersion = appInfo.version;

        // Don't show on fresh install (no prior version recorded)
        if (!lastSeenVersion) {
          // Record current version so subsequent upgrades work correctly
          await window.electronAPI.config.markVersionSeen(currentVersion);
          return;
        }

        const entries = getChangelogsSince(allChangelogs, lastSeenVersion);
        if (entries.length > 0) {
          setWhatsNewEntries(entries);
          setWhatsNewOpen(true);
        }
      } catch {
        // Non-critical — silently skip if config is unavailable
      }
    };

    void checkVersion();
    return () => {
      cancelled = true;
    };
  }, [
    syncStatusMode,
    nearbySyncMode,
    attachmentsBrowserMode,
    noteInfoMode,
    storageInspectorMode,
    sdPickerMode,
    aboutMode,
    printPreviewMode,
    projectWindowMode,
  ]);

  const handleWhatsNewClose = useCallback(async () => {
    setWhatsNewOpen(false);
    try {
      const appInfo = await window.electronAPI.app.getInfo();
      await window.electronAPI.config.markVersionSeen(appInfo.version);
    } catch {
      // Non-critical
    }
  }, []);

  // Remote install upgrade-nag prompt — shown once per session (skipped when
  // WhatsNew is showing, to avoid dialog stacking). The prompt itself fetches
  // the stale/non-snoozed entries and closes itself if there are none.
  const [upgradeRemoteInstallsPromptOpen, setUpgradeRemoteInstallsPromptOpen] = useState(false);

  useEffect(() => {
    if (
      syncStatusMode ||
      nearbySyncMode ||
      attachmentsBrowserMode ||
      noteInfoMode ||
      storageInspectorMode ||
      sdPickerMode ||
      aboutMode ||
      printPreviewMode ||
      projectWindowMode
    ) {
      return;
    }

    let cancelled = false;

    const checkRemoteInstallNag = async (): Promise<void> => {
      try {
        const claimed = await window.electronAPI.app.claimStartupRemoteInstallNag();
        if (cancelled) return;
        if (!claimed) return;
        if (whatsNewOpen) return;

        setUpgradeRemoteInstallsPromptOpen(true);
      } catch {
        // Non-critical — silently skip if config is unavailable
      }
    };

    void checkRemoteInstallNag();
    return () => {
      cancelled = true;
    };
  }, [
    syncStatusMode,
    nearbySyncMode,
    attachmentsBrowserMode,
    noteInfoMode,
    storageInspectorMode,
    sdPickerMode,
    aboutMode,
    printPreviewMode,
    projectWindowMode,
    whatsNewOpen,
  ]);

  // Did You Know? dialog — shown once per startup (skipped when WhatsNew is showing)
  const [didjaKnowOpen, setDidjaKnowOpen] = useState(false);
  const [didjaKnowTipIndex, setDidjaKnowTipIndex] = useState(0);
  const didjaKnowOrderRef = useRef<ReturnType<typeof createTipOrder> | null>(null);

  useEffect(() => {
    // Only in the main window
    if (
      syncStatusMode ||
      nearbySyncMode ||
      attachmentsBrowserMode ||
      noteInfoMode ||
      storageInspectorMode ||
      sdPickerMode ||
      aboutMode ||
      printPreviewMode ||
      projectWindowMode
    ) {
      return;
    }

    let cancelled = false;

    const checkTip = async (): Promise<void> => {
      try {
        if (window.electronAPI.isTestMode) return;

        // Only show on the first window opened this session; subsequent windows skip.
        const claimed = await window.electronAPI.app.claimStartupTip();
        if (cancelled) return;
        if (!claimed) return;

        const [disabled, serialized] = await Promise.all([
          window.electronAPI.appState.get(DIDJA_KNOW_DISABLED_KEY),
          window.electronAPI.appState.get(DIDJA_KNOW_ORDER_KEY),
        ]);

        if (cancelled) return;
        if (disabled === 'true') return;
        // Don't show if WhatsNew is already open (avoid dialog stacking)
        if (whatsNewOpen) return;

        const order = createTipOrder(TIPS.length, serialized);
        didjaKnowOrderRef.current = order;
        setDidjaKnowTipIndex(order.getCurrentIndex());
        setDidjaKnowOpen(true);
      } catch {
        // Non-critical — silently skip
      }
    };

    void checkTip();
    return () => {
      cancelled = true;
    };
  }, [
    syncStatusMode,
    nearbySyncMode,
    attachmentsBrowserMode,
    noteInfoMode,
    storageInspectorMode,
    sdPickerMode,
    aboutMode,
    printPreviewMode,
    projectWindowMode,
    whatsNewOpen,
  ]);

  // Listen for "Show Tip" from the Help menu
  useEffect(() => {
    if (
      syncStatusMode ||
      nearbySyncMode ||
      attachmentsBrowserMode ||
      noteInfoMode ||
      storageInspectorMode ||
      sdPickerMode ||
      aboutMode ||
      printPreviewMode ||
      projectWindowMode
    ) {
      return;
    }

    const cleanup = window.electronAPI.app.onShowTip(() => {
      // Lazily initialize tip order if not yet set (e.g. tips were disabled on startup)
      const initAndShow = async (): Promise<void> => {
        if (!didjaKnowOrderRef.current) {
          try {
            const serialized = await window.electronAPI.appState.get(DIDJA_KNOW_ORDER_KEY);
            didjaKnowOrderRef.current = createTipOrder(TIPS.length, serialized);
          } catch {
            didjaKnowOrderRef.current = createTipOrder(TIPS.length, null);
          }
        }
        setDidjaKnowTipIndex(didjaKnowOrderRef.current.getCurrentIndex());
        setDidjaKnowOpen(true);
      };
      void initAndShow();
    });

    return cleanup;
  }, [
    syncStatusMode,
    nearbySyncMode,
    attachmentsBrowserMode,
    noteInfoMode,
    storageInspectorMode,
    sdPickerMode,
    aboutMode,
    printPreviewMode,
    projectWindowMode,
  ]);

  const advanceTip = useCallback(async () => {
    const order = didjaKnowOrderRef.current;
    if (!order) return;
    order.advance();
    setDidjaKnowTipIndex(order.getCurrentIndex());
    try {
      await window.electronAPI.appState.set(DIDJA_KNOW_ORDER_KEY, order.serialize());
    } catch {
      // Non-critical
    }
  }, []);

  const handleDidjaKnowClose = useCallback(async () => {
    setDidjaKnowOpen(false);
    await advanceTip();
  }, [advanceTip]);

  const handleDidjaKnowNext = useCallback(async () => {
    // Advance and stay open — dialog re-renders with the new tip
    await advanceTip();
  }, [advanceTip]);

  const handleDidjaKnowDisable = useCallback(async () => {
    setDidjaKnowOpen(false);
    try {
      await window.electronAPI.appState.set(DIDJA_KNOW_DISABLED_KEY, 'true');
    } catch {
      // Non-critical
    }
  }, []);

  // Signal to main process when app is ready (for splash screen timing)
  // We signal ready when panel sizes are loaded (indicates DB is accessible and UI can render)
  // Using a ref to ensure we only signal once per window
  const hasSignaledReady = useRef(false);
  useEffect(() => {
    // Only signal for main windows (not special windows like syncStatus, about, etc.)
    // and only once per window lifecycle
    if (
      panelSizesLoaded &&
      !hasSignaledReady.current &&
      !syncStatusMode &&
      !nearbySyncMode &&
      !attachmentsBrowserMode &&
      !noteInfoMode &&
      !storageInspectorMode &&
      !sdPickerMode &&
      !aboutMode &&
      !printPreviewMode &&
      !projectWindowMode
    ) {
      hasSignaledReady.current = true;
      window.electronAPI?.app?.signalReady?.();
    }
  }, [
    panelSizesLoaded,
    syncStatusMode,
    nearbySyncMode,
    attachmentsBrowserMode,
    noteInfoMode,
    storageInspectorMode,
    sdPickerMode,
    aboutMode,
    printPreviewMode,
    projectWindowMode,
  ]);

  // Render nothing for pool windows waiting for window:configure (prevents flicker)
  if (isPooledPendingConfigure) return null;

  // Render sync status window (standalone window for sync status panel)
  if (syncStatusMode) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box
          sx={{
            height: '100vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <SyncStatusPanel
            open={true}
            onClose={() => {
              // Close the window
              window.close();
            }}
          />
        </Box>
      </ThemeProvider>
    );
  }

  // Render sync nearby window (standalone window for peer-to-peer sync)
  if (nearbySyncMode) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box
          sx={{
            height: '100vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <SyncNearbyPanel />
        </Box>
      </ThemeProvider>
    );
  }

  // Render attachments browser window (standalone window for browsing all attachments)
  if (attachmentsBrowserMode) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box
          sx={{
            height: '100vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <AttachmentsBrowserWindow />
        </Box>
        <WindowSwitcherHost />
      </ThemeProvider>
    );
  }

  // Render project window (standalone window for project Kanban/List view)
  if (projectWindowMode && projectWindowId) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <StorageDirectoryProvider>
          <DndProvider backend={HTML5Backend}>
            <TaskDragLayer />
            <SmartFolderItemDragLayer />
            <ProjectWindow projectId={projectWindowId} initialTaskId={initialTaskId} />
          </DndProvider>
          <WindowSwitcherHost />
        </StorageDirectoryProvider>
      </ThemeProvider>
    );
  }

  // Render note info window (standalone window for note information)
  if (noteInfoMode && noteInfoTargetNoteId) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box
          sx={{
            height: '100vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <NoteInfoWindow noteId={noteInfoTargetNoteId} />
        </Box>
      </ThemeProvider>
    );
  }

  // Render storage inspector window (standalone window for SD inspection)
  if (
    storageInspectorMode &&
    storageInspectorSdId &&
    storageInspectorSdPath &&
    storageInspectorSdName
  ) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box
          sx={{
            height: '100vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <InspectorErrorBoundary>
            <StorageInspectorWindow
              sdId={storageInspectorSdId}
              sdPath={storageInspectorSdPath}
              sdName={storageInspectorSdName}
            />
          </InspectorErrorBoundary>
        </Box>
      </ThemeProvider>
    );
  }

  // Render SD picker window (standalone window for selecting SD to inspect)
  if (sdPickerMode) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box
          sx={{
            height: '100vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <SDPickerWindow />
        </Box>
      </ThemeProvider>
    );
  }

  // Render about window (standalone window for app information)
  if (aboutMode) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box
          sx={{
            height: '100vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <AboutWindow />
        </Box>
      </ThemeProvider>
    );
  }

  // Render print preview window (standalone window for print preview)
  // Always use light theme so printed output is black text on white paper,
  // regardless of the user's current theme setting.
  if (printPreviewMode && (printPreviewNoteId || printPreviewTaskId)) {
    const lightTheme = createAppTheme(getPresetById('light'));
    return (
      <ThemeProvider theme={lightTheme}>
        <CssBaseline />
        <PrintPreviewWindow
          {...(printPreviewNoteId && { noteId: printPreviewNoteId })}
          {...(printPreviewTaskId && { taskId: printPreviewTaskId })}
        />
      </ThemeProvider>
    );
  }

  // Render presentation window (fullscreen slideshow)
  if (presentationMode && presentationNoteId) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <PresentationWindow noteId={presentationNoteId} />
      </ThemeProvider>
    );
  }

  // Render speaker notes window (companion to presentation)
  if (speakerNotesMode && speakerNotesNoteId) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <SpeakerNotesWindow noteId={speakerNotesNoteId} />
      </ThemeProvider>
    );
  }

  // Render minimal layout (just editor, no sidebars)
  if (minimalMode) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <FontSettingsProvider>
          <PageWidthProvider>
            <SpellcheckSettingsProvider>
              <PomodoroSettingsProvider>
                <PomodoroNotificationBridge
                  soundRef={pomodoroSoundEnabledRef}
                  osNotifRef={pomodoroOsNotifEnabledRef}
                />
                <WordCountSettingsProvider>
                  <OutlineTocSettingsProvider>
                    <SemanticSearchSettingsProvider>
                      <CheckboxSettingsProvider>
                        <CheckboxSettingsSync />
                        <DndProvider backend={HTML5Backend}>
                          <NoteDragLayer />
                          <WindowSwitcherHost />
                          <TaskDragLayer />
                          <SmartFolderItemDragLayer />
                          <Box
                            sx={{
                              height: '100vh',
                              display: 'flex',
                              flexDirection: 'column',
                              overflow: 'hidden',
                            }}
                          >
                            {selectedTaskId ? (
                              <TaskDetailPanel
                                taskId={selectedTaskId}
                                onTaskClick={handleTaskSelect}
                                onNavigateToNote={handleNavigateToNote}
                                showSearchPanel={searchPanelOpen}
                                onSearchPanelClose={() => {
                                  setSearchPanelOpen(false);
                                }}
                                showHistoryPanel={historyPanelOpen}
                                onHistoryPanelClose={() => {
                                  setHistoryPanelOpen(false);
                                }}
                                showBacklinksPanel={backlinksPanelOpen}
                                onBacklinksPanelClose={() => {
                                  closeBacklinksPanel();
                                }}
                                canGoBack={canGoBack}
                                canGoForward={canGoForward}
                                onGoBack={goBack}
                                onGoForward={goForward}
                              />
                            ) : (
                              <EditorPanel
                                selectedNoteId={selectedNoteId}
                                isNewlyCreated={false}
                                onNoteLoaded={handleNoteLoaded}
                                showHistoryPanel={historyPanelOpen}
                                onHistoryPanelClose={() => {
                                  setHistoryPanelOpen(false);
                                }}
                                showSearchPanel={searchPanelOpen}
                                onSearchPanelClose={() => {
                                  setSearchPanelOpen(false);
                                }}
                                showCommentPanel={commentPanelOpen}
                                onCommentPanelClose={() => {
                                  closeCommentPanel();
                                }}
                                showBacklinksPanel={backlinksPanelOpen}
                                onBacklinksPanelClose={() => {
                                  closeBacklinksPanel();
                                }}
                                showAttachmentsPanel={attachmentsPanelOpen}
                                onAttachmentsPanelClose={() => {
                                  closeAttachmentsPanel();
                                }}
                                onAttachmentsPanelToggle={() => {
                                  toggleAttachmentsPanel();
                                }}
                                noteTitle={selectedNoteTitle}
                                noteFolderId={selectedNoteFolderId}
                                noteSdId={selectedNoteSdId}
                                onCommentAdded={() => {
                                  openCommentPanel();
                                }}
                                onNavigateToNote={handleNavigateToNote}
                                {...(pendingHeadingId && { pendingHeadingId })}
                                onTaskClick={handleTaskSelect}
                                onOpenBibTeXSettings={() => {
                                  setSettingsInitialTab('BibTeX');
                                  setSettingsOpen(true);
                                }}
                                canGoBack={canGoBack}
                                canGoForward={canGoForward}
                                onGoBack={goBack}
                                onGoForward={goForward}
                              />
                            )}
                          </Box>
                          {cliDialogOpen && (
                            <CliDialog
                              open={cliDialogOpen}
                              mode={cliDialogMode}
                              onClose={() => {
                                setCliDialogOpen(false);
                              }}
                            />
                          )}
                          {remoteCliInstallDialogOpen && (
                            <RemoteCliInstallDialog
                              open={remoteCliInstallDialogOpen}
                              onClose={() => {
                                setRemoteCliInstallDialogOpen(false);
                              }}
                            />
                          )}
                          {remoteHeadlessInstallDialogOpen && (
                            <RemoteHeadlessInstallDialog
                              open={remoteHeadlessInstallDialogOpen}
                              onClose={() => {
                                setRemoteHeadlessInstallDialogOpen(false);
                              }}
                            />
                          )}
                          {manageRemoteInstallsDialogOpen && (
                            <ManageRemoteInstallsDialog
                              open={manageRemoteInstallsDialogOpen}
                              onClose={() => {
                                setManageRemoteInstallsDialogOpen(false);
                              }}
                            />
                          )}
                        </DndProvider>
                      </CheckboxSettingsProvider>
                    </SemanticSearchSettingsProvider>
                  </OutlineTocSettingsProvider>
                </WordCountSettingsProvider>
              </PomodoroSettingsProvider>
            </SpellcheckSettingsProvider>
          </PageWidthProvider>
        </FontSettingsProvider>
      </ThemeProvider>
    );
  }

  // Wait for panel sizes to load before rendering layout
  // This ensures defaultSize is set correctly on first mount
  if (!panelSizesLoaded) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box
          sx={{
            height: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {/* Brief loading state while panel sizes load from database */}
        </Box>
      </ThemeProvider>
    );
  }

  // Render full layout (with sidebars)
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {/* D-14: Skip navigation link — visible only on focus for keyboard users */}
      <Box
        component="a"
        href="#main-editor"
        sx={{
          position: 'absolute',
          top: 0,
          left: 0,
          zIndex: 9999,
          p: 1,
          backgroundColor: 'background.paper',
          color: 'text.primary',
          transform: 'translateY(-100%)',
          transition: 'transform 0.1s',
          '&:focus': {
            transform: 'translateY(0)',
          },
        }}
      >
        Skip to main content
      </Box>
      <LinkDisplayPreferenceProvider>
        <LinkDisplayPreferenceSync />
        <FontSettingsProvider>
          <PageWidthProvider>
            <SpellcheckSettingsProvider>
              <PomodoroSettingsProvider>
                <PomodoroNotificationBridge
                  soundRef={pomodoroSoundEnabledRef}
                  osNotifRef={pomodoroOsNotifEnabledRef}
                />
                <WordCountSettingsProvider>
                  <OutlineTocSettingsProvider>
                    <SemanticSearchSettingsProvider>
                      <CheckboxSettingsProvider>
                        <CheckboxSettingsSync />
                        <ProfileModeProvider>
                          <FeatureFlagsProvider>
                            <StorageDirectoryProvider>
                              <DndProvider backend={HTML5Backend}>
                                <NoteDragLayer />
                                <TaskDragLayer />
                                <SmartFolderItemDragLayer />
                                <ProjectItemDragLayer />
                                <Box
                                  data-testid="app-root"
                                  data-active-sd-id={activeSdId}
                                  sx={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    height: '100vh',
                                    overflow: 'hidden',
                                  }}
                                >
                                  <CloudSyncWarningBanner />
                                  <SdMigratedBanner />
                                  <SdLockBanner />
                                  <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
                                    <ThreePanelLayout
                                      leftPanel={
                                        <LeftSidebar
                                          onOpenSettings={() => {
                                            setSettingsOpen(true);
                                          }}
                                          activeSdId={activeSdId}
                                          onActiveSdChange={setActiveSdId}
                                          selectedFolderId={selectedFolderId}
                                          onFolderSelect={setSelectedFolderId}
                                          tagFilters={tagFilters}
                                          onTagSelect={handleTagSelect}
                                          onClearTagFilters={handleClearTagFilters}
                                          onSectionLayoutChange={handleLeftSidebarLayoutChange}
                                          {...(leftSidebarSizes
                                            ? { initialSectionSizes: leftSidebarSizes }
                                            : {})}
                                          onEditSmartFolder={(smartFolderId) => {
                                            setAdvancedSearchEditId(smartFolderId);
                                            setAdvancedSearchOpen(true);
                                          }}
                                        />
                                      }
                                      middlePanel={
                                        <NotesListPanel
                                          selectedNoteId={selectedNoteId}
                                          onNoteSelect={handleNoteSelect}
                                          onNoteCreated={setNewlyCreatedNoteId}
                                          activeSdId={activeSdId}
                                          activeSdName={activeSdName}
                                          selectedFolderId={selectedFolderId}
                                          tagFilters={tagFilters}
                                          exportTrigger={exportTrigger}
                                          onExportComplete={() => {
                                            setExportTrigger(null);
                                          }}
                                          selectedTaskId={selectedTaskId}
                                          onTaskSelect={handleTaskSelect}
                                          onOpenAdvancedSearch={() => {
                                            setAdvancedSearchEditId(null);
                                            setAdvancedSearchOpen(true);
                                          }}
                                        />
                                      }
                                      rightPanel={
                                        selectedTaskId ? (
                                          <TaskDetailPanel
                                            taskId={selectedTaskId}
                                            onTaskClick={handleTaskSelect}
                                            onNavigateToNote={handleNavigateToNote}
                                            showSearchPanel={searchPanelOpen}
                                            onSearchPanelClose={() => {
                                              setSearchPanelOpen(false);
                                            }}
                                            showHistoryPanel={historyPanelOpen}
                                            onHistoryPanelClose={() => {
                                              setHistoryPanelOpen(false);
                                            }}
                                            showBacklinksPanel={backlinksPanelOpen}
                                            onBacklinksPanelClose={() => {
                                              closeBacklinksPanel();
                                            }}
                                            canGoBack={canGoBack}
                                            canGoForward={canGoForward}
                                            onGoBack={goBack}
                                            onGoForward={goForward}
                                          />
                                        ) : (
                                          <EditorPanel
                                            selectedNoteId={selectedNoteId}
                                            isNewlyCreated={selectedNoteId === newlyCreatedNoteId}
                                            onNoteLoaded={handleNoteLoaded}
                                            showHistoryPanel={historyPanelOpen}
                                            onHistoryPanelClose={() => {
                                              setHistoryPanelOpen(false);
                                            }}
                                            showSearchPanel={searchPanelOpen}
                                            onSearchPanelClose={() => {
                                              setSearchPanelOpen(false);
                                            }}
                                            showCommentPanel={commentPanelOpen}
                                            onCommentPanelClose={() => {
                                              closeCommentPanel();
                                            }}
                                            showBacklinksPanel={backlinksPanelOpen}
                                            onBacklinksPanelClose={() => {
                                              closeBacklinksPanel();
                                            }}
                                            showAttachmentsPanel={attachmentsPanelOpen}
                                            onAttachmentsPanelClose={() => {
                                              closeAttachmentsPanel();
                                            }}
                                            onAttachmentsPanelToggle={() => {
                                              toggleAttachmentsPanel();
                                            }}
                                            noteTitle={selectedNoteTitle}
                                            noteFolderId={selectedNoteFolderId}
                                            noteSdId={selectedNoteSdId}
                                            onCommentAdded={() => {
                                              openCommentPanel();
                                            }}
                                            onNavigateToNote={handleNavigateToNote}
                                            {...(pendingHeadingId && { pendingHeadingId })}
                                            onTaskClick={handleTaskSelect}
                                            onOpenBibTeXSettings={() => {
                                              setSettingsInitialTab('BibTeX');
                                              setSettingsOpen(true);
                                            }}
                                            canGoBack={canGoBack}
                                            canGoForward={canGoForward}
                                            onGoBack={goBack}
                                            onGoForward={goForward}
                                          />
                                        )
                                      }
                                      onLayoutChange={handleLayoutChange}
                                      initialSizes={initialPanelSizes}
                                      leftPaneCollapsed={leftPaneCollapsed}
                                      editorSignal={selectedNoteId ?? selectedTaskId}
                                      middlePaneCollapsed={middlePaneCollapsed}
                                    />
                                  </Box>
                                  <BottomStatusbar>
                                    <PomodoroTimerDisplay
                                      phase={pomodoroTimer.phase}
                                      timerState={pomodoroTimer.timerState}
                                      secondsRemaining={pomodoroTimer.secondsRemaining}
                                      totalSeconds={pomodoroTimer.totalSeconds}
                                      liveWordCount={pomodoroTimer.liveWordCount}
                                      sdId={activeSdId ?? null}
                                      onStart={pomodoroTimer.start}
                                      onPause={pomodoroTimer.pause}
                                      onResume={pomodoroTimer.resume}
                                      onNextPhase={pomodoroTimer.nextPhase}
                                      onReset={pomodoroTimer.reset}
                                    />
                                    <WordCountDisplay
                                      noteId={selectedNoteId}
                                      sdId={selectedNoteSdId ?? null}
                                      folderId={selectedNoteFolderId ?? null}
                                      isProjectView={projectWindowMode}
                                    />
                                  </BottomStatusbar>
                                  <PomodoroTimerNotification
                                    open={pomodoroNotifOpen}
                                    phase={pomodoroCompletedPhase}
                                    wordsTyped={pomodoroCompletedWords}
                                    onClose={() => setPomodoroNotifOpen(false)}
                                  />
                                  <UpdateNotification />
                                  <WhatsNewDialog
                                    open={whatsNewOpen}
                                    entries={whatsNewEntries}
                                    onClose={() => {
                                      void handleWhatsNewClose();
                                    }}
                                  />
                                  <UpgradeRemoteInstallsPrompt
                                    open={upgradeRemoteInstallsPromptOpen}
                                    onClose={() => setUpgradeRemoteInstallsPromptOpen(false)}
                                  />
                                  {(() => {
                                    const currentTip = TIPS[didjaKnowTipIndex];
                                    return currentTip ? (
                                      <DidYouKnowDialog
                                        open={didjaKnowOpen}
                                        tip={currentTip}
                                        onClose={() => {
                                          void handleDidjaKnowClose();
                                        }}
                                        onDisable={() => {
                                          void handleDidjaKnowDisable();
                                        }}
                                        onNext={() => {
                                          void handleDidjaKnowNext();
                                        }}
                                      />
                                    ) : null;
                                  })()}
                                </Box>
                                {settingsOpen && (
                                  <SettingsDialog
                                    open={settingsOpen}
                                    onClose={() => {
                                      setSettingsOpen(false);
                                      setSettingsInitialTab(undefined);
                                      setAttachQueue((q) => q.slice(1));
                                    }}
                                    themePreset={themePreset.id}
                                    onOpenReferenceLibrary={() => {
                                      setSettingsOpen(false);
                                      setReferenceLibraryOpen(true);
                                    }}
                                    attachSuggestion={attachQueue[0] ?? null}
                                    {...(settingsInitialTab !== undefined
                                      ? { initialTab: settingsInitialTab }
                                      : {})}
                                  />
                                )}
                                {featureFlagsOpen && (
                                  <FeatureFlagsDialog
                                    open={featureFlagsOpen}
                                    onClose={() => {
                                      setFeatureFlagsOpen(false);
                                    }}
                                  />
                                )}
                                {cliDialogOpen && (
                                  <CliDialog
                                    open={cliDialogOpen}
                                    mode={cliDialogMode}
                                    onClose={() => {
                                      setCliDialogOpen(false);
                                    }}
                                  />
                                )}
                                {remoteCliInstallDialogOpen && (
                                  <RemoteCliInstallDialog
                                    open={remoteCliInstallDialogOpen}
                                    onClose={() => {
                                      setRemoteCliInstallDialogOpen(false);
                                    }}
                                  />
                                )}
                                {remoteHeadlessInstallDialogOpen && (
                                  <RemoteHeadlessInstallDialog
                                    open={remoteHeadlessInstallDialogOpen}
                                    onClose={() => {
                                      setRemoteHeadlessInstallDialogOpen(false);
                                    }}
                                  />
                                )}
                                {manageRemoteInstallsDialogOpen && (
                                  <ManageRemoteInstallsDialog
                                    open={manageRemoteInstallsDialogOpen}
                                    onClose={() => {
                                      setManageRemoteInstallsDialogOpen(false);
                                    }}
                                  />
                                )}
                                <WindowSwitcherHost />
                                <QuickSearchDialog
                                  open={quickSearchOpen}
                                  onClose={() => setQuickSearchOpen(false)}
                                  onSelectNote={handleQuickSearchSelectNote}
                                  onSelectTask={handleQuickSearchSelectTask}
                                  recentItems={recentItems}
                                  onAdvancedSearch={() => {
                                    setQuickSearchOpen(false);
                                    setAdvancedSearchEditId(null);
                                    setAdvancedSearchOpen(true);
                                  }}
                                />
                                <AdvancedSearchDialog
                                  open={advancedSearchOpen}
                                  onClose={() => {
                                    setAdvancedSearchOpen(false);
                                    setAdvancedSearchEditId(null);
                                  }}
                                  onSelectNote={handleQuickSearchSelectNote}
                                  onSelectTask={handleQuickSearchSelectTask}
                                  activeSdId={activeSdId}
                                  editSmartFolderId={advancedSearchEditId}
                                />
                                <SemanticIndexStatusDialog
                                  open={semanticIndexStatusOpen}
                                  onClose={() => setSemanticIndexStatusOpen(false)}
                                />
                                <ActivityLogModal
                                  open={activityLogOpen}
                                  onClose={() => setActivityLogOpen(false)}
                                />
                                <ReferenceLibraryDialog
                                  open={referenceLibraryOpen}
                                  onClose={() => setReferenceLibraryOpen(false)}
                                  sdId={activeSdId}
                                />
                                <ImportDialog
                                  open={importDialogOpen}
                                  {...(initialImportFilePath
                                    ? { initialFilePath: initialImportFilePath }
                                    : {})}
                                  onClose={() => {
                                    setImportDialogOpen(false);
                                    setInitialImportFilePath(null);
                                  }}
                                  onImportComplete={(result) => {
                                    console.log('[App] Import complete:', result);
                                    // Navigate to the imported content
                                    if (result.folderIds.length > 0) {
                                      const folderId = result.folderIds[0];
                                      if (folderId) {
                                        void window.electronAPI.appState.set(
                                          'selectedFolderId',
                                          folderId
                                        );
                                      }
                                    }
                                    if (result.noteIds.length > 0) {
                                      const noteId = result.noteIds[0];
                                      if (noteId) {
                                        setSelectedNoteId(noteId);
                                      }
                                    }
                                  }}
                                />
                                <CLIAuthDialog
                                  request={cliAuthRequest}
                                  onApprove={handleCLIAuthApprove}
                                  onDeny={handleCLIAuthDeny}
                                />
                                <SDInitProgressDialog
                                  open={sdInitProgress.open}
                                  step={sdInitProgress.step}
                                  total={sdInitProgress.total}
                                  message={sdInitProgress.message}
                                  {...(sdInitProgress.error ? { error: sdInitProgress.error } : {})}
                                  {...(sdInitProgress.itemCurrent != null
                                    ? { itemCurrent: sdInitProgress.itemCurrent }
                                    : {})}
                                  {...(sdInitProgress.itemTotal != null
                                    ? { itemTotal: sdInitProgress.itemTotal }
                                    : {})}
                                />
                                <ShutdownProgressDialog
                                  open={shutdownProgress.open}
                                  current={shutdownProgress.current}
                                  total={shutdownProgress.total}
                                />
                                <ReindexProgressDialog
                                  open={reindexProgress.open}
                                  current={reindexProgress.current}
                                  total={reindexProgress.total}
                                  {...(reindexProgress.error
                                    ? { error: reindexProgress.error }
                                    : {})}
                                />
                              </DndProvider>
                            </StorageDirectoryProvider>
                          </FeatureFlagsProvider>
                        </ProfileModeProvider>
                      </CheckboxSettingsProvider>
                    </SemanticSearchSettingsProvider>
                  </OutlineTocSettingsProvider>
                </WordCountSettingsProvider>
              </PomodoroSettingsProvider>
            </SpellcheckSettingsProvider>
          </PageWidthProvider>
        </FontSettingsProvider>
      </LinkDisplayPreferenceProvider>
    </ThemeProvider>
  );
}

export default App;
