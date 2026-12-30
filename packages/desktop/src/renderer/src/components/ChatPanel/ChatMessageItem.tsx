/**
 * ChatMessageItem
 *
 * A single message in a chat channel's message view (gh#131 Phase 4). Renders
 * author/timestamp/content, an "(edited)" marker when editedAt is set, and
 * edit/delete affordances behind a "..." actions menu (gh#131 bug fix: a
 * single overflow button replaces two always-visible icon buttons). Edit
 * reuses the composer in-place (CommentEditor); delete asks for confirmation
 * via a MUI Dialog before soft-deleting, after which a "message deleted"
 * tombstone replaces the content. Modeled on CommentThread in
 * TaskCommentsSection.tsx.
 */

import React, { useState } from 'react';
import {
  Box,
  Typography,
  IconButton,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Avatar,
  AvatarGroup,
} from '@mui/material';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ForumIcon from '@mui/icons-material/Forum';
import SyncProblemIcon from '@mui/icons-material/SyncProblem';
import RefreshIcon from '@mui/icons-material/Refresh';
import { CommentEditor, type CommentDraft } from '../CommentPanel/CommentEditor';
import { RichCommentContent } from '../CommentPanel/RichCommentContent';
import type { ChatMessageResponse, ChatMessagePendingLink } from '../../types/electron';

interface ChatMessageItemProps {
  message: ChatMessageResponse;
  channelId: string;
  onEdit: (messageId: string, contentJson: string) => Promise<void>;
  onDelete: (messageId: string) => Promise<void>;
  onRefreshPendingLink: (
    messageId: string,
    link: Pick<ChatMessagePendingLink, 'itemType' | 'itemId'>
  ) => Promise<void>;
  formatDate: (timestamp: number) => string;
  onOpenNote?: (noteId: string, headingId?: string) => void;
  onOpenTask?: (taskId: string) => void;
  onOpenThread?: (messageId: string) => void;
}

