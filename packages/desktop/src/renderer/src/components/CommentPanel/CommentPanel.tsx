/**
 * Comment Panel Component
 *
 * Displays comment threads for the current note in a right sidebar.
 * Supports adding comments, replies, and resolving threads.
 *
 * Phase 1 - Minimal Vertical Slice
 */

import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Box,
  Typography,
  IconButton,
  TextField,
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
import { ReactionPicker } from './ReactionPicker';
import { ReactionDisplay } from './ReactionDisplay';
import { MentionAutocomplete, type MentionUser } from './MentionAutocomplete';
import { CommentContent } from './CommentContent';

/**
 * User profile for comment authorship
 */
interface UserProfile {
  profileId: string;
  username: string;
  handle: string;
}

export interface CommentPanelProps {
  noteId: string | null;
  onClose: () => void;
  onAddComment?: (selection: { from: number; to: number; text: string }) => void;
  selectedThreadId?: string | null;
  onThreadSelect?: (threadId: string | null) => void;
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
}) => {
  const [threads, setThreads] = useState<ThreadWithDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [expandedThreads, setExpandedThreads] = useState<Set<string>>(new Set());
  // Edit mode state
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  // Delete confirmation state
  const [deleteConfirmThreadId, setDeleteConfirmThreadId] = useState<string | null>(null);
  // Refs for scrolling to threads
  const threadRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // Guard to initialize expanded state only on first load
  const hasInitializedExpandedRef = useRef(false);
  // Mention state for reply input
  const [replyMention, setReplyMention] = useState<{
    active: boolean;
    query: string;
    startIndex: number;
  } | null>(null);
  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);
  // Mention state for edit input
  const [editMention, setEditMention] = useState<{
    active: boolean;
    query: string;
    startIndex: number;
  } | null>(null);
  const editInputRef = useRef<HTMLTextAreaElement | null>(null);
  // Current user profile for comment authorship
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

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
      setLoading(true);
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

  // Reset expanded state when the note changes
  useEffect(() => {
    hasInitializedExpandedRef.current = false;
    setExpandedThreads(new Set());
  }, [noteId]);

  // Auto-expand threads with replies on first load of each note
  useEffect(() => {
    if (!hasInitializedExpandedRef.current && threads.length > 0) {
      hasInitializedExpandedRef.current = true;
      setExpandedThreads(new Set(threads.filter((t) => t.replies.length > 0).map((t) => t.id)));
    }
  }, [threads]);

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
      (eventNoteId, threadId, _replyId) => {
        if (eventNoteId === noteId) {
          setExpandedThreads((prev) => new Set([...prev, threadId]));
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

  // Auto-enter edit mode for newly created threads (empty content)
  useEffect(() => {
    if (!selectedThreadId || editingThreadId === selectedThreadId) return;

    // Find the selected thread
    const selectedThread = threads.find((t) => t.id === selectedThreadId);
    if (!selectedThread) return;

    // If it has empty content and belongs to current user, auto-enter edit mode
    if (
      !selectedThread.content &&
      userProfile &&
      selectedThread.authorId === userProfile.profileId
    ) {
      setEditingThreadId(selectedThreadId);
      setEditText('');
    }
  }, [selectedThreadId, threads, editingThreadId, userProfile]);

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
    if (!replyText.trim() || !noteId || !userProfile) return;

    try {
      await window.electronAPI.comment.addReply(noteId, threadId, {
        threadId,
        authorId: userProfile.profileId,
        authorName: userProfile.username || 'Anonymous',
        authorHandle: userProfile.handle || '@anonymous',
        content: replyText.trim(),
        created: Date.now(),
        modified: Date.now(),
      });
      setReplyText('');
      setReplyingTo(null);
      void loadThreads();
    } catch (err) {
      console.error('Failed to add reply:', err);
    }
  };

  const handleStartEdit = (threadId: string, currentContent: string) => {
    setEditingThreadId(threadId);
    setEditText(currentContent);
    // Cancel any reply in progress
    setReplyingTo(null);
    setReplyText('');
  };

  const handleCancelEdit = () => {
    setEditingThreadId(null);
    setEditText('');
  };

  const handleSaveEdit = async (threadId: string) => {
    if (!editText.trim() || !noteId) return;

    try {
      await window.electronAPI.comment.updateThread(noteId, threadId, {
        content: editText.trim(),
      });
      // Reload threads first, then exit edit mode so the new content is visible
      await loadThreads();
      setEditingThreadId(null);
      setEditText('');
    } catch (err) {
      console.error('Failed to update thread:', err);
    }
  };

  // Handle @ mention detection in reply text
  const handleReplyTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    const cursor = e.target.selectionStart;
    setReplyText(value);

    // Check for @ trigger
    const textBefore = value.slice(0, cursor);
    const mentionRegex = /@(\w*)$/;
    const match = mentionRegex.exec(textBefore);

    if (match?.index !== undefined) {
      setReplyMention({
        active: true,
        query: match[1] ?? '',
        startIndex: match.index,
      });
    } else {
      setReplyMention(null);
    }
  };

  // Handle mention selection in reply
  const handleReplyMentionSelect = (user: MentionUser) => {
    if (!replyMention || !replyInputRef.current) return;

    const before = replyText.slice(0, replyMention.startIndex);
    const afterCursor = replyInputRef.current.selectionStart;
    const after = replyText.slice(afterCursor);
    const newText = `${before}${user.handle} ${after}`;

    setReplyText(newText);
    setReplyMention(null);

    // Move cursor after inserted mention
    const newPos = replyMention.startIndex + user.handle.length + 1;
    requestAnimationFrame(() => {
      replyInputRef.current?.setSelectionRange(newPos, newPos);
      replyInputRef.current?.focus();
    });
  };

  // Handle @ mention detection in edit text
  const handleEditTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    const cursor = e.target.selectionStart;
    setEditText(value);

    // Check for @ trigger
    const textBefore = value.slice(0, cursor);
    const mentionRegex = /@(\w*)$/;
    const match = mentionRegex.exec(textBefore);

    if (match?.index !== undefined) {
      setEditMention({
        active: true,
        query: match[1] ?? '',
        startIndex: match.index,
      });
    } else {
      setEditMention(null);
    }
  };

  // Handle mention selection in edit
  const handleEditMentionSelect = (user: MentionUser) => {
    if (!editMention || !editInputRef.current) return;

    const before = editText.slice(0, editMention.startIndex);
    const afterCursor = editInputRef.current.selectionStart;
    const after = editText.slice(afterCursor);
    const newText = `${before}${user.handle} ${after}`;

    setEditText(newText);
    setEditMention(null);

    // Move cursor after inserted mention
    const newPos = editMention.startIndex + user.handle.length + 1;
    requestAnimationFrame(() => {
      editInputRef.current?.setSelectionRange(newPos, newPos);
      editInputRef.current?.focus();
    });
  };

  const toggleExpanded = (threadId: string) => {
    setExpandedThreads((prev) => {
      const next = new Set(prev);
      if (next.has(threadId)) {
        next.delete(threadId);
      } else {
        next.add(threadId);
      }
      return next;
    });
  };

  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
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
        <Typography variant="body2" color="text.secondary">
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
          <Typography variant="subtitle2" fontWeight={600}>
            Comments
          </Typography>
          {threads.length > 0 && (
            <Chip label={threads.length} size="small" sx={{ height: 20, minWidth: 20 }} />
          )}
        </Box>
        <IconButton size="small" onClick={onClose} title="Close comments">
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
            <Typography variant="body2" color="text.secondary">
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
                    <Typography variant="body2" fontWeight={600} data-testid="comment-author">
                      {thread.authorName}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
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
                    <Box sx={{ position: 'relative' }}>
                      <TextField
                        size="small"
                        fullWidth
                        multiline
                        minRows={2}
                        maxRows={6}
                        value={editText}
                        onChange={handleEditTextChange}
                        inputRef={editInputRef}
                        autoFocus
                        sx={{ mb: 1 }}
                      />
                      {editMention?.active && (
                        <MentionAutocomplete
                          query={editMention.query}
                          onSelect={handleEditMentionSelect}
                          onClose={() => {
                            setEditMention(null);
                          }}
                          anchorEl={editInputRef.current}
                        />
                      )}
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
                          disabled={!editText.trim()}
                        >
                          Save
                        </Button>
                      </Box>
                    </Box>
                  ) : (
                    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
                      <Box sx={{ flex: 1 }}>
                        {thread.content ? (
                          <CommentContent content={thread.content} />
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
                            handleStartEdit(thread.id, thread.content);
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
                            <Typography variant="body2" fontWeight={600}>
                              {reply.authorName}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {formatDate(reply.created)}
                            </Typography>
                            <Box sx={{ mt: 0.5 }}>
                              <CommentContent content={reply.content} />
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
                    <Box sx={{ mt: 1, position: 'relative' }}>
                      <TextField
                        size="small"
                        fullWidth
                        multiline
                        minRows={2}
                        maxRows={6}
                        placeholder="Write a reply... (type @ to mention)"
                        value={replyText}
                        onChange={handleReplyTextChange}
                        inputRef={replyInputRef}
                        autoFocus
                        sx={{ mb: 1 }}
                      />
                      {replyMention?.active && (
                        <MentionAutocomplete
                          query={replyMention.query}
                          onSelect={handleReplyMentionSelect}
                          onClose={() => {
                            setReplyMention(null);
                          }}
                          anchorEl={replyInputRef.current}
                        />
                      )}
                      <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                        <Button
                          size="small"
                          onClick={() => {
                            setReplyingTo(null);
                            setReplyText('');
                            setReplyMention(null);
                          }}
                        >
                          Cancel
                        </Button>
                        <Button
                          size="small"
                          variant="contained"
                          onClick={() => void handleReply(thread.id)}
                          disabled={!replyText.trim()}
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
