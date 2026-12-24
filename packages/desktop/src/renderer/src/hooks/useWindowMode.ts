/**
 * Hook for window mode detection.
 *
 * Parses URL parameters on mount to determine the window type
 * (minimal, sync status, note info, storage inspector, SD picker,
 * about, print preview, project) and exposes the mode flags plus
 * associated data (target note IDs, SD details, etc.).
 */

import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import type { WindowConfig } from '../../../preload/api/window-api';

/**
 * Parse a URL parameter from both search and hash (for file:// protocol).
 */
function getUrlParam(name: string): string | null {
  const searchParams = new URLSearchParams(window.location.search);
  const value = searchParams.get(name);
  if (value) return value;
  if (window.location.hash) {
    const hashParams = new URLSearchParams(window.location.hash.substring(1));
    return hashParams.get(name);
  }
  return null;
}

/**
 * Module-level constants computed at load time to avoid race conditions.
 */
const INITIAL_PROJECT_WINDOW_ID = getUrlParam('projectWindow');
export const IS_PROJECT_WINDOW = !!INITIAL_PROJECT_WINDOW_ID;
export const IS_MINIMAL_WINDOW = getUrlParam('minimal') === 'true';
/** True when this window was pre-warmed by the pool and hasn't received window:configure yet. */
export const IS_POOLED_WINDOW = getUrlParam('pooled') === 'true';
const INITIAL_NOTE_ID_FROM_URL = getUrlParam('noteId');
const INITIAL_TASK_ID_FROM_URL = getUrlParam('taskId');
const INITIAL_HEADING_ID_FROM_URL = getUrlParam('headingId');
const INITIAL_FOLDER_ID_FROM_URL = getUrlParam('folderId');

interface WindowModeState {
  // True for pool windows that haven't yet received window:configure — render nothing
  isPooledPendingConfigure: boolean;
  // Minimal mode (linked note windows)
  minimalMode: boolean;
  setMinimalMode: (v: boolean) => void;
  // Sync status standalone window
  syncStatusMode: boolean;
  // Note info standalone window
  noteInfoMode: boolean;
  noteInfoTargetNoteId: string | null;
  // Storage inspector standalone window
  storageInspectorMode: boolean;
  storageInspectorSdId: string | null;
  storageInspectorSdPath: string | null;
  storageInspectorSdName: string | null;
  // SD picker standalone window
  sdPickerMode: boolean;
  // About standalone window
  aboutMode: boolean;
  // Print preview standalone window
  printPreviewMode: boolean;
  printPreviewNoteId: string | null;
  printPreviewTaskId: string | null;
  // Presentation mode window
  presentationMode: boolean;
  presentationNoteId: string | null;
  // Speaker notes window
  speakerNotesMode: boolean;
  speakerNotesNoteId: string | null;
  // Project standalone window
  projectWindowMode: boolean;
  projectWindowId: string | null;
  // Sync Nearby standalone window
  nearbySyncMode: boolean;
  // Attachments Browser standalone window
  attachmentsBrowserMode: boolean;
  // URL-parsed initial values for main window
  initialNoteId: string | null;
  initialHeadingId: string | null;
  initialFolderId: string | null;
  initialTaskId: string | null;
}

