/**
 * Comment Panel Component
 *
 * Displays comment threads for the current note in a right sidebar.
 * Supports adding comments, replies, and resolving threads.
 *
 * Phase 1 - Minimal Vertical Slice
 */

import React, { useEffect, useId, useLayoutEffect, useState, useCallback, useRef } from 'react';
import {
  Box,
  Typography,
  IconButton,
  Button,
  Paper,
  Collapse,
  Divider,
  Chip,
  CircularProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Alert,
} from '@mui/material';
import {
  Comment as CommentIcon,
  Close as CloseIcon,
  Check as CheckIcon,
  Reply as ReplyIcon,
  ExpandMore as ExpandMoreIcon,
  ExpandLess as ExpandLessIcon,
  Edit as EditIcon,
} from '@mui/icons-material';
import type { CommentThread, CommentReply, CommentReaction } from '@notecove/shared/comments';
import { decodeAnchorPosition } from '../../utils/comment-anchors';
import { notifyUnsavedComment } from '../../utils/unsaved-comment-state';
import { ReactionPicker } from './ReactionPicker';
import { ReactionDisplay } from './ReactionDisplay';
import { commentPlainText } from '@notecove/shared/comments';
import { RichCommentContent } from './RichCommentContent';
import { CommentEditor, type CommentDraft } from './CommentEditor';
import { useAutoExpandedThreads } from './useAutoExpandedThreads';
import { useNow } from '../../hooks/useNow';

/**
 * User profile for comment authorship
 */
interface UserProfile {
  profileId: string;
  username: string;
  handle: string;
}

interface CommentPanelProps {
  noteId: string | null;
  onClose: () => void;
  onAddComment?: (selection: { from: number; to: number; text: string }) => void;
  selectedThreadId?: string | null;
  onThreadSelect?: (threadId: string | null) => void;
  /** Navigate from a note/task chip in a comment (enables "Open" in its context menu) */
  onOpenNote?: (noteId: string, headingId?: string) => void;
  onOpenTask?: (taskId: string) => void;
}

interface ThreadWithDetails extends CommentThread {
  replies: CommentReply[];
  reactions: CommentReaction[];
  isOrphaned: boolean;
}

/**
 * Check if anchor data appears valid (non-empty, has expected structure)
 */
function isValidAnchor(anchor: Uint8Array | undefined): boolean {
  if (!anchor || anchor.length === 0) return false;
  // Yjs RelativePosition is typically at least 4 bytes
  if (anchor.length < 4) return false;
  return true;
}

