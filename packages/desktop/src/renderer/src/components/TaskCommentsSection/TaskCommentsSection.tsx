/**
 * Task Comments Section
 *
 * Displays and manages comments for a task.
 * Simplified version of CommentPanel focused on document-level discussions.
 */

import { useState, useRef } from 'react';
import {
  Box,
  Typography,
  TextField,
  Button,
  Paper,
  Collapse,
  Divider,
  IconButton,
  CircularProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
} from '@mui/material';
import {
  Reply as ReplyIcon,
  ExpandMore as ExpandMoreIcon,
  ExpandLess as ExpandLessIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  Check as CheckIcon,
} from '@mui/icons-material';
import { CommentContent } from '../CommentPanel/CommentContent';
import { ReactionPicker } from '../CommentPanel/ReactionPicker';
import { ReactionDisplay } from '../CommentPanel/ReactionDisplay';
import { MentionAutocomplete, type MentionUser } from '../CommentPanel/MentionAutocomplete';
import { useTaskComments, type ThreadWithDetails } from './useTaskComments';

interface TaskCommentsSectionProps {
  taskId: string;
}

export function TaskCommentsSection({ taskId }: TaskCommentsSectionProps) {
  const {
    threads,
    loading,
    error,
    userProfile,
    addComment,
    addReply,
    updateComment,
    deleteComment,
    resolveComment,
  } = useTaskComments(taskId);

  const [newComment, setNewComment] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [expandedThreads, setExpandedThreads] = useState<Set<string>>(new Set());
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);

  // Mention autocomplete state
  const [newCommentMention, setNewCommentMention] = useState<{
    active: boolean;
    query: string;
    startIndex: number;
  } | null>(null);
  const newCommentRef = useRef<HTMLTextAreaElement | null>(null);

  const [replyMention, setReplyMention] = useState<{
    active: boolean;
    query: string;
    startIndex: number;
  } | null>(null);
  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);

  // Format date for display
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

  // Handle @ mention detection
  const handleTextChangeWithMention = (
    value: string,
    cursor: number,
    setMention: (m: { active: boolean; query: string; startIndex: number } | null) => void
  ) => {
    const textBefore = value.slice(0, cursor);
    const mentionRegex = /@(\w*)$/;
    const match = mentionRegex.exec(textBefore);

    if (match?.index !== undefined) {
      setMention({
        active: true,
        query: match[1] ?? '',
        startIndex: match.index,
      });
    } else {
      setMention(null);
    }
  };

  const handleMentionSelect = (
    user: MentionUser,
    text: string,
    setText: (t: string) => void,
    mention: { startIndex: number } | null,
    setMention: (m: null) => void,
    inputRef: React.RefObject<HTMLTextAreaElement | null>
  ) => {
    if (!mention || !inputRef.current) return;

    const before = text.slice(0, mention.startIndex);
    const afterCursor = inputRef.current.selectionStart;
    const after = text.slice(afterCursor);
    const newText = `${before}${user.handle} ${after}`;

    setText(newText);
    setMention(null);

    const newPos = mention.startIndex + user.handle.length + 1;
    requestAnimationFrame(() => {
      inputRef.current?.setSelectionRange(newPos, newPos);
      inputRef.current?.focus();
    });
  };

  const handleNewCommentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setNewComment(value);
    handleTextChangeWithMention(value, e.target.selectionStart, setNewCommentMention);
  };

  const handleReplyChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setReplyText(value);
    handleTextChangeWithMention(value, e.target.selectionStart, setReplyMention);
  };

  const handleSubmitComment = async () => {
    if (!newComment.trim()) return;
    try {
      await addComment(newComment);
      setNewComment('');
      setNewCommentMention(null);
    } catch {
      // Error already logged in hook
    }
  };

  const handleSubmitReply = async (threadId: string) => {
    if (!replyText.trim()) return;
    try {
      await addReply(threadId, replyText);
      setReplyText('');
      setReplyingTo(null);
      setReplyMention(null);
    } catch {
      // Error already logged in hook
    }
  };

  const handleSaveEdit = async (threadId: string) => {
    if (!editText.trim()) return;
    try {
      await updateComment(threadId, editText);
      setEditingId(null);
      setEditText('');
    } catch {
      // Error already logged in hook
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteConfirmId) return;
    try {
      await deleteComment(deleteConfirmId);
      setDeleteConfirmId(null);
    } catch {
      // Error already logged in hook
    }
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

  // Filter threads
  const visibleThreads = threads.filter((t) => showResolved || !t.resolved);
  const resolvedCount = threads.filter((t) => t.resolved).length;

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
        <CircularProgress size={20} />
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={{ p: 2 }}>
        <Typography variant="body2" color="error">
          Failed to load comments
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ mt: 3 }}>
      <Typography variant="subtitle2" color="text.secondary" gutterBottom>
        Discussion ({threads.length})
      </Typography>

      {/* New comment input */}
      <Box sx={{ mb: 2, position: 'relative' }}>
        <TextField
          size="small"
          fullWidth
          multiline
          minRows={2}
          maxRows={6}
          placeholder="Add a comment... (type @ to mention)"
          value={newComment}
          onChange={handleNewCommentChange}
          inputRef={newCommentRef}
          sx={{ mb: 1 }}
        />
        {newCommentMention?.active && (
          <MentionAutocomplete
            query={newCommentMention.query}
            onSelect={(user) => {
              handleMentionSelect(
                user,
                newComment,
                setNewComment,
                newCommentMention,
                setNewCommentMention,
                newCommentRef
              );
            }}
            onClose={() => {
              setNewCommentMention(null);
            }}
            anchorEl={newCommentRef.current}
          />
        )}
        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button
            size="small"
            variant="contained"
            onClick={() => void handleSubmitComment()}
            disabled={!newComment.trim()}
          >
            Comment
          </Button>
        </Box>
      </Box>

      {/* Resolved toggle */}
      {resolvedCount > 0 && (
        <Box sx={{ mb: 1 }}>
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

      {/* Comment threads */}
      {visibleThreads.length === 0 && threads.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 2 }}>
          No comments yet. Start the discussion!
        </Typography>
      ) : (
        visibleThreads.map((thread) => (
          <CommentThread
            key={thread.id}
            taskId={taskId}
            thread={thread}
            userProfile={userProfile}
            formatDate={formatDate}
            isExpanded={expandedThreads.has(thread.id)}
            onToggleExpanded={() => {
              toggleExpanded(thread.id);
            }}
            isReplying={replyingTo === thread.id}
            replyText={replyText}
            onStartReply={() => {
              setReplyingTo(thread.id);
            }}
            onCancelReply={() => {
              setReplyingTo(null);
              setReplyText('');
              setReplyMention(null);
            }}
            onReplyChange={handleReplyChange}
            onSubmitReply={() => void handleSubmitReply(thread.id)}
            replyMention={replyMention}
            replyInputRef={replyInputRef}
            onReplyMentionSelect={(user) => {
              handleMentionSelect(
                user,
                replyText,
                setReplyText,
                replyMention,
                setReplyMention,
                replyInputRef
              );
            }}
            onCloseReplyMention={() => {
              setReplyMention(null);
            }}
            isEditing={editingId === thread.id}
            editText={editText}
            onStartEdit={() => {
              setEditingId(thread.id);
              setEditText(thread.content);
            }}
            onCancelEdit={() => {
              setEditingId(null);
              setEditText('');
            }}
            onEditChange={(text) => {
              setEditText(text);
            }}
            onSaveEdit={() => void handleSaveEdit(thread.id)}
            onDelete={() => {
              setDeleteConfirmId(thread.id);
            }}
            onResolve={(resolved) => void resolveComment(thread.id, resolved)}
          />
        ))
      )}

      {/* Delete confirmation dialog */}
      <Dialog
        open={deleteConfirmId !== null}
        onClose={() => {
          setDeleteConfirmId(null);
        }}
      >
        <DialogTitle>Delete Comment</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to delete this comment? This action cannot be undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setDeleteConfirmId(null);
            }}
          >
            Cancel
          </Button>
          <Button onClick={() => void handleDeleteConfirm()} color="error">
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

