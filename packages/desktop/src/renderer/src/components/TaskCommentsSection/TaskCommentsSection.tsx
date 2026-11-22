/**
 * Task Comments Section
 *
 * Displays and manages comments for a task.
 * Simplified version of CommentPanel focused on document-level discussions.
 */

import { useState, useEffect, useId, useRef, forwardRef, useImperativeHandle } from 'react';
import {
  Box,
  Typography,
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
} from '@mui/icons-material';
import { commentPlainText } from '@notecove/shared/comments';
import { RichCommentContent } from '../CommentPanel/RichCommentContent';
import { ReactionPicker } from '../CommentPanel/ReactionPicker';
import { ReactionDisplay } from '../CommentPanel/ReactionDisplay';
import {
  CommentEditor,
  type CommentDraft,
  type CommentEditorHandle,
} from '../CommentPanel/CommentEditor';
import { useAutoExpandedThreads } from '../CommentPanel/useAutoExpandedThreads';
import { useTaskComments, type ThreadWithDetails } from './useTaskComments';
import { notifyUnsavedComment } from '../../utils/unsaved-comment-state';
import { useNow } from '../../hooks/useNow';

interface TaskCommentsSectionProps {
  taskId: string;
  onCommentCountChange?: (count: number) => void;
  /** Navigate from a note/task chip in a comment (enables "Open" in its context menu) */
  onOpenNote?: (noteId: string, headingId?: string) => void;
  onOpenTask?: (taskId: string) => void;
}

export interface TaskCommentsSectionHandle {
  /** True if a new comment, reply, or edit draft has unsubmitted text. */
  hasUnsavedDraft: () => boolean;
}

