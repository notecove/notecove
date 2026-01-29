/**
 * Note Sync Hook
 *
 * Handles note loading, unloading, and synchronization with the main process.
 * Manages Yjs document updates and IPC communication.
 */

import { useEffect, useState, type MutableRefObject } from 'react';
import type { Editor } from '@tiptap/react';
import * as Y from 'yjs';
import { clearNoteTitleCache, prefetchNoteTitles } from './extensions/InterNoteLink';

/**
 * Options for the useNoteSync hook
 */
export interface UseNoteSyncOptions {
  /** Whether the note is newly created (needs H1 formatting) */
  isNewlyCreated?: boolean;
  /** Whether the editor is read-only */
  readOnly?: boolean;
  /** Callback when note has finished loading */
  onNoteLoaded?: () => void;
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
  updateHandlerRef: MutableRefObject<((update: Uint8Array, origin: unknown) => void) | null>;
  /** Set of pending update hashes (to detect own updates bouncing back) */
  pendingUpdatesRef: MutableRefObject<Set<string>>;
  /** Timer ref for sync indicator */
  syncIndicatorTimerRef: MutableRefObject<NodeJS.Timeout | null>;
  /** Whether to focus after loading completes */
  shouldFocusAfterLoadRef: MutableRefObject<boolean>;
  /** Whether focus has been attempted */
  focusAttemptedRef: MutableRefObject<boolean>;
}

/**
 * State from the parent component that the hook needs access to
 */
export interface UseNoteSyncState {
  /** Current loading state (owned by parent for useEditor) */
  isLoading: boolean;
  /** Setter for isLoading state */
  setIsLoading: (loading: boolean) => void;
}

/**
 * Return value from the useNoteSync hook
 */
export interface UseNoteSyncReturn {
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
 * @param state - State from parent component (isLoading, setIsLoading)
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
  const { isNewlyCreated = false, readOnly = false, onNoteLoaded } = options;
  const {
    isLoadingRef,
    loadedNoteIdRef,
    updateHandlerRef,
    pendingUpdatesRef,
    syncIndicatorTimerRef,
    shouldFocusAfterLoadRef,
    focusAttemptedRef,
  } = refs;
  const { isLoading, setIsLoading } = state;

  const [showSyncIndicator, setShowSyncIndicator] = useState(false);

  // Set up Yjs update handler to send local changes to main process
  useEffect(() => {
    if (!editor || !noteId) {
      return;
    }

    const updateHandler = (update: Uint8Array, origin: unknown) => {
      // Log for e2e tests that verify update handler is called
      console.log(
        `[useNoteSync] updateHandler called, origin=${String(origin)}, size=${update.length}`
      );

      // Ignore updates from loading or remote sources
      if (origin === 'load' || origin === 'remote') {
        console.log(`[useNoteSync] Ignoring update with origin=${String(origin)}`);
        return;
      }

      // Ignore updates during the loading phase to prevent spurious updates.
      //
      // TipTap's Collaboration extension may generate initialization updates when binding
      // to the Y.Doc, even though the content hasn't changed. These updates would otherwise:
      // 1. Write to the CRDT log (unnecessary disk writes)
      // 2. Update the modified timestamp (misleading to users)
      //
      // This filter is safe because:
      // - Yjs handles unknown clientIDs automatically when Y.applyUpdate() is called
      // - There's no need to "pre-register" renderer's clientID with main
      // - Once loading completes and user types, their edits will be sent normally
      //
      // See: plans/yjs-client-doc-id-architecture/GAP-ANALYSIS.md
      if (isLoadingRef.current) {
        console.log(
          `[useNoteSync] Ignoring update during loading (origin=${String(origin)}, size=${update.length})`
        );
        return;
      }

      // DEBUG: Log yDoc content when sending update
      const content = yDoc.getXmlFragment('content');
      let contentPreview = '';
      try {
        content.forEach((item) => {
          if (item instanceof Y.XmlText) {
            contentPreview += item.toString();
          } else if (item instanceof Y.XmlElement) {
            const extractText = (el: Y.XmlElement | Y.XmlText): string => {
              if (el instanceof Y.XmlText) return el.toString();
              let text = '';
              el.forEach((child: unknown) => {
                text += extractText(child as Y.XmlElement | Y.XmlText);
              });
              return text;
            };
            contentPreview += extractText(item);
          }
        });
      } catch (e) {
        contentPreview = `[error: ${String(e)}]`;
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
        `[useNoteSync] Sending update to main process for note ${noteId}, size: ${update.length} bytes, hash: ${updateHash.substring(0, 16)}..., content: "${contentPreview.substring(0, 50)}"`
      );
      // Send update to main process for persistence and distribution to other windows
      window.electronAPI.note.applyUpdate(noteId, update).catch((error: Error) => {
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
            onNoteLoaded?.();
          } catch (error) {
            console.error(`Failed to reapply state for note ${noteId}:`, error);
            setLoadingState(false);
          }
        }
        return;
      }

      try {
        setLoadingState(true);
        console.log(`[useNoteSync] Loading note ${noteId}`);

        // Clear the title cache and prefetch fresh titles in parallel with note loading
        // This prevents "Loading..." flicker when links are rendered
        clearNoteTitleCache();
        const prefetchPromise = prefetchNoteTitles();

        // Tell main process to load this note (in parallel with title prefetch)
        await window.electronAPI.note.load(noteId);

        // Wait for prefetch to complete before rendering content
        await prefetchPromise;

        // Get the current state from main process
        const state = await window.electronAPI.note.getState(noteId);
        console.log(`[useNoteSync] Got state from main process, size: ${state.length} bytes`);

        // Apply the state to our local Yjs document with 'load' origin
        // This must happen even if component became inactive, since Y.Doc is shared
        // and subsequent mounts need the data to be present
        Y.applyUpdate(yDoc, state, 'load');
        console.log(`[useNoteSync] Applied state to Y.Doc for note ${noteId}`);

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
        if (isNewlyCreated) {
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

          // Mark that we should focus after loading completes
          // Using ref because isNewlyCreated will be cleared by onNoteLoaded
          shouldFocusAfterLoadRef.current = true;
          focusAttemptedRef.current = false; // Reset so we can attempt focus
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
        onNoteLoaded?.();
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
      // This will automatically update the editor via the Collaboration extension
      Y.applyUpdate(yDoc, update, 'remote');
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
  }, [
    noteId,
    editor,
    yDoc,
    isNewlyCreated,
    onNoteLoaded,
    readOnly,
    isLoadingRef,
    loadedNoteIdRef,
    pendingUpdatesRef,
    syncIndicatorTimerRef,
    shouldFocusAfterLoadRef,
    focusAttemptedRef,
    setIsLoading,
  ]);

  // Focus editor after loading completes for newly created notes
  // This is separate from the loading effect because isNewlyCreated changes
  // during loading (cleared by onNoteLoaded), causing the loading effect to re-run.
  // Using refs ensures we capture the "should focus" intent before it's cleared,
  // and only attempt focus once per new note.
  useEffect(() => {
    if (!isLoading && editor && shouldFocusAfterLoadRef.current && !focusAttemptedRef.current) {
      focusAttemptedRef.current = true;

      // Delay focus to ensure React has finished rendering
      // Use TipTap's focus command which properly handles NodeViews
      // Focus at 'start' to put cursor in the title heading
      setTimeout(() => {
        editor.commands.focus('start');
        shouldFocusAfterLoadRef.current = false;
      }, 100);
    }
  }, [isLoading, editor, shouldFocusAfterLoadRef, focusAttemptedRef]);

  return { showSyncIndicator };
}
