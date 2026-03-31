/**
 * Editor Comments Hook
 *
 * Handles comment interactions: click handling, adding comments, keyboard shortcuts,
 * and comment count tracking.
 */

import { useEffect, useRef, useState, useCallback } from 'react';
import type { Editor } from '@tiptap/react';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- comment anchors need Yjs types
import * as Y from 'yjs';
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from '@tiptap/y-tiptap';
import { encodeRelativeAnchor, encodeLegacyAnchor } from '../../utils/comment-anchors';

/**
 * User profile for comment authorship
 */
interface UserProfile {
  profileId: string;
  username: string;
  handle: string;
}

/**
 * State for the overlap comment popover (shown when multiple comments overlap)
 */
interface OverlapPopoverState {
  anchorEl: HTMLElement;
  threadIds: string[];
}

/**
 * Callbacks for comment interactions
 */
export interface CommentCallbacks {
  /** Called when a comment mark is clicked */
  onCommentClick?: (threadId: string) => void;
  /** Called when a new comment is added */
  onAddComment?: (selection: { from: number; to: number; text: string; threadId: string }) => void;
  /** Called when the editor body is clicked but NOT on a comment highlight */
  onEditorBodyClick?: () => void;
}

/**
 * Return value from the useEditorComments hook
 */
interface UseEditorCommentsReturn {
  /** Number of open (unresolved) comment threads */
  openCommentCount: number;
  /** State for the overlap popover (when multiple comments overlap) */
  overlapPopover: OverlapPopoverState | null;
  /** Close the overlap popover */
  closeOverlapPopover: () => void;
  /** Handler for the comment toolbar button */
  handleCommentButtonClick: () => void;
}

/**
 * Hook to handle comment interactions in the editor.
 *
 * Manages:
 * - Click handling for comment highlights (with overlap detection)
 * - Adding comments on selection
 * - Keyboard shortcut (Cmd+Alt+M / Ctrl+Alt+M)
 * - Comment count tracking for toolbar badge
 *
 * @param noteId - ID of the current note
 * @param editor - TipTap editor instance
 * @param yDoc - Yjs document backing the editor (used for anchor resolution)
 * @param userProfile - User profile for comment authorship
 * @param callbacks - Callbacks for comment interactions
 * @returns Comment state and handlers
 */
