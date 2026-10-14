/**
 * Note Sync Hook
 *
 * Handles note loading, unloading, and synchronization with the main process.
 * Manages Yjs document updates and IPC communication.
 */

import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { Editor } from '@tiptap/react';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Editor sync requires local Yjs doc
import * as Y from 'yjs';
import { clearNoteTitleCache, prefetchNoteTitles } from './extensions/InterNoteLink';
import type { UpdateOrigin } from '@shared/crdt';

/**
 * Options for the useNoteSync hook
 */
interface UseNoteSyncOptions {
  /** Whether the note is newly created (needs H1 formatting) */
  isNewlyCreated?: boolean;
  /** Whether the editor is read-only */
  readOnly?: boolean;
  /** Callback when note has finished loading */
  onNoteLoaded?: () => void;
  /**
   * Callback after a remote note:updated (CLI, other window, sync) has been applied to the
   * Y.Doc. TipTap's onUpdate is suppressed during that apply (see isApplyingRemoteUpdateRef),
   * so derived UI such as the outline TOC must refresh from here instead.
   */
  onRemoteUpdateApplied?: () => void;
}

/**
 * Refs that the hook needs access to (defined in parent component)
 */
export interface UseNoteSyncRefs {
  /** Ref to track if loading is in progress */
  isLoadingRef: MutableRefObject<boolean>;
  /** Ref to track the currently loaded note ID */
  loadedNoteIdRef: MutableRefObject<string | null>;
  /** Ref to the Yjs update handler (for temporary disabling during load) */
  updateHandlerRef: MutableRefObject<((update: Uint8Array, origin: UpdateOrigin) => void) | null>;
  /** Set of pending update hashes (to detect own updates bouncing back) */
  pendingUpdatesRef: MutableRefObject<Set<string>>;
  /** Timer ref for sync indicator */
  syncIndicatorTimerRef: MutableRefObject<NodeJS.Timeout | null>;
  /** Ref to track if a remote CRDT update is being applied (prevents spurious "Untitled" title saves) */
  isApplyingRemoteUpdateRef: MutableRefObject<boolean>;
}

/**
 * State from the parent component that the hook needs access to
 */
export interface UseNoteSyncState {
  /** Setter for isLoading state */
  setIsLoading: (loading: boolean) => void;
}

/**
 * Return value from the useNoteSync hook
 */
interface UseNoteSyncReturn {
  /** Whether to show the sync indicator */
  showSyncIndicator: boolean;
}

/**
 * Hook to handle note synchronization with the main process.
 *
 * Manages:
 * - Loading notes from main process
 * - Sending local updates to main process
 * - Receiving updates from other windows
 * - Showing sync indicator for external updates
 *
 * @param noteId - ID of the note to sync
 * @param editor - TipTap editor instance
 * @param yDoc - Yjs document for collaboration
 * @param refs - Refs from parent component
 * @param state - State from parent component (setIsLoading)
 * @param options - Configuration options
 * @returns Sync state (showSyncIndicator)
 */
