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
  Popover,
} from '@mui/material';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ForumIcon from '@mui/icons-material/Forum';
import SyncProblemIcon from '@mui/icons-material/SyncProblem';
import RefreshIcon from '@mui/icons-material/Refresh';
import AddReactionOutlinedIcon from '@mui/icons-material/AddReactionOutlined';
import { CommentEditor, type CommentDraft } from '../CommentPanel/CommentEditor';
import { RichCommentContent } from '../CommentPanel/RichCommentContent';
import { ChatReactionDisplay } from './ChatReactionDisplay';
import { ChatReactionPicker } from './ChatReactionPicker';
import type {
  ChatMessageResponse,
  ChatMessagePendingLink,
  ChatMessageReactionResponse,
  ChatMessageReplyResponse,
} from '../../types/electron';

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
  // Surfaces a mutation failure (edit/delete/refresh) to the user (gh#131
  // code review Finding #5) - without this, a rejected onEdit/onDelete/
  // onRefreshPendingLink call was an unhandled promise rejection the user
  // never saw.
  onError?: (message: string) => void;
  // This device's own profile id (gh#131 code review Finding #7): gates the
  // Edit/Delete menu items to the message's author. The IPC/CLI handlers
  // enforce this server-side regardless, but without this the menu offered
  // Edit/Delete on every message, which always failed for anything but your
  // own.
  currentAuthorId?: string | null | undefined;
}

const ChatMessageItemBase: React.FC<ChatMessageItemProps> = ({
  message,
  channelId,
  onEdit,
  onDelete,
  onRefreshPendingLink,
  formatDate,
  onOpenNote,
  onOpenTask,
  onOpenThread,
  onError,
  currentAuthorId,
}) => {
  const isOwnMessage = currentAuthorId != null && currentAuthorId === message.authorId;
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState<CommentDraft | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [catchingUpDetailsOpen, setCatchingUpDetailsOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [menuAnchorEl, setMenuAnchorEl] = useState<HTMLElement | null>(null);
  const [reactionPickerAnchorEl, setReactionPickerAnchorEl] = useState<HTMLElement | null>(null);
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
    )
      .catch((err: unknown) => {
        onError?.(err instanceof Error ? err.message : 'Failed to refresh pending link');
      })
      .finally(() => setRefreshing(false));
  };

  const handleSaveEdit = (): void => {
    if (!editDraft || editDraft.isEmpty) return;
    void onEdit(message.id, editDraft.contentJson)
      .then(() => setIsEditing(false))
      .catch((err: unknown) => {
        onError?.(err instanceof Error ? err.message : 'Failed to edit message');
      });
  };

  const handleDeleteConfirm = (): void => {
    setDeleteConfirmOpen(false);
    void onDelete(message.id).catch((err: unknown) => {
      onError?.(err instanceof Error ? err.message : 'Failed to delete message');
    });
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
              data-testid="chat-message-react-button"
              size="small"
              aria-label="Add reaction"
              onClick={(e) => setReactionPickerAnchorEl(e.currentTarget)}
            >
              <AddReactionOutlinedIcon fontSize="small" />
            </IconButton>
            <Popover
              open={!!reactionPickerAnchorEl}
              anchorEl={reactionPickerAnchorEl}
              onClose={() => setReactionPickerAnchorEl(null)}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
            >
              <Box sx={{ p: 0.5 }}>
                <ChatReactionPicker
                  channelId={channelId}
                  messageId={message.id}
                  targetType="message"
                  targetId={message.id}
                  onReactionAdded={() => setReactionPickerAnchorEl(null)}
                />
              </Box>
            </Popover>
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
              {isOwnMessage && (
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
              )}
              {isOwnMessage && (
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
              )}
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

      {!message.deleted && !isEditing && (
        <ChatReactionDisplay
          channelId={channelId}
          messageId={message.id}
          reactions={message.reactions}
          targetType="message"
          targetId={message.id}
        />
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

function pendingAreEqual(prev: ChatMessagePendingLink[], next: ChatMessagePendingLink[]): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  return prev.every((p, i) => {
    const n = next[i];
    return (
      n !== undefined && p.itemType === n.itemType && p.itemId === n.itemId && p.title === n.title
    );
  });
}

function reactionsAreEqual(
  prev: ChatMessageReactionResponse[],
  next: ChatMessageReactionResponse[]
): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  return prev.every((p, i) => {
    const n = next[i];
    return n !== undefined && p.id === n.id && p.emoji === n.emoji;
  });
}

function repliesAreEqual(
  prev: ChatMessageReplyResponse[],
  next: ChatMessageReplyResponse[]
): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  // Only authorId/authorName and the count affect this component's own
  // render (the thread-row avatar stack and "N replies" label) - reply
  // content/edits only show up in ChatThreadPanel, which gets the same
  // message object directly.
  return prev.every((r, i) => {
    const n = next[i];
    return n !== undefined && r.authorId === n.authorId && r.authorName === n.authorName;
  });
}

// useChatMessages' load() replaces the whole message array with freshly
// deserialized objects on every reload (gh#131 code review Finding -
// Performance) - no ChatMessageResponse reference ever survives a poll. A
// plain React.memo would therefore still re-render every item on every
// reload; this comparator looks past reference identity at the fields this
// component actually renders (mirrors noteItemAreEqual in
// DraggableNoteItem.tsx).
export function chatMessageItemAreEqual(
  prev: ChatMessageItemProps,
  next: ChatMessageItemProps
): boolean {
  if (prev.message !== next.message) {
    const p = prev.message;
    const n = next.message;
    if (
      p.id !== n.id ||
      p.authorId !== n.authorId ||
      p.authorName !== n.authorName ||
      p.created !== n.created ||
      p.editedAt !== n.editedAt ||
      p.delivered !== n.delivered ||
      p.deleted !== n.deleted ||
      p.content !== n.content ||
      p.contentJson !== n.contentJson ||
      !pendingAreEqual(p.pending, n.pending) ||
      !repliesAreEqual(p.replies, n.replies) ||
      !reactionsAreEqual(p.reactions, n.reactions)
    ) {
      return false;
    }
  }
  return (
    prev.channelId === next.channelId &&
    prev.onEdit === next.onEdit &&
    prev.onDelete === next.onDelete &&
    prev.onRefreshPendingLink === next.onRefreshPendingLink &&
    prev.formatDate === next.formatDate &&
    prev.onOpenNote === next.onOpenNote &&
    prev.onOpenTask === next.onOpenTask &&
    prev.onOpenThread === next.onOpenThread &&
    prev.onError === next.onError &&
    prev.currentAuthorId === next.currentAuthorId
  );
}

export const ChatMessageItem = React.memo(ChatMessageItemBase, chatMessageItemAreEqual);