export function useEditorComments(
  noteId: string | null,
  editor: Editor | null,
  yDoc: Y.Doc | null,
  userProfile: UserProfile | null,
  callbacks: CommentCallbacks
): UseEditorCommentsReturn {
  const { onCommentClick, onAddComment, onEditorBodyClick } = callbacks;

  // State for comment count (toolbar badge)
  const [openCommentCount, setOpenCommentCount] = useState(0);

  // Resolved thread IDs — used to apply/remove .comment-resolved class on editor marks
  const resolvedThreadIdsRef = useRef<Set<string>>(new Set());

  // State for overlap popover (when multiple comments overlap)
  const [overlapPopover, setOverlapPopover] = useState<OverlapPopoverState | null>(null);

  // Close the overlap popover
  const closeOverlapPopover = useCallback(() => {
    setOverlapPopover(null);
  }, []);

  // Create a comment on the current selection
  // This function is used by both the keyboard shortcut and toolbar button
  const handleAddCommentOnSelection = useCallback(async () => {
    if (!editor || !noteId || !userProfile) return;

    // Get current selection
    const { from, to, empty } = editor.state.selection;

    if (empty) {
      console.log('[useEditorComments] Cannot add comment: no selection');
      return;
    }

    // Get selected text
    const text = editor.state.doc.textBetween(from, to, ' ');
    console.log('[useEditorComments] Adding comment for selection:', { from, to, text });

    try {
      // Encode positions as Yjs RelativePosition so anchors survive text edits.
      // Falls back to legacy integer encoding if the sync plugin state isn't available.
      let anchorStart: Uint8Array;
      let anchorEnd: Uint8Array;

      const syncState = ySyncPluginKey.getState(editor.state);
      const binding = syncState?.binding;
      if (binding) {
        const yXmlFragment = binding.type as Y.XmlFragment;
        const mapping = binding.mapping;
        const relStart = absolutePositionToRelativePosition(from, yXmlFragment, mapping);
        const relEnd = absolutePositionToRelativePosition(to, yXmlFragment, mapping);
        anchorStart = encodeRelativeAnchor(relStart);
        anchorEnd = encodeRelativeAnchor(relEnd);
      } else {
        // Fallback: legacy integer encoding
        console.warn('[useEditorComments] Y.js sync plugin not available, using legacy anchor');
        anchorStart = encodeLegacyAnchor(from);
        anchorEnd = encodeLegacyAnchor(to);
      }

      // Create the comment thread via IPC
      const result = await window.electronAPI.comment.addThread(noteId, {
        noteId,
        anchorStart,
        anchorEnd,
        authorId: userProfile.profileId,
        authorName: userProfile.username || 'Anonymous',
        authorHandle: userProfile.handle || '@anonymous',
        content: '', // Empty content - user will fill in via panel
        originalText: text,
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      });

      if (!result.success || !result.threadId) {
        console.error('[useEditorComments] Failed to create comment thread:', result.error);
        return;
      }

      console.log('[useEditorComments] Comment thread created:', result.threadId);

      // Apply the comment mark to the selection
      editor.chain().focus().setTextSelection({ from, to }).setCommentMark(result.threadId).run();

      console.log('[useEditorComments] Comment mark applied');

      // Notify parent about the new comment (to open panel, select thread, etc.)
      onAddComment?.({ from, to, text, threadId: result.threadId });
    } catch (err) {
      console.error('[useEditorComments] Failed to create comment thread:', err);
    }
  }, [editor, noteId, onAddComment, userProfile]);

  // Handler for the comment toolbar button
  const handleCommentButtonClick = useCallback(() => {
    void handleAddCommentOnSelection();
  }, [handleAddCommentOnSelection]);

  // Click handler for comment highlights
  // When a comment mark is clicked, check for overlapping comments and show popover if multiple
  useEffect(() => {
    if (!editor || (!onCommentClick && !onEditorBodyClick)) return;

    const handleClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      const commentHighlight = target.closest('.comment-highlight');
      if (!commentHighlight) {
        onEditorBodyClick?.();
        return;
      }

      // Collect all thread IDs from this element and its ancestors
      const threadIds: string[] = [];
      let current: Element | null = commentHighlight;

      while (current) {
        if (current.classList.contains('comment-highlight')) {
          const threadId = current.getAttribute('data-thread-id');
          if (threadId && !threadIds.includes(threadId)) {
            threadIds.push(threadId);
          }
        }
        current = current.parentElement?.closest('.comment-highlight') ?? null;
      }

      if (threadIds.length === 0) {
        return;
      }

      if (threadIds.length === 1 && threadIds[0]) {
        // Single comment - select it directly
        console.log('[useEditorComments] Comment highlight clicked, threadId:', threadIds[0]);
        onCommentClick?.(threadIds[0]);
      } else if (threadIds.length > 1) {
        // Multiple overlapping comments - show popover
        console.log('[useEditorComments] Overlapping comments clicked:', threadIds);
        setOverlapPopover({
          anchorEl: commentHighlight as HTMLElement,
          threadIds,
        });
      }
    };

    // TipTap 3: editor.view throws if not mounted yet
    let editorDom: HTMLElement;
    try {
      editorDom = editor.view.dom;
    } catch {
      return; // Editor not mounted yet
    }
    editorDom.addEventListener('click', handleClick);

    return () => {
      editorDom.removeEventListener('click', handleClick);
    };
  }, [editor, onCommentClick, onEditorBodyClick]);

  // Keyboard shortcut for adding comments (Cmd+Alt+M / Ctrl+Alt+M like Google Docs)
  useEffect(() => {
    if (!editor || !noteId) return;

    const handleKeyDown = async (event: KeyboardEvent) => {
      // Check for Cmd+Alt+M (Mac) or Ctrl+Alt+M (Windows/Linux)

      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const modifier = isMac ? event.metaKey : event.ctrlKey;

      // Use event.code instead of event.key because Alt/Option modifies the character on Mac
      if (modifier && event.altKey && event.code === 'KeyM') {
        event.preventDefault();
        event.stopPropagation();
        await handleAddCommentOnSelection();
      }
    };

    // TipTap 3: editor.view throws if not mounted yet
    let editorDom: HTMLElement;
    try {
      editorDom = editor.view.dom;
    } catch {
      return; // Editor not mounted yet
    }
    const wrappedHandler = (event: Event) => {
      void handleKeyDown(event as KeyboardEvent);
    };
    editorDom.addEventListener('keydown', wrappedHandler);

    return () => {
      editorDom.removeEventListener('keydown', wrappedHandler);
    };
  }, [editor, noteId, handleAddCommentOnSelection]);

  // Load and track open comment count for toolbar badge
  useEffect(() => {
    if (!noteId) {
      setOpenCommentCount(0);
      return;
    }

    // Apply or remove the .comment-resolved CSS class on all comment-highlight spans
    // that belong to resolved threads. Called after any thread state change and on
    // editor updates (to survive ProseMirror DOM re-renders).
    const applyResolvedCommentClasses = () => {
      if (!editor) return;
      let editorDom: HTMLElement;
      try {
        editorDom = editor.view.dom;
      } catch {
        return;
      }
      const resolved = resolvedThreadIdsRef.current;
      const spans = editorDom.querySelectorAll<HTMLElement>('.comment-highlight[data-thread-id]');
      spans.forEach((span) => {
        const threadId = span.getAttribute('data-thread-id');
        if (!threadId) return;
        if (resolved.has(threadId)) {
          span.classList.add('comment-resolved');
        } else {
          span.classList.remove('comment-resolved');
        }
      });
    };

    // Load initial count and resolved state
    const loadCommentCount = async () => {
      try {
        const threads = await window.electronAPI.comment.getThreads(noteId);
        const openCount = threads.filter((t) => !t.resolved).length;
        setOpenCommentCount(openCount);
        resolvedThreadIdsRef.current = new Set(threads.filter((t) => t.resolved).map((t) => t.id));
        // Small delay to ensure editor DOM is ready (matches useScrollToCommentMark pattern)
        setTimeout(applyResolvedCommentClasses, 50);
      } catch (error) {
        console.error('Failed to load comment count:', error);
      }
    };
    void loadCommentCount();

    // Apply a comment mark for an externally created thread (e.g. CLI-created).
    // Uses a direct transaction to avoid changing the user's current selection.
    const applyMarkForThread = async (threadId: string) => {
      if (!editor || !yDoc) return;

      // Get the mapping from the sync plugin (needed for RelativePosition → ProseMirror pos).
      // Must use @tiptap/y-tiptap's ySyncPluginKey — TipTap uses that package internally, not y-prosemirror.
      const syncState = ySyncPluginKey.getState(editor.state);
      const mapping = syncState?.binding?.mapping;
      if (!mapping) return;

      const yXmlFragment = yDoc.getXmlFragment('content');

      const threads = await window.electronAPI.comment.getThreads(noteId);
      const thread = threads.find((t) => t.id === threadId);
      if (!thread?.anchorStart || !thread?.anchorEnd) return;

      const RELATIVE_POSITION_MAGIC = 0xca;
      if (
        thread.anchorStart[0] !== RELATIVE_POSITION_MAGIC ||
        thread.anchorEnd[0] !== RELATIVE_POSITION_MAGIC
      )
        return;

      try {
        const relStart = Y.decodeRelativePosition(thread.anchorStart.slice(1));
        const relEnd = Y.decodeRelativePosition(thread.anchorEnd.slice(1));

        const from = relativePositionToAbsolutePosition(yDoc, yXmlFragment, relStart, mapping);
        const to = relativePositionToAbsolutePosition(yDoc, yXmlFragment, relEnd, mapping);

        if (from === null || to === null) return;

        const { state } = editor;
        const markType = state.schema.marks['commentMark'];
        if (!markType) return;
        const mark = markType.create({ threadId });
        editor.view.dispatch(state.tr.addMark(from, to, mark));
      } catch {
        // Ignore decode failures (e.g. corrupt anchor data)
      }
    };

    // Subscribe to thread changes
    const unsubAdded = window.electronAPI.comment.onThreadAdded((addedNoteId, threadId) => {
      if (addedNoteId === noteId) {
        void loadCommentCount();
        void applyMarkForThread(threadId);
      }
    });
    const unsubUpdated = window.electronAPI.comment.onThreadUpdated((updatedNoteId) => {
      if (updatedNoteId === noteId) {
        void loadCommentCount();
      }
    });
    const unsubDeleted = window.electronAPI.comment.onThreadDeleted((deletedNoteId, threadId) => {
      if (deletedNoteId === noteId) {
        void loadCommentCount();
        // Remove the comment mark from the editor
        if (editor) {
          editor.commands.removeCommentMarkById(threadId);
        }
      }
    });

    // Re-apply resolved classes after every editor content update so they survive
    // ProseMirror DOM re-renders (e.g. when user edits text around a resolved comment).
    if (editor) {
      editor.on('update', applyResolvedCommentClasses);
    }

    return () => {
      unsubAdded();
      unsubUpdated();
      unsubDeleted();
      if (editor) {
        editor.off('update', applyResolvedCommentClasses);
      }
    };
  }, [noteId, editor, yDoc]);

  return {
    openCommentCount,
    overlapPopover,
    closeOverlapPopover,
    handleCommentButtonClick,
  };
}