export function useNoteSync(
  noteId: string | null,
  editor: Editor | null,
  yDoc: Y.Doc,
  refs: UseNoteSyncRefs,
  state: UseNoteSyncState,
  options: UseNoteSyncOptions = {}
): UseNoteSyncReturn {
  const { isNewlyCreated = false, readOnly = false, onNoteLoaded, onRemoteUpdateApplied } = options;

  // Use refs for values that should not trigger note unload/reload when they change.
  // isNewlyCreated transitions true→false after the initial H1 setup; including it in
  // effect deps would fire the cleanup (unloadNote) while the user is still editing.
  // onNoteLoaded is an inline function that would create a new reference on every render.
  const isNewlyCreatedRef = useRef(isNewlyCreated);
  isNewlyCreatedRef.current = isNewlyCreated;
  const onNoteLoadedRef = useRef(onNoteLoaded);
  onNoteLoadedRef.current = onNoteLoaded;
  const onRemoteUpdateAppliedRef = useRef(onRemoteUpdateApplied);
  onRemoteUpdateAppliedRef.current = onRemoteUpdateApplied;

  const {
    isLoadingRef,
    loadedNoteIdRef,
    updateHandlerRef,
    pendingUpdatesRef,
    syncIndicatorTimerRef,
  } = refs;
  const { setIsLoading } = state;

  const [showSyncIndicator, setShowSyncIndicator] = useState(false);

  // Set up Yjs update handler to send local changes to main process
  useEffect(() => {
    if (!editor || !noteId) {
      return;
    }

    const updateHandler = (update: Uint8Array, origin: UpdateOrigin) => {
      // Log for e2e tests that verify update handler is called
      console.log(
        `[useNoteSync] updateHandler called, origin=${String(origin)}, size=${update.length}`
      );

      // Ignore updates from loading or remote sources
      if (origin === 'load' || origin === 'remote') {
        console.log(`[useNoteSync] Ignoring update with origin=${String(origin)}`);
        return;
      }

      // IMPORTANT: We must NOT filter updates during loading!
      //
      // TipTap's Collaboration extension creates initialization structures when binding
      // to the Y.Doc. These structures use the renderer's clientID. If we filter them out,
      // subsequent user edits will reference these structures but main won't have them,
      // causing updates to go into Y.js's pending queue and never be integrated.
      //
      // Instead, we send ALL updates to main. Main will handle them correctly:
      // - Updates that don't change content won't modify timestamps
      // - Y.js is idempotent so duplicate updates are harmless
      if (isLoadingRef.current) {
        console.log(
          `[useNoteSync] Update during loading phase (size=${update.length}) - sending to main`
        );
        // Fall through to send the update - don't filter!
      }

      // Create a hash of the first 32 bytes to identify this update
      const updateHash = Array.from(update.slice(0, 32))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      pendingUpdatesRef.current.add(updateHash);

      // Clean up old hashes after a short delay (in case update never comes back)
      setTimeout(() => {
        pendingUpdatesRef.current.delete(updateHash);
      }, 5000);

      console.log(
        `[useNoteSync] Sending update to main process for note ${noteId}, size: ${update.length} bytes, skipTimestampUpdate: ${isLoadingRef.current}`
      );
      // Send update to main process for persistence and distribution to other windows
      // During loading, skip timestamp updates so TipTap initialization doesn't mark notes as modified
      window.electronAPI.note
        .applyUpdate(noteId, update, isLoadingRef.current)
        .catch((error: Error) => {
          console.error(`Failed to apply update for note ${noteId}:`, error);
        });
    };

    // Store reference to handler so we can temporarily disable it during loading
    updateHandlerRef.current = updateHandler;

    yDoc.on('update', updateHandler);

    return () => {
      yDoc.off('update', updateHandler);
      updateHandlerRef.current = null;
    };

    // isLoadingRef intentionally omitted: it's a ref (stable object), .current is always fresh
  }, [editor, yDoc, noteId, pendingUpdatesRef, updateHandlerRef]);

  // Handle note loading/unloading with IPC
  useEffect(() => {
    if (!noteId || !editor) {
      return;
    }

    let isActive = true;

    // Helper to set loading state (both ref and state)
    const setLoadingState = (loading: boolean) => {
      isLoadingRef.current = loading;
      setIsLoading(loading);
    };

    // Load note from main process
    const loadNote = async () => {
      // Skip if this note is already loaded (prevents redundant loads when
      // unrelated state changes trigger useEffect re-runs)
      if (loadedNoteIdRef.current === noteId) {
        console.log(`[useNoteSync] Note ${noteId} already loaded, skipping duplicate load`);
        // Even though we skip the full load, we still need to set up editor state
        // in case this is a remount with a fresh Y.Doc that needs the data
        if (yDoc.getXmlFragment('content').length === 0) {
          console.log(
            `[useNoteSync] Y.Doc is empty on remount, fetching state again for ${noteId}`
          );
          try {
            setLoadingState(true);
            const state = await window.electronAPI.note.getState(noteId);
            Y.applyUpdate(yDoc, state, 'load');
            console.log(`[useNoteSync] Reapplied state to fresh Y.Doc for ${noteId}`);
            editor.setEditable(!readOnly);
            setLoadingState(false);
            if (isNewlyCreatedRef.current) {
              editor.commands.setContent('');
              editor.commands.setHeading({ level: 1 });
              editor.commands.focus('start');
            }
            onNoteLoadedRef.current?.();
          } catch (error) {
            console.error(`Failed to reapply state for note ${noteId}:`, error);
            setLoadingState(false);
          }
        } else if (isNewlyCreatedRef.current) {
          // Y.Doc has content (e.g., from a previous mount in StrictMode).
          // Still need to set up H1 formatting, focus, and notify parent.
          editor.setEditable(!readOnly);
          setLoadingState(false);
          editor.commands.setContent('');
          editor.commands.setHeading({ level: 1 });
          editor.commands.focus('start');
          onNoteLoadedRef.current?.();
        }
        return;
      }

      try {
        setLoadingState(true);
        const t0 = performance.now();
        console.log(`[useNoteSync] Loading note ${noteId}`);

        // Clear the title cache and prefetch fresh titles in parallel with note loading.
        // This prevents "Loading..." flicker when links are rendered.
        clearNoteTitleCache();
        const prefetchPromise = prefetchNoteTitles();

        // Load note and get its CRDT state in a single IPC round trip.
        // Running in parallel with title prefetch saves additional time.
        const tLoadStart = performance.now();
        const [state] = await Promise.all([
          window.electronAPI.note.loadAndGetState(noteId),
          prefetchPromise,
        ]);
        console.log(
          `[useNoteSync] loadAndGetState() took ${(performance.now() - tLoadStart).toFixed(1)}ms, size: ${state.length} bytes`
        );

        // Apply the state to our local Yjs document with 'load' origin
        // This must happen even if component became inactive, since Y.Doc is shared
        // and subsequent mounts need the data to be present
        const tApplyStart = performance.now();
        Y.applyUpdate(yDoc, state, 'load');
        console.log(
          `[useNoteSync] Y.applyUpdate() took ${(performance.now() - tApplyStart).toFixed(1)}ms`
        );
        console.log(
          `[useNoteSync] total load time so far: ${(performance.now() - t0).toFixed(1)}ms (note ${noteId}`
        );

        // Mark note as loaded AFTER state is applied (not before)
        // This ensures subsequent mounts can trust that the note data is available
        loadedNoteIdRef.current = noteId;

        // If component became inactive during the async operations, skip editor setup
        // but still clear loading state to prevent stuck spinners
        if (!isActive) {
          console.log(
            `[useNoteSync] Component unmounted during load, skipping editor setup but state is applied`
          );
          setLoadingState(false);
          return;
        }

        // Check if this is a newly created note and set up initial formatting
        // Only apply H1 formatting to notes that were just created, not existing empty notes
        if (isNewlyCreatedRef.current) {
          console.log(`[useNoteSync] Setting up newly created note with H1 formatting`);

          // IMPORTANT: For new notes, clear loading flag BEFORE setContent/setHeading
          // so the structural updates are sent to main process. Without this, the
          // H1 heading structure is never persisted, and subsequent typing updates
          // won't reconstruct properly when the note is reloaded.
          editor.setEditable(!readOnly);
          setLoadingState(false);

          // For new notes, clear any default content and set H1 format
          console.log(`[useNoteSync] Calling setContent('')`);
          editor.commands.setContent('');
          console.log(`[useNoteSync] Calling setHeading`);
          editor.commands.setHeading({ level: 1 });
          console.log(`[useNoteSync] Finished setContent/setHeading`);

          // Focus editor at start (in the H1 heading) so user can type immediately.
          // Called directly here (not via a separate effect) to be resilient to
          // React StrictMode double-mount, which can cause the separate effect's
          // state-transition trigger to be missed.
          editor.commands.focus('start');
        } else {
          // For existing notes, clear loading AFTER setEditable to prevent
          // spurious updates from TipTap's Collaboration extension during initialization
          editor.setEditable(!readOnly);
          setLoadingState(false);
        }

        // NOTE: loadedNoteIdRef.current is already set at the start of loadNote()
        // to prevent concurrent loads - no need to set it again here
        console.log(`[useNoteSync] Called setEditable for note ${noteId}`);

        // Notify parent that note has been loaded
        onNoteLoadedRef.current?.();
      } catch (error) {
        console.error(`Failed to load note ${noteId}:`, error);
        // Reset the ref so load can be retried
        loadedNoteIdRef.current = null;
        setLoadingState(false);
        editor.setEditable(!readOnly);
      }
    };

    void loadNote();

    // Set up listener for updates from other windows in same process
    const handleNoteUpdate = (updatedNoteId: string, update: Uint8Array) => {
      if (updatedNoteId !== noteId) {
        return;
      }

      // Check if this is our own update bouncing back
      const updateHash = Array.from(update.slice(0, 32))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      if (pendingUpdatesRef.current.has(updateHash)) {
        // This is our own update bouncing back - ignore it
        pendingUpdatesRef.current.delete(updateHash);
        return;
      }

      // Apply update from other window to our local Y.Doc with 'remote' origin
      // This will automatically update the editor via the Collaboration extension.
      // Guard isApplyingRemoteUpdateRef so TipTap's onUpdate skips title extraction
      // while the Y.Doc state is being patched (editor.state may be transiently empty).
      refs.isApplyingRemoteUpdateRef.current = true;
      try {
        Y.applyUpdate(yDoc, update, 'remote');
      } finally {
        refs.isApplyingRemoteUpdateRef.current = false;
      }
      // onUpdate was skipped while applying, so let the parent refresh derived state
      // (e.g. outline headings) now that the editor reflects the final content.
      onRemoteUpdateAppliedRef.current?.();
    };

    const cleanupNoteUpdate = window.electronAPI.note.onUpdated(handleNoteUpdate);

    // Set up listener for updates from other instances (via activity sync)
    // Note: We don't need to do anything here - the main process will broadcast
    // note:updated events when it loads updates from disk, which handleNoteUpdate
    // will receive and process normally.
    const handleExternalUpdate = (data: { operation: string; noteIds: string[] }) => {
      console.log(
        `[useNoteSync] onExternalUpdate received:`,
        data.operation,
        data.noteIds,
        `this note: ${noteId}, included: ${data.noteIds.includes(noteId)}`
      );

      if (data.noteIds.includes(noteId)) {
        // Just show sync indicator - updates will come via note:updated
        if (syncIndicatorTimerRef.current) {
          clearTimeout(syncIndicatorTimerRef.current);
        }
        setShowSyncIndicator(true);
        syncIndicatorTimerRef.current = setTimeout(() => {
          setShowSyncIndicator(false);
        }, 2000);
      }
    };

    const cleanupExternalUpdate = window.electronAPI.note.onExternalUpdate(handleExternalUpdate);

    return () => {
      isActive = false;
      cleanupNoteUpdate();
      cleanupExternalUpdate();
      // Clean up sync indicator timer
      if (syncIndicatorTimerRef.current) {
        clearTimeout(syncIndicatorTimerRef.current);
      }
      // NOTE: We intentionally do NOT reset loadedNoteIdRef here.
      // The ref prevents duplicate loads when the effect re-runs due to
      // dependency changes (like isNewlyCreated). Since TipTapEditor uses
      // key={noteId}, a new component with fresh refs is created when noteId
      // changes, so the ref automatically starts as null for new notes.
      // Tell main process we're done with this note
      void window.electronAPI.note.unload(noteId);
    };

    // isNewlyCreated and onNoteLoaded are intentionally omitted: both are accessed via
    // refs (isNewlyCreatedRef, onNoteLoadedRef) so they never trigger the cleanup.
    // Including isNewlyCreated would fire unloadNote when it transitions true→false,
    // leaving the note unloaded in crdtManager while the user continues editing.
  }, [
    noteId,
    editor,
    yDoc,
    readOnly,
    isLoadingRef,
    loadedNoteIdRef,
    pendingUpdatesRef,
    syncIndicatorTimerRef,
    setIsLoading,
  ]);

  return { showSyncIndicator };
}