export const CommentPanel: React.FC<CommentPanelProps> = ({
  noteId,
  onClose,
  selectedThreadId,
  onThreadSelect,
  onOpenNote,
  onOpenTask,
}) => {
  // Ticks on an interval so relative times in formatDate below stay fresh while mounted.
  const now = useNow();
  const [threads, setThreads] = useState<ThreadWithDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState<CommentDraft | null>(null);
  const replyHasContent = replyDraft !== null && !replyDraft.isEmpty;
  const { expandedThreads, toggleExpanded } = useAutoExpandedThreads(threads);
  // Edit mode state
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<CommentDraft | null>(null);
  const editHasContent = editDraft !== null && !editDraft.isEmpty;
  // Delete confirmation state
  const [deleteConfirmThreadId, setDeleteConfirmThreadId] = useState<string | null>(null);
  // Refs for scrolling to threads
  const threadRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // Saved scroll position to restore after a reload that shouldn't reset scroll
  const savedScrollRef = useRef<number | null>(null);
  // Tracks whether we've done at least one successful load for the current note
  const hasLoadedRef = useRef(false);
  // Current user profile for comment authorship
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  // Stable instance ID for unsaved-comment-state registry
  const instanceId = useId();

  // Register/unregister unsaved content in the global close guard registry
  useEffect(() => {
    notifyUnsavedComment(instanceId, replyHasContent || editHasContent);
    return () => {
      notifyUnsavedComment(instanceId, false);
    };
  }, [instanceId, replyHasContent, editHasContent]);

  // Fetch current user profile on mount and subscribe to changes
  useEffect(() => {
    window.electronAPI.user
      .getCurrentProfile()
      .then((profile) => {
        setUserProfile(profile);
      })
      .catch((err) => {
        console.error('[CommentPanel] Failed to get user profile:', err);
        // Use fallback values if profile fetch fails
        setUserProfile({
          profileId: 'unknown',
          username: 'Anonymous',
          handle: '@anonymous',
        });
      });

    // Subscribe to profile changes (when user updates settings)
    const unsubscribe = window.electronAPI.user.onProfileChanged((profile) => {
      setUserProfile(profile);
    });

    return unsubscribe;
  }, []);

  // Load threads from the note
  const loadThreads = useCallback(async () => {
    if (!noteId) {
      setThreads([]);
      setLoading(false);
      return;
    }

    try {
      // Only show the loading spinner on initial load (first fetch for this note).
      // Subsequent reloads (e.g. on resolve/reply) update in place to avoid scroll-position loss.
      if (!hasLoadedRef.current) {
        setLoading(true);
      }
      setError(null);

      const fetchedThreads = await window.electronAPI.comment.getThreads(noteId);

      // Load replies and reactions for each thread
      const threadsWithDetails: ThreadWithDetails[] = await Promise.all(
        fetchedThreads.map(async (thread) => {
          const [replies, reactions] = await Promise.all([
            window.electronAPI.comment.getReplies(noteId, thread.id),
            window.electronAPI.comment.getReactions(noteId, thread.id),
          ]);
          // Check if thread is orphaned (anchor text was deleted)
          const isOrphaned = !isValidAnchor(thread.anchorStart);
          return {
            ...thread,
            replies,
            reactions,
            isOrphaned,
          };
        })
      );

      // Sort threads by their anchor position in the document.
      // Supports both legacy (4-byte integer) and new (RelativePosition) formats.
      // For RelativePosition anchors without a Y.Doc to resolve against,
      // falls back to creation time ordering.
      threadsWithDetails.sort((a, b) => {
        const posA = decodeAnchorPosition(a.anchorStart);
        const posB = decodeAnchorPosition(b.anchorStart);

        // If both positions resolved, sort by position
        if (posA !== null && posB !== null) return posA - posB;
        // If neither resolved, sort by creation time
        if (posA === null && posB === null) return a.created - b.created;
        // Resolved positions come first
        return posA !== null ? -1 : 1;
      });

      setThreads(threadsWithDetails);
      hasLoadedRef.current = true;
    } catch (err) {
      console.error('Failed to load comment threads:', err);
      setError('Failed to load comments');
    } finally {
      setLoading(false);
    }
  }, [noteId]);

  // Initial load
  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  // Reset per-note state when the note changes
  useEffect(() => {
    hasLoadedRef.current = false;
  }, [noteId]);

  // Listen for comment and reply updates
  useEffect(() => {
    const unsubscribeThreadAdded = window.electronAPI.comment.onThreadAdded(
      (eventNoteId, _threadId) => {
        if (eventNoteId === noteId) {
          void loadThreads();
        }
      }
    );

    const unsubscribeThreadUpdated = window.electronAPI.comment.onThreadUpdated(
      (eventNoteId, _threadId) => {
        if (eventNoteId === noteId) {
          void loadThreads();
        }
      }
    );

    const unsubscribeThreadDeleted = window.electronAPI.comment.onThreadDeleted(
      (eventNoteId, _threadId) => {
        if (eventNoteId === noteId) {
          void loadThreads();
        }
      }
    );

    const unsubscribeReplyAdded = window.electronAPI.comment.onReplyAdded(
      (eventNoteId, _threadId, _replyId) => {
        if (eventNoteId === noteId) {
          void loadThreads();
        }
      }
    );

    const unsubscribeReplyUpdated = window.electronAPI.comment.onReplyUpdated(
      (eventNoteId, _threadId, _replyId) => {
        if (eventNoteId === noteId) {
          void loadThreads();
        }
      }
    );

    const unsubscribeReplyDeleted = window.electronAPI.comment.onReplyDeleted(
      (eventNoteId, _threadId, _replyId) => {
        if (eventNoteId === noteId) {
          void loadThreads();
        }
      }
    );

    const unsubscribeReactionAdded = window.electronAPI.comment.onReactionAdded(
      (eventNoteId, _threadId, _reactionId) => {
        if (eventNoteId === noteId) {
          void loadThreads();
        }
      }
    );

    const unsubscribeReactionRemoved = window.electronAPI.comment.onReactionRemoved(
      (eventNoteId, _threadId, _reactionId) => {
        if (eventNoteId === noteId) {
          void loadThreads();
        }
      }
    );

    return () => {
      unsubscribeThreadAdded();
      unsubscribeThreadUpdated();
      unsubscribeThreadDeleted();
      unsubscribeReplyAdded();
      unsubscribeReplyUpdated();
      unsubscribeReplyDeleted();
      unsubscribeReactionAdded();
      unsubscribeReactionRemoved();
    };
  }, [noteId, loadThreads]);

  // Clean up stale refs for threads that no longer exist (prevent memory leak)
  useEffect(() => {
    const currentThreadIds = new Set(threads.map((t) => t.id));
    for (const threadId of threadRefs.current.keys()) {
      if (!currentThreadIds.has(threadId)) {
        threadRefs.current.delete(threadId);
      }
    }
  }, [threads]);

  // Restore saved scroll position after threads update (e.g. after resolve/unresolve)
  useLayoutEffect(() => {
    if (savedScrollRef.current !== null && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = savedScrollRef.current;
      savedScrollRef.current = null;
    }
  }, [threads]);

  // Auto-enter edit mode for newly created threads (empty content)
  useEffect(() => {
    if (!selectedThreadId || editingThreadId === selectedThreadId) return;

    // Find the selected thread
    const selectedThread = threads.find((t) => t.id === selectedThreadId);
    if (!selectedThread) return;

    // If it has empty content and belongs to current user, auto-enter edit mode
    if (
      !commentPlainText(selectedThread) &&
      !selectedThread.contentJson &&
      userProfile &&
      selectedThread.authorId === userProfile.profileId
    ) {
      setEditingThreadId(selectedThreadId);
      setEditDraft(null);
    }
  }, [selectedThreadId, threads, editingThreadId, userProfile]);

  // Track any in-progress draft so we can discard it on unmount.
  // A "draft" is a thread with empty content that the user hasn't saved yet.
  const pendingDraftRef = useRef<{ threadId: string; noteId: string } | null>(null);

  // Keep the pendingDraftRef in sync with edit state.
  useEffect(() => {
    if (editingThreadId && noteId) {
      const thread = threads.find((t) => t.id === editingThreadId);
      if (thread && thread.content === '' && !thread.contentJson) {
        pendingDraftRef.current = { threadId: editingThreadId, noteId };
        return;
      }
    }
    pendingDraftRef.current = null;
  }, [editingThreadId, threads, noteId]);

  // Discard draft when user navigates away from an empty-content thread
  // (clicks a different thread, clicks editor).
  // If the user has typed content, keep the input open — don't dismiss on blur.
  useEffect(() => {
    if (!editingThreadId) return;
    // Only fire when the selection has moved away from the thread being edited
    if (selectedThreadId === editingThreadId) return;

    const draft = pendingDraftRef.current;
    if (!draft || draft.threadId !== editingThreadId) return;

    // Only discard the draft when the edit field is empty.
    // If the user typed content, keep the input alive.
    if (editHasContent) return;

    // Thread is an empty draft — delete it
    pendingDraftRef.current = null;
    setEditingThreadId(null);
    setEditDraft(null);
    void window.electronAPI.comment.deleteThread(draft.noteId, draft.threadId);
  }, [selectedThreadId, editingThreadId, editHasContent]);

  // Discard draft on unmount (e.g. navigating to a different note)
  useEffect(() => {
    return () => {
      const draft = pendingDraftRef.current;
      if (draft) {
        pendingDraftRef.current = null;
        void window.electronAPI.comment.deleteThread(draft.noteId, draft.threadId);
      }
    };
  }, []);

  // Auto-scroll to selected thread when it changes
  useEffect(() => {
    if (!selectedThreadId) return;

    // Small delay to ensure the DOM has updated
    const timer = setTimeout(() => {
      const threadElement = threadRefs.current.get(selectedThreadId);
      if (threadElement && scrollContainerRef.current) {
        threadElement.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      }
    }, 50);

    return () => {
      clearTimeout(timer);
    };
  }, [selectedThreadId]);

  const handleResolve = async (threadId: string, resolved: boolean) => {
    try {
      const updates: { resolved: boolean; resolvedBy?: string; resolvedAt?: number } = {
        resolved,
      };
      if (resolved && userProfile) {
        updates.resolvedBy = userProfile.profileId;
        updates.resolvedAt = Date.now();
      }
      if (noteId) {
        // Save scroll position before reloading so it can be restored after
        savedScrollRef.current = scrollContainerRef.current?.scrollTop ?? null;
        await window.electronAPI.comment.updateThread(noteId, threadId, updates);
      }
      void loadThreads();
    } catch (err) {
      console.error('Failed to resolve thread:', err);
    }
  };

  const handleDeleteClick = (threadId: string) => {
    setDeleteConfirmThreadId(threadId);
  };

  const handleDeleteCancel = () => {
    setDeleteConfirmThreadId(null);
  };

  const handleDeleteConfirm = async () => {
    if (!deleteConfirmThreadId || !noteId) return;

    try {
      await window.electronAPI.comment.deleteThread(noteId, deleteConfirmThreadId);
      setDeleteConfirmThreadId(null);
      void loadThreads();
    } catch (err) {
      console.error('Failed to delete thread:', err);
    }
  };

  const handleReply = async (threadId: string) => {
    if (!replyDraft || replyDraft.isEmpty || !noteId || !userProfile) return;

    try {
      await window.electronAPI.comment.addReply(noteId, threadId, {
        threadId,
        authorId: userProfile.profileId,
        authorName: userProfile.username || 'Anonymous',
        authorHandle: userProfile.handle || '@anonymous',
        // New replies are rich-only: the plain-text field stays empty (readers use commentPlainText)
        content: '',
        contentJson: replyDraft.contentJson,
        created: Date.now(),
        modified: Date.now(),
      });
      setReplyDraft(null);
      setReplyingTo(null);
      void loadThreads();
    } catch (err) {
      console.error('Failed to add reply:', err);
    }
  };

  const handleStartEdit = (threadId: string) => {
    setEditingThreadId(threadId);
    setEditDraft(null);
    // Cancel any reply in progress
    setReplyingTo(null);
    setReplyDraft(null);
  };

  const handleCancelEdit = () => {
    const draft = pendingDraftRef.current;
    if (draft) {
      // Discard unsaved draft thread: delete it so no empty thread is left behind
      pendingDraftRef.current = null;
      setEditingThreadId(null);
      setEditDraft(null);
      void window.electronAPI.comment.deleteThread(draft.noteId, draft.threadId);
      return;
    }
    setEditingThreadId(null);
    setEditDraft(null);
  };

  const handleSaveEdit = async (threadId: string) => {
    if (!editDraft || editDraft.isEmpty || !noteId) return;

    try {
      await window.electronAPI.comment.updateThread(noteId, threadId, {
        // Editing converts a legacy plain-text comment to rich; content is cleared so only
        // contentJson is authoritative
        content: '',
        contentJson: editDraft.contentJson,
      });
      // Reload threads first, then exit edit mode so the new content is visible
      await loadThreads();
      setEditingThreadId(null);
      setEditDraft(null);
    } catch (err) {
      console.error('Failed to update thread:', err);
    }
  };

  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp);
    const diffMs = now - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  };

  // Filter threads based on resolved state
  const visibleThreads = threads.filter((t) => showResolved || !t.resolved);
  const resolvedCount = threads.filter((t) => t.resolved).length;

  if (!noteId) {
    return (
      <Box sx={{ p: 2 }}>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          Select a note to view comments
        </Typography>
      </Box>
    );
  }

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
        <CircularProgress size={24} />
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={{ p: 2 }}>
        <Typography variant="body2" color="error">
          {error}
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 2,
          py: 1.5,
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <CommentIcon sx={{ fontSize: 20, color: 'text.secondary' }} />
          <Typography
            component="h2"
            variant="subtitle2"
            sx={{
              fontWeight: 600,
            }}
          >
            Comments
          </Typography>
          {threads.length > 0 && (
            <Chip label={threads.length} size="small" sx={{ height: 20, minWidth: 20 }} />
          )}
        </Box>
        <IconButton size="small" onClick={onClose} aria-label="Close comments">
          <CloseIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Box>

      {/* Resolved toggle */}
      {resolvedCount > 0 && (
        <Box sx={{ px: 2, py: 1, borderBottom: 1, borderColor: 'divider' }}>
          <Button
            size="small"
            onClick={() => {
              setShowResolved(!showResolved);
            }}
            startIcon={showResolved ? <ExpandLessIcon /> : <ExpandMoreIcon />}
            sx={{ textTransform: 'none' }}
          >
            {showResolved ? 'Hide' : 'Show'} {resolvedCount} resolved
          </Button>
        </Box>
      )}

      {/* Thread list */}
      <Box ref={scrollContainerRef} sx={{ flex: 1, overflow: 'auto', p: 1 }}>
        {visibleThreads.length === 0 ? (
          <Box sx={{ p: 2, textAlign: 'center' }}>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              No comments yet. Select text and click the comment button or press ⌘⌥M.
            </Typography>
          </Box>
        ) : (
          visibleThreads.map((thread) => {
            const isSelected = selectedThreadId === thread.id;
            return (
              <Paper
                key={thread.id}
                data-testid="comment-thread"
                ref={(el) => {
                  if (el) {
                    threadRefs.current.set(thread.id, el);
                  } else {
                    threadRefs.current.delete(thread.id);
                  }
                }}
                elevation={isSelected ? 2 : 0}
                sx={{
                  mb: 1,
                  border: isSelected ? 3 : 1,
                  borderColor: isSelected ? 'primary.main' : 'divider',
                  borderRadius: 1,
                  overflow: 'hidden',
                  opacity: thread.resolved ? 0.7 : 1,
                  cursor: 'pointer',
                  backgroundColor: isSelected ? 'action.selected' : 'background.paper',
                  transition: 'border-color 0.2s, border-width 0.2s, box-shadow 0.2s',
                  '&:hover': {
                    borderColor: isSelected ? 'primary.main' : 'primary.light',
                  },
                }}
                onClick={() => onThreadSelect?.(thread.id)}
              >
                {/* Thread header */}
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    p: 1.5,
                    pb: 0,
                  }}
                >
                  <Box sx={{ flex: 1 }}>
                    <Typography
                      variant="body2"
                      data-testid="comment-author"
                      sx={{
                        fontWeight: 600,
                      }}
                    >
                      {thread.authorName}
                    </Typography>
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      {formatDate(thread.created)}
                    </Typography>
                  </Box>
                  <Box sx={{ display: 'flex', gap: 0.5 }}>
                    <IconButton
                      size="small"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleResolve(thread.id, !thread.resolved);
                      }}
                      title={thread.resolved ? 'Reopen' : 'Resolve'}
                      color={thread.resolved ? 'success' : 'default'}
                    >
                      <CheckIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Box>
                </Box>

                {/* Orphaned comment warning */}
                {thread.isOrphaned && (
                  <Alert severity="warning" sx={{ mx: 1.5, mt: 1, py: 0.5 }}>
                    The text this comment was attached to has been deleted.
                  </Alert>
                )}

                {/* Original text quote */}
                {thread.originalText && (
                  <Box
                    sx={{
                      mx: 1.5,
                      mt: 1,
                      p: 1,
                      backgroundColor: thread.isOrphaned ? 'error.light' : 'action.hover',
                      borderRadius: 0.5,
                      borderLeft: 3,
                      borderColor: thread.isOrphaned ? 'error.main' : 'warning.main',
                      opacity: thread.isOrphaned ? 0.7 : 1,
                    }}
                  >
                    <Typography
                      variant="caption"
                      sx={{
                        fontStyle: 'italic',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        textDecoration: thread.isOrphaned ? 'line-through' : 'none',
                      }}
                    >
                      &ldquo;{thread.originalText}&rdquo;
                    </Typography>
                  </Box>
                )}

                {/* Comment content */}
                <Box sx={{ px: 1.5, py: 1 }}>
                  {editingThreadId === thread.id ? (
                    <Box>
                      <CommentEditor
                        initialContentJson={thread.contentJson}
                        initialText={thread.content}
                        onChange={setEditDraft}
                        onSubmit={() => {
                          void handleSaveEdit(thread.id);
                        }}
                        onEscape={handleCancelEdit}
                        itemId={noteId}
                        placeholder="Edit comment... (@ mention, :emoji:, [[ link)"
                        ariaLabel="Edit comment"
                        minRows={2}
                        maxRows={6}
                        // Opened by a user action; moving focus to the field is the expected behavior
                        // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
                        autoFocus
                        sx={{ mb: 1 }}
                      />
                      <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                        <Button size="small" onClick={handleCancelEdit}>
                          Cancel
                        </Button>
                        <Button
                          size="small"
                          variant="contained"
                          onClick={() => {
                            void handleSaveEdit(thread.id);
                          }}
                          disabled={!editHasContent}
                        >
                          Save
                        </Button>
                      </Box>
                    </Box>
                  ) : (
                    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        {commentPlainText(thread) ? (
                          <RichCommentContent
                            content={thread.content}
                            contentJson={thread.contentJson}
                            {...(onOpenNote && { onOpenNote })}
                            {...(onOpenTask && { onOpenTask })}
                          />
                        ) : (
                          <Typography variant="body2">
                            <em style={{ opacity: 0.6 }}>No comment text</em>
                          </Typography>
                        )}
                      </Box>
                      {userProfile && thread.authorId === userProfile.profileId && (
                        <IconButton
                          size="small"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleStartEdit(thread.id);
                          }}
                          title="Edit comment"
                          sx={{ ml: 'auto', opacity: 0.6, '&:hover': { opacity: 1 } }}
                        >
                          <EditIcon sx={{ fontSize: 14 }} />
                        </IconButton>
                      )}
                    </Box>
                  )}

                  {/* Reactions */}
                  {noteId && (
                    <ReactionDisplay
                      noteId={noteId}
                      threadId={thread.id}
                      reactions={thread.reactions}
                      targetType="thread"
                      targetId={thread.id}
                    />
                  )}

                  {/* Add reaction button - only show when selected */}
                  {isSelected && noteId && (
                    <Box sx={{ mt: 1 }}>
                      <ReactionPicker
                        noteId={noteId}
                        threadId={thread.id}
                        targetType="thread"
                        targetId={thread.id}
                      />
                    </Box>
                  )}
                </Box>

                {/* Replies section */}
                {thread.replies.length > 0 && (
                  <>
                    <Divider />
                    <Box
                      sx={{ px: 1.5, py: 0.5, cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpanded(thread.id);
                      }}
                    >
                      <Typography
                        variant="caption"
                        color="primary"
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}
                      >
                        {expandedThreads.has(thread.id) ? (
                          <ExpandLessIcon sx={{ fontSize: 14 }} />
                        ) : (
                          <ExpandMoreIcon sx={{ fontSize: 14 }} />
                        )}
                        {thread.replies.length} {thread.replies.length === 1 ? 'reply' : 'replies'}
                      </Typography>
                    </Box>
                    <Collapse in={expandedThreads.has(thread.id)}>
                      <Box sx={{ pl: 2, pr: 1.5, pb: 1 }}>
                        {thread.replies.map((reply) => (
                          <Box
                            key={reply.id}
                            sx={{
                              py: 1,
                              borderTop: 1,
                              borderColor: 'divider',
                            }}
                          >
                            <Typography
                              variant="body2"
                              sx={{
                                fontWeight: 600,
                              }}
                            >
                              {reply.authorName}
                            </Typography>
                            <Typography
                              variant="caption"
                              sx={{
                                color: 'text.secondary',
                              }}
                            >
                              {formatDate(reply.created)}
                            </Typography>
                            <Box sx={{ mt: 0.5 }}>
                              <RichCommentContent
                                content={reply.content}
                                contentJson={reply.contentJson}
                                {...(onOpenNote && { onOpenNote })}
                                {...(onOpenTask && { onOpenTask })}
                              />
                            </Box>
                          </Box>
                        ))}
                      </Box>
                    </Collapse>
                  </>
                )}

                {/* Reply input */}
                <Box
                  sx={{ px: 1.5, pb: 1 }}
                  onClick={(e) => {
                    e.stopPropagation();
                  }}
                >
                  {replyingTo === thread.id ? (
                    <Box sx={{ mt: 1 }}>
                      <CommentEditor
                        onChange={setReplyDraft}
                        onSubmit={() => void handleReply(thread.id)}
                        onEscape={() => {
                          setReplyingTo(null);
                          setReplyDraft(null);
                        }}
                        itemId={noteId}
                        placeholder="Write a reply... (@ mention, :emoji:, [[ link)"
                        ariaLabel="Reply"
                        minRows={2}
                        maxRows={6}
                        // Opened by a user action; moving focus to the field is the expected behavior
                        // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
                        autoFocus
                        sx={{ mb: 1 }}
                      />
                      <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                        <Button
                          size="small"
                          onClick={() => {
                            setReplyingTo(null);
                            setReplyDraft(null);
                          }}
                        >
                          Cancel
                        </Button>
                        <Button
                          size="small"
                          variant="contained"
                          onClick={() => void handleReply(thread.id)}
                          disabled={!replyHasContent}
                        >
                          Reply
                        </Button>
                      </Box>
                    </Box>
                  ) : (
                    <Button
                      size="small"
                      startIcon={<ReplyIcon sx={{ fontSize: 14 }} />}
                      onClick={() => {
                        setReplyingTo(thread.id);
                      }}
                      sx={{ textTransform: 'none' }}
                    >
                      Reply
                    </Button>
                  )}
                </Box>

                {/* Delete button (only for own comments) */}
                {userProfile && thread.authorId === userProfile.profileId && (
                  <Box
                    sx={{
                      px: 1.5,
                      pb: 1,
                      display: 'flex',
                      justifyContent: 'flex-end',
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                    }}
                  >
                    <Button
                      size="small"
                      color="error"
                      onClick={() => {
                        handleDeleteClick(thread.id);
                      }}
                      sx={{ textTransform: 'none', fontSize: '0.75rem' }}
                      data-testid="delete-thread-button"
                    >
                      Delete
                    </Button>
                  </Box>
                )}
              </Paper>
            );
          })
        )}
      </Box>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteConfirmThreadId !== null}
        onClose={handleDeleteCancel}
        aria-labelledby="delete-confirm-title"
        aria-describedby="delete-confirm-description"
      >
        <DialogTitle id="delete-confirm-title">Delete Comment</DialogTitle>
        <DialogContent>
          <DialogContentText id="delete-confirm-description">
            Are you sure you want to delete this comment? This action cannot be undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleDeleteCancel} data-testid="delete-cancel-button">
            Cancel
          </Button>
          <Button
            onClick={() => {
              void handleDeleteConfirm();
            }}
            color="error"
            // Opened by a user action; moving focus to the field is the expected behavior
            // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
            autoFocus
            data-testid="delete-confirm-button"
          >
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};