export const ChatMessageItem: React.FC<ChatMessageItemProps> = ({
  message,
  channelId,
  onEdit,
  onDelete,
  onRefreshPendingLink,
  formatDate,
  onOpenNote,
  onOpenTask,
  onOpenThread,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState<CommentDraft | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [catchingUpDetailsOpen, setCatchingUpDetailsOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [menuAnchorEl, setMenuAnchorEl] = useState<HTMLElement | null>(null);
  // Dedupe thread participants by author, preserving the order each first
  // replied in - feeds the "circles with initials" summary row (gh#131).
  const uniqueReplyAuthors = Array.from(
    new Map(message.replies.map((r) => [r.authorId, r])).values()
  );

  const handleRefreshPending = (): void => {
    setRefreshing(true);
    void Promise.all(
      message.pending.map((link) =>
        onRefreshPendingLink(message.id, { itemType: link.itemType, itemId: link.itemId })
      )
    ).finally(() => setRefreshing(false));
  };

  const handleSaveEdit = (): void => {
    if (!editDraft || editDraft.isEmpty) return;
    void onEdit(message.id, editDraft.contentJson).then(() => setIsEditing(false));
  };

  const handleDeleteConfirm = (): void => {
    setDeleteConfirmOpen(false);
    void onDelete(message.id);
  };

  const handleCopyText = (): void => {
    setMenuAnchorEl(null);
    void navigator.clipboard.writeText(message.content);
  };

  const handleReplyInThread = (): void => {
    setMenuAnchorEl(null);
    onOpenThread?.(message.id);
  };

  return (
    <Box data-testid="chat-message-item" sx={{ px: 1.5, py: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {message.authorName}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {formatDate(message.created)}
        </Typography>
        {message.editedAt && (
          <Typography
            data-testid="chat-message-edited-marker"
            variant="caption"
            color="text.secondary"
          >
            (edited)
          </Typography>
        )}
        {!message.delivered && (
          <Box
            data-testid="chat-message-catching-up"
            role="button"
            tabIndex={0}
            onClick={() => setCatchingUpDetailsOpen((open) => !open)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') setCatchingUpDetailsOpen((open) => !open);
            }}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.5,
              cursor: 'pointer',
              color: 'text.secondary',
            }}
          >
            <SyncProblemIcon fontSize="inherit" />
            <Typography variant="caption">Catching up…</Typography>
          </Box>
        )}
      </Box>

      {!message.delivered && catchingUpDetailsOpen && (
        <Box
          data-testid="chat-message-catching-up-details"
          sx={{ mt: 0.5, mb: 0.5, pl: 1, borderLeft: '2px solid', borderColor: 'divider' }}
        >
          <Typography variant="caption" color="text.secondary" component="div">
            Waiting to sync:
          </Typography>
          {message.pending.map((link) => (
            <Typography
              key={`${link.itemType}:${link.itemId}`}
              variant="caption"
              color="text.secondary"
              component="div"
            >
              {link.title ?? link.itemId}
            </Typography>
          ))}
          <Button
            data-testid="chat-message-catching-up-refresh"
            size="small"
            startIcon={<RefreshIcon fontSize="small" />}
            disabled={refreshing}
            onClick={handleRefreshPending}
          >
            Refresh
          </Button>
        </Box>
      )}

      {message.deleted ? (
        <Typography
          data-testid="chat-message-deleted-placeholder"
          variant="body2"
          color="text.secondary"
          sx={{ fontStyle: 'italic' }}
        >
          Message deleted
        </Typography>
      ) : isEditing ? (
        <Box data-testid="chat-message-edit-composer">
          <CommentEditor
            initialContentJson={message.contentJson}
            onChange={setEditDraft}
            itemId={channelId}
            itemType="channel"
            // Opened by a user action; moving focus to the field is the expected behavior
            // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the edit field when it opens (WCAG 2.4.3)
            autoFocus
            minRows={1}
            maxRows={6}
          />
          <Box sx={{ display: 'flex', gap: 1, mt: 0.5 }}>
            <Button
              data-testid="chat-message-edit-submit"
              size="small"
              variant="contained"
              disabled={!editDraft || editDraft.isEmpty}
              onClick={handleSaveEdit}
            >
              Save
            </Button>
            <Button size="small" onClick={() => setIsEditing(false)}>
              Cancel
            </Button>
          </Box>
        </Box>
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
          <RichCommentContent
            content={message.content}
            contentJson={message.contentJson}
            itemId={channelId}
            itemType="channel"
            {...(onOpenNote ? { onOpenNote } : {})}
            {...(onOpenTask ? { onOpenTask } : {})}
          />
          <Box sx={{ display: 'flex', ml: 'auto' }}>
            <IconButton
              data-testid="chat-message-more-button"
              size="small"
              aria-label="Message actions"
              onClick={(e) => setMenuAnchorEl(e.currentTarget)}
            >
              <MoreVertIcon fontSize="small" />
            </IconButton>
            <Menu
              anchorEl={menuAnchorEl}
              open={!!menuAnchorEl}
              onClose={() => setMenuAnchorEl(null)}
            >
              <MenuItem
                data-testid="chat-message-edit-menu-item"
                onClick={() => {
                  setMenuAnchorEl(null);
                  setIsEditing(true);
                }}
              >
                <ListItemIcon>
                  <EditIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>Edit</ListItemText>
              </MenuItem>
              <MenuItem
                data-testid="chat-message-delete-menu-item"
                onClick={() => {
                  setMenuAnchorEl(null);
                  setDeleteConfirmOpen(true);
                }}
              >
                <ListItemIcon>
                  <DeleteIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>Delete</ListItemText>
              </MenuItem>
              <MenuItem data-testid="chat-message-copy-text-menu-item" onClick={handleCopyText}>
                <ListItemIcon>
                  <ContentCopyIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>Copy message text</ListItemText>
              </MenuItem>
              <MenuItem
                data-testid="chat-message-reply-in-thread-menu-item"
                onClick={handleReplyInThread}
              >
                <ListItemIcon>
                  <ForumIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>Reply in thread</ListItemText>
              </MenuItem>
            </Menu>
          </Box>
        </Box>
      )}

      {!message.deleted && !isEditing && message.replies.length > 0 && (
        <Box
          data-testid="chat-message-thread-row"
          role="button"
          tabIndex={0}
          onClick={() => onOpenThread?.(message.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onOpenThread?.(message.id);
          }}
          sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5, cursor: 'pointer' }}
        >
          <AvatarGroup
            max={4}
            sx={{ '& .MuiAvatar-root': { width: 20, height: 20, fontSize: '0.65rem' } }}
          >
            {uniqueReplyAuthors.map((author) => (
              <Avatar key={author.authorId} sx={{ bgcolor: 'primary.main' }}>
                {author.authorName.charAt(0).toUpperCase()}
              </Avatar>
            ))}
          </AvatarGroup>
          <Typography variant="caption" color="primary">
            {message.replies.length} {message.replies.length === 1 ? 'reply' : 'replies'}
          </Typography>
        </Box>
      )}

      <Dialog open={deleteConfirmOpen} onClose={() => setDeleteConfirmOpen(false)}>
        <DialogTitle>Delete message?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            This message will be deleted. This action cannot be undone from the chat view.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button
            data-testid="chat-message-delete-cancel-button"
            onClick={() => setDeleteConfirmOpen(false)}
          >
            Cancel
          </Button>
          <Button
            data-testid="chat-message-delete-confirm-button"
            color="error"
            onClick={handleDeleteConfirm}
          >
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};