export const TaskCommentsSection = forwardRef<TaskCommentsSectionHandle, TaskCommentsSectionProps>(
  function TaskCommentsSection({ taskId, onCommentCountChange, onOpenNote, onOpenTask }, ref) {
    const {
      threads,
      loading,
      error,
      userProfile,
      addComment,
      addReply,
      updateComment,
      deleteComment,
    } = useTaskComments(taskId);

    const [newDraft, setNewDraft] = useState<CommentDraft | null>(null);
    const newEditorRef = useRef<CommentEditorHandle>(null);
    const newHasContent = newDraft !== null && !newDraft.isEmpty;

    const [replyingTo, setReplyingTo] = useState<string | null>(null);
    const [replyDraft, setReplyDraft] = useState<CommentDraft | null>(null);
    const replyHasContent = replyDraft !== null && !replyDraft.isEmpty;

    const [editingId, setEditingId] = useState<string | null>(null);
    const [editDraft, setEditDraft] = useState<CommentDraft | null>(null);
    const editHasContent = editDraft !== null && !editDraft.isEmpty;

    const { expandedThreads, toggleExpanded } = useAutoExpandedThreads(threads);
    const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

    // Stable instance ID for unsaved-comment-state registry
    const instanceId = useId();

    // Register/unregister unsaved content in the global close guard registry
    useEffect(() => {
      notifyUnsavedComment(instanceId, newHasContent || replyHasContent || editHasContent);
      return () => {
        notifyUnsavedComment(instanceId, false);
      };
    }, [instanceId, newHasContent, replyHasContent, editHasContent]);

    useImperativeHandle(
      ref,
      () => ({
        hasUnsavedDraft: () => newHasContent || replyHasContent || editHasContent,
      }),
      [newHasContent, replyHasContent, editHasContent]
    );

    // Ticks on an interval so relative times below stay fresh while mounted.
    const now = useNow();

    // Format date for display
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

    const handleSubmitComment = async () => {
      if (!newDraft || newDraft.isEmpty) return;
      try {
        await addComment(newDraft.contentJson);
        newEditorRef.current?.clear();
        setNewDraft(null);
      } catch {
        // Error already logged in hook
      }
    };

    const handleSubmitReply = async (threadId: string) => {
      if (!replyDraft || replyDraft.isEmpty) return;
      try {
        await addReply(threadId, replyDraft.contentJson);
        setReplyDraft(null);
        setReplyingTo(null);
      } catch {
        // Error already logged in hook
      }
    };

    const handleSaveEdit = async (threadId: string) => {
      if (!editDraft || editDraft.isEmpty) return;
      try {
        await updateComment(threadId, editDraft.contentJson);
        setEditingId(null);
        setEditDraft(null);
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

    const visibleThreads = threads;

    useEffect(() => {
      onCommentCountChange?.(threads.length);
    }, [threads.length, onCommentCountChange]);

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
        <Typography
          variant="subtitle2"
          gutterBottom
          sx={{
            color: 'text.secondary',
          }}
        >
          Discussion ({threads.length})
        </Typography>

        {/* New comment input */}
        <Box sx={{ mb: 2 }}>
          <CommentEditor
            ref={newEditorRef}
            onChange={setNewDraft}
            onSubmit={() => void handleSubmitComment()}
            itemId={taskId}
            placeholder="Add a comment... (@ mention, :emoji:, [[ link)"
            ariaLabel="Add a comment"
            minRows={2}
            maxRows={6}
            sx={{ mb: 1 }}
          />
          <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button
              size="small"
              variant="contained"
              onClick={() => void handleSubmitComment()}
              disabled={!newHasContent}
            >
              Comment
            </Button>
          </Box>
        </Box>

        {/* Comment threads */}
        {threads.length === 0 ? (
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              textAlign: 'center',
              py: 2,
            }}
          >
            No comments yet. Start the discussion!
          </Typography>
        ) : (
          visibleThreads.map((thread) => (
            <CommentThread
              key={thread.id}
              onOpenNote={onOpenNote}
              onOpenTask={onOpenTask}
              taskId={taskId}
              thread={thread}
              userProfile={userProfile}
              formatDate={formatDate}
              isExpanded={expandedThreads.has(thread.id)}
              onToggleExpanded={() => {
                toggleExpanded(thread.id);
              }}
              isReplying={replyingTo === thread.id}
              replyHasContent={replyHasContent}
              onReplyDraftChange={setReplyDraft}
              onStartReply={() => {
                setReplyingTo(thread.id);
              }}
              onCancelReply={() => {
                setReplyingTo(null);
                setReplyDraft(null);
              }}
              onSubmitReply={() => void handleSubmitReply(thread.id)}
              isEditing={editingId === thread.id}
              editHasContent={editHasContent}
              onEditDraftChange={setEditDraft}
              onStartEdit={() => {
                setEditingId(thread.id);
                setEditDraft(null);
              }}
              onCancelEdit={() => {
                setEditingId(null);
                setEditDraft(null);
              }}
              onSaveEdit={() => void handleSaveEdit(thread.id)}
              onDelete={() => {
                setDeleteConfirmId(thread.id);
              }}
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
);

// Individual comment thread component
interface CommentThreadProps {
  taskId: string;
  thread: ThreadWithDetails;
  userProfile: { profileId: string; username: string; handle: string } | null;
  formatDate: (timestamp: number) => string;
  isExpanded: boolean;
  onToggleExpanded: () => void;
  isReplying: boolean;
  replyHasContent: boolean;
  onReplyDraftChange: (draft: CommentDraft) => void;
  onStartReply: () => void;
  onCancelReply: () => void;
  onSubmitReply: () => void;
  isEditing: boolean;
  editHasContent: boolean;
  onEditDraftChange: (draft: CommentDraft) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onDelete: () => void;
  onOpenNote?: ((noteId: string, headingId?: string) => void) | undefined;
  onOpenTask?: ((taskId: string) => void) | undefined;
}

function CommentThread({
  taskId,
  thread,
  userProfile,
  formatDate,
  isExpanded,
  onToggleExpanded,
  isReplying,
  replyHasContent,
  onReplyDraftChange,
  onStartReply,
  onCancelReply,
  onSubmitReply,
  isEditing,
  editHasContent,
  onEditDraftChange,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  onOpenNote,
  onOpenTask,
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
        overflow: 'hidden',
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
          <Typography
            variant="body2"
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
      </Box>

      {/* Content */}
      <Box sx={{ px: 1.5, py: 1 }}>
        {isEditing ? (
          <Box>
            <CommentEditor
              initialContentJson={thread.contentJson}
              initialText={thread.content}
              onChange={onEditDraftChange}
              onSubmit={onSaveEdit}
              onEscape={onCancelEdit}
              itemId={taskId}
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
              <Button size="small" onClick={onCancelEdit}>
                Cancel
              </Button>
              <Button
                size="small"
                variant="contained"
                onClick={onSaveEdit}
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
      <Box sx={{ px: 1.5, pb: 1 }}>
        {isReplying ? (
          <Box sx={{ mt: 1 }}>
            <CommentEditor
              onChange={onReplyDraftChange}
              onSubmit={onSubmitReply}
              onEscape={onCancelReply}
              itemId={taskId}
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
              <Button size="small" onClick={onCancelReply}>
                Cancel
              </Button>
              <Button
                size="small"
                variant="contained"
                onClick={onSubmitReply}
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