export function useWindowMode(): WindowModeState {
  // For pool windows, stay blank until window:configure is received
  const [configureReceived, setConfigureReceived] = useState(!IS_POOLED_WINDOW);
  const [minimalMode, setMinimalMode] = useState(IS_MINIMAL_WINDOW);
  const [syncStatusMode, setSyncStatusMode] = useState(false);
  const [noteInfoMode, setNoteInfoMode] = useState(false);
  const [noteInfoTargetNoteId, setNoteInfoTargetNoteId] = useState<string | null>(null);
  const [storageInspectorMode, setStorageInspectorMode] = useState(false);
  const [storageInspectorSdId, setStorageInspectorSdId] = useState<string | null>(null);
  const [storageInspectorSdPath, setStorageInspectorSdPath] = useState<string | null>(null);
  const [storageInspectorSdName, setStorageInspectorSdName] = useState<string | null>(null);
  const [sdPickerMode, setSdPickerMode] = useState(false);
  const [attachmentsBrowserMode, setAttachmentsBrowserMode] = useState(false);
  const [aboutMode, setAboutMode] = useState(false);
  const [printPreviewMode, setPrintPreviewMode] = useState(false);
  const [printPreviewNoteId, setPrintPreviewNoteId] = useState<string | null>(null);
  const [printPreviewTaskId, setPrintPreviewTaskId] = useState<string | null>(null);
  const [presentationMode, setPresentationMode] = useState(false);
  const [presentationNoteId, setPresentationNoteId] = useState<string | null>(null);
  const [speakerNotesMode, setSpeakerNotesMode] = useState(false);
  const [speakerNotesNoteId, setSpeakerNotesNoteId] = useState<string | null>(null);
  const [projectWindowMode, setProjectWindowMode] = useState(IS_PROJECT_WINDOW);
  const [projectWindowId, setProjectWindowId] = useState<string | null>(INITIAL_PROJECT_WINDOW_ID);
  const [nearbySyncMode, setNearbySyncMode] = useState(false);

  // Values parsed from URL for the main window to consume.
  // Initialized synchronously from module-level constants to avoid a flash on first render.
  const [initialNoteId, setInitialNoteId] = useState<string | null>(INITIAL_NOTE_ID_FROM_URL);
  const [initialHeadingId, setInitialHeadingId] = useState<string | null>(
    INITIAL_HEADING_ID_FROM_URL
  );
  const [initialFolderId, setInitialFolderId] = useState<string | null>(INITIAL_FOLDER_ID_FROM_URL);
  const [initialTaskId, setInitialTaskId] = useState<string | null>(INITIAL_TASK_ID_FROM_URL);

  // Ref to hold the ack function from window:configure — fired via useLayoutEffect
  // so the main process only shows the window after React has committed to the DOM.
  const pendingAckRef = useRef<(() => void) | null>(null);
  const [ackPending, setAckPending] = useState(false);

  // Listen for window:configure IPC from main (sent when a pool window is claimed).
  // This overrides URL params for pool windows (which have no URL params).
  useEffect(() => {
    const cleanup = window.electronAPI.window.onWindowConfigure(
      (config: WindowConfig, ack: () => void) => {
        console.log('[App] Received window:configure IPC', config);
        if (config.windowId) {
          // windowId is applied via URL param at pool-window load time; no state needed here
        }
        // initialNoteId/initialTaskId are mutually exclusive (gh#104): without
        // clearing the opposite id, a pooled window reconfigured from note->task
        // or task->note would retain the previous selection alongside the new one.
        if (config.noteId) {
          setInitialNoteId(config.noteId);
          setInitialTaskId(null);
          if (config.headingId) setInitialHeadingId(config.headingId);
        }
        if (config.taskId) {
          setInitialTaskId(config.taskId);
          setInitialNoteId(null);
        }
        if (config.folderId) setInitialFolderId(config.folderId);
        if (config.minimal) setMinimalMode(true);
        if (config.syncStatus) setSyncStatusMode(true);
        if (config.noteInfo && config.targetNoteId) {
          setNoteInfoMode(true);
          setNoteInfoTargetNoteId(config.targetNoteId);
        }
        if (config.storageInspector && config.sdId && config.sdPath && config.sdName) {
          setStorageInspectorMode(true);
          setStorageInspectorSdId(config.sdId);
          setStorageInspectorSdPath(config.sdPath);
          setStorageInspectorSdName(config.sdName);
        }
        if (config.sdPicker) setSdPickerMode(true);
        if (config.attachmentsBrowser) setAttachmentsBrowserMode(true);
        if (config.about) setAboutMode(true);
        // printPreviewNoteId/printPreviewTaskId are mutually exclusive (gh#104):
        // a pooled window reconfigured from note->task or task->note must not
        // retain the previous target, or Print would show stale content.
        if (config.printPreview && config.noteId) {
          setPrintPreviewMode(true);
          setPrintPreviewNoteId(config.noteId);
          setPrintPreviewTaskId(null);
        }
        if (config.printPreview && config.taskId) {
          setPrintPreviewMode(true);
          setPrintPreviewTaskId(config.taskId);
          setPrintPreviewNoteId(null);
        }
        if (config.presentation && config.noteId) {
          setPresentationMode(true);
          setPresentationNoteId(config.noteId);
        }
        if (config.speakerNotes && config.noteId) {
          setSpeakerNotesMode(true);
          setSpeakerNotesNoteId(config.noteId);
        }
        if (config.nearbySync) setNearbySyncMode(true);
        if (config.projectWindow) {
          setProjectWindowMode(true);
          setProjectWindowId(config.projectWindow);
        }
        // Mark configure as received so the pooled-blank-screen is lifted
        setConfigureReceived(true);
        // Store ack to be called after React commits this render to the DOM
        pendingAckRef.current = ack;
        setAckPending(true);
      }
    );
    return cleanup;
  }, []);

  // Fire the ack after React has committed the window:configure state to the DOM.
  // useLayoutEffect runs synchronously after DOM mutations but before the browser
  // paints, so the main process receives the ack only when the correct layout is ready.
  useLayoutEffect(() => {
    if (ackPending && pendingAckRef.current) {
      pendingAckRef.current();
      pendingAckRef.current = null;
      setAckPending(false);
    }
  }, [ackPending]);

  // Parse URL parameters on mount
  useEffect(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      let noteIdParam = searchParams.get('noteId');
      let headingIdParam = searchParams.get('headingId');
      let taskIdParam = searchParams.get('taskId');
      let folderIdParam = searchParams.get('folderId');
      let minimalParam = searchParams.get('minimal');
      let syncStatusParam = searchParams.get('syncStatus');
      let noteInfoParam = searchParams.get('noteInfo');
      let targetNoteIdParam = searchParams.get('targetNoteId');
      let storageInspectorParam = searchParams.get('storageInspector');
      let sdIdParam = searchParams.get('sdId');
      let sdPathParam = searchParams.get('sdPath');
      let sdNameParam = searchParams.get('sdName');

      let sdPickerParam = searchParams.get('sdPicker');
      let aboutParam = searchParams.get('about');
      let printPreviewParam = searchParams.get('printPreview');
      let presentationParam = searchParams.get('presentation');
      let speakerNotesParam = searchParams.get('speakerNotes');
      let projectWindowParam = searchParams.get('projectWindow');
      let nearbySyncParam = searchParams.get('nearbySync');
      let attachmentsBrowserParam = searchParams.get('attachmentsBrowser');

      // If not in search, try hash (for file:// protocol)
      if (
        !noteIdParam &&
        !minimalParam &&
        !syncStatusParam &&
        !noteInfoParam &&
        !storageInspectorParam &&
        !sdPickerParam &&
        !aboutParam &&
        !printPreviewParam &&
        !projectWindowParam &&
        !nearbySyncParam &&
        !attachmentsBrowserParam &&
        window.location.hash
      ) {
        const hashParams = new URLSearchParams(window.location.hash.substring(1));
        noteIdParam = hashParams.get('noteId');
        headingIdParam = hashParams.get('headingId');
        taskIdParam = hashParams.get('taskId');
        folderIdParam = hashParams.get('folderId');
        minimalParam = hashParams.get('minimal');
        syncStatusParam = hashParams.get('syncStatus');
        noteInfoParam = hashParams.get('noteInfo');
        targetNoteIdParam = hashParams.get('targetNoteId');
        storageInspectorParam = hashParams.get('storageInspector');
        sdIdParam = hashParams.get('sdId');
        sdPathParam = hashParams.get('sdPath');
        sdNameParam = hashParams.get('sdName');
        sdPickerParam = hashParams.get('sdPicker');
        aboutParam = hashParams.get('about');
        printPreviewParam = hashParams.get('printPreview');
        presentationParam = hashParams.get('presentation');
        speakerNotesParam = hashParams.get('speakerNotes');
        projectWindowParam = hashParams.get('projectWindow');
        nearbySyncParam = hashParams.get('nearbySync');
        attachmentsBrowserParam = hashParams.get('attachmentsBrowser');
      }

      if (noteIdParam) {
        console.log(
          '[App] Opening note from URL parameter:',
          noteIdParam,
          'heading:',
          headingIdParam
        );
        setInitialNoteId(noteIdParam);
        if (headingIdParam) {
          setInitialHeadingId(headingIdParam);
        }
      }

      if (taskIdParam) {
        console.log('[App] Opening task from URL parameter:', taskIdParam);
        setInitialTaskId(taskIdParam);
      }

      if (folderIdParam) {
        console.log('[App] Navigating to folder from URL parameter:', folderIdParam);
        setInitialFolderId(folderIdParam);
      }

      if (minimalParam === 'true') {
        console.log('[App] Enabling minimal mode from URL parameter');
        setMinimalMode(true);
      }

      if (syncStatusParam === 'true') {
        console.log('[App] Enabling sync status mode from URL parameter');
        setSyncStatusMode(true);
      }

      if (noteInfoParam === 'true' && targetNoteIdParam) {
        console.log('[App] Enabling note info mode from URL parameter, noteId:', targetNoteIdParam);
        setNoteInfoMode(true);
        setNoteInfoTargetNoteId(targetNoteIdParam);
      }

      if (storageInspectorParam === 'true' && sdIdParam && sdPathParam && sdNameParam) {
        console.log('[App] Enabling storage inspector mode from URL parameter, sdId:', sdIdParam);
        setStorageInspectorMode(true);
        setStorageInspectorSdId(sdIdParam);
        setStorageInspectorSdPath(sdPathParam);
        setStorageInspectorSdName(sdNameParam);
      }

      if (sdPickerParam === 'true') {
        console.log('[App] Enabling SD picker mode from URL parameter');
        setSdPickerMode(true);
      }

      if (aboutParam === 'true') {
        console.log('[App] Enabling about mode from URL parameter');
        setAboutMode(true);
      }

      // printPreviewNoteId/printPreviewTaskId are mutually exclusive (gh#104):
      // clear the opposite id here too, mirroring the window:configure branches
      // above, so a note/task id lingering in the URL can't leak into the wrong mode.
      if (printPreviewParam === 'true' && noteIdParam) {
        console.log('[App] Enabling print preview mode from URL parameter, noteId:', noteIdParam);
        setPrintPreviewMode(true);
        setPrintPreviewNoteId(noteIdParam);
        setPrintPreviewTaskId(null);
      }

      if (printPreviewParam === 'true' && taskIdParam) {
        console.log('[App] Enabling print preview mode from URL parameter, taskId:', taskIdParam);
        setPrintPreviewMode(true);
        setPrintPreviewTaskId(taskIdParam);
        setPrintPreviewNoteId(null);
      }

      if (presentationParam === 'true' && noteIdParam) {
        console.log('[App] Enabling presentation mode from URL parameter, noteId:', noteIdParam);
        setPresentationMode(true);
        setPresentationNoteId(noteIdParam);
      }

      if (speakerNotesParam === 'true' && noteIdParam) {
        console.log('[App] Enabling speaker notes mode from URL parameter, noteId:', noteIdParam);
        setSpeakerNotesMode(true);
        setSpeakerNotesNoteId(noteIdParam);
      }

      if (projectWindowParam) {
        console.log(
          '[App] Enabling project window mode from URL parameter, projectId:',
          projectWindowParam
        );
        setProjectWindowMode(true);
        setProjectWindowId(projectWindowParam);
      }

      if (attachmentsBrowserParam === 'true') {
        setAttachmentsBrowserMode(true);
      }

      if (nearbySyncParam === 'true') {
        console.log('[App] Enabling nearby sync mode from URL parameter');
        setNearbySyncMode(true);
      }
    } catch (error: unknown) {
      console.error(
        '[App] Error parsing URL parameters:',
        error instanceof Error ? error.message : String(error)
      );
    }
  }, []);

  return {
    isPooledPendingConfigure: IS_POOLED_WINDOW && !configureReceived,
    minimalMode,
    setMinimalMode,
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
  };
}