// Individual comment thread component
interface CommentThreadProps {
  taskId: string;
  thread: ThreadWithDetails;
  userProfile: { profileId: string; username: string; handle: string } | null;
  formatDate: (timestamp: number) => string;
  isExpanded: boolean;
  onToggleExpanded: () => void;
  isReplying: boolean;
  replyText: string;
  onStartReply: () => void;
  onCancelReply: () => void;
  onReplyChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onSubmitReply: () => void;
  replyMention: { active: boolean; query: string; startIndex: number } | null;
  replyInputRef: React.RefObject<HTMLTextAreaElement | null>;
  onReplyMentionSelect: (user: MentionUser) => void;
  onCloseReplyMention: () => void;
  isEditing: boolean;
  editText: string;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onEditChange: (text: string) => void;
  onSaveEdit: () => void;
  onDelete: () => void;
  onResolve: (resolved: boolean) => void;
}

function CommentThread({
  taskId,
  thread,
  userProfile,
  formatDate,
  isExpanded,
  onToggleExpanded,
  isReplying,
  replyText,
  onStartReply,
  onCancelReply,
  onReplyChange,
  onSubmitReply,
  replyMention,
  replyInputRef,
  onReplyMentionSelect,
  onCloseReplyMention,
  isEditing,
  editText,
  onStartEdit,
  onCancelEdit,
  onEditChange,
  onSaveEdit,
  onDelete,
  onResolve,
}: CommentThreadProps) {
  const isOwner = userProfile && thread.authorId === userProfile.profileId;

  return (
    <Paper
      elevation={0}
      sx={{
        mb: 1.5,
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
        opacity: thread.resolved ? 0.7 : 1,
      }}
    >
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          p: 1.5,
          pb: 0,
        }}
      >
        <Box>
          <Typography variant="body2" fontWeight={600}>
            {thread.authorName}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {formatDate(thread.created)}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 0.5 }}>
          <IconButton
            size="small"
            onClick={() => {
              onResolve(!thread.resolved);
            }}
            title={thread.resolved ? 'Reopen' : 'Resolve'}
            color={thread.resolved ? 'success' : 'default'}
          >
            <CheckIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Box>
      </Box>

      {/* Content */}
      <Box sx={{ px: 1.5, py: 1 }}>
        {isEditing ? (
          <Box>
            <TextField
              size="small"
              fullWidth
              multiline
              minRows={2}
              maxRows={6}
              value={editText}
              onChange={(e) => {
                onEditChange(e.target.value);
              }}
              autoFocus
              sx={{ mb: 1 }}
            />
            <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
              <Button size="small" onClick={onCancelEdit}>
                Cancel
              </Button>
              <Button
                size="small"
                variant="contained"
                onClick={onSaveEdit}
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
                <Typography variant="body2" sx={{ opacity: 0.6, fontStyle: 'italic' }}>
                  No comment text
                </Typography>
              )}
            </Box>
            {isOwner && (
              <Box sx={{ display: 'flex', gap: 0.5, opacity: 0.6, '&:hover': { opacity: 1 } }}>
                <IconButton size="small" onClick={onStartEdit} title="Edit">
                  <EditIcon sx={{ fontSize: 14 }} />
                </IconButton>
                <IconButton size="small" onClick={onDelete} title="Delete" color="error">
                  <DeleteIcon sx={{ fontSize: 14 }} />
                </IconButton>
              </Box>
            )}
          </Box>
        )}

        {/* Reactions */}
        <ReactionDisplay
          noteId={taskId}
          threadId={thread.id}
          reactions={thread.reactions}
          targetType="thread"
          targetId={thread.id}
        />
        <Box sx={{ mt: 1 }}>
          <ReactionPicker
            noteId={taskId}
            threadId={thread.id}
            targetType="thread"
            targetId={thread.id}
          />
        </Box>
      </Box>

      {/* Replies */}
      {thread.replies.length > 0 && (
        <>
          <Divider />
          <Box sx={{ px: 1.5, py: 0.5, cursor: 'pointer' }} onClick={onToggleExpanded}>
            <Typography
              variant="caption"
              color="primary"
              sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}
            >
              {isExpanded ? (
                <ExpandLessIcon sx={{ fontSize: 14 }} />
              ) : (
                <ExpandMoreIcon sx={{ fontSize: 14 }} />
              )}
              {thread.replies.length} {thread.replies.length === 1 ? 'reply' : 'replies'}
            </Typography>
          </Box>
          <Collapse in={isExpanded}>
            <Box sx={{ pl: 2, pr: 1.5, pb: 1 }}>
              {thread.replies.map((reply) => (
                <Box key={reply.id} sx={{ py: 1, borderTop: 1, borderColor: 'divider' }}>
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
      <Box sx={{ px: 1.5, pb: 1 }}>
        {isReplying ? (
          <Box sx={{ mt: 1, position: 'relative' }}>
            <TextField
              size="small"
              fullWidth
              multiline
              minRows={2}
              maxRows={6}
              placeholder="Write a reply... (type @ to mention)"
              value={replyText}
              onChange={onReplyChange}
              inputRef={replyInputRef}
              autoFocus
              sx={{ mb: 1 }}
            />
            {replyMention?.active && (
              <MentionAutocomplete
                query={replyMention.query}
                onSelect={onReplyMentionSelect}
                onClose={onCloseReplyMention}
                anchorEl={replyInputRef.current}
              />
            )}
            <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
              <Button size="small" onClick={onCancelReply}>
                Cancel
              </Button>
              <Button
                size="small"
                variant="contained"
                onClick={onSubmitReply}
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
            onClick={onStartReply}
            sx={{ textTransform: 'none' }}
          >
            Reply
          </Button>
        )}
      </Box>
    </Paper>
  );
}
