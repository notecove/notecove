/**
 * ChatMessageItem
 *
 * A single message in a chat channel's message view (gh#131 Phase 4). Renders
 * author/timestamp/content, an "(edited)" marker when editedAt is set, and
 * edit/delete affordances. Edit reuses the composer in-place (CommentEditor);
 * delete asks for confirmation via a MUI Dialog before soft-deleting, after
 * which a "message deleted" tombstone replaces the content. Modeled on
 * CommentThread in TaskCommentsSection.tsx.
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
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import { CommentEditor, type CommentDraft } from '../CommentPanel/CommentEditor';
import { RichCommentContent } from '../CommentPanel/RichCommentContent';
import type { ChatMessageResponse } from '../../types/electron';

interface ChatMessageItemProps {
  message: ChatMessageResponse;
  channelId: string;
  onEdit: (messageId: string, contentJson: string) => Promise<void>;
  onDelete: (messageId: string) => Promise<void>;
  formatDate: (timestamp: number) => string;
}

export const ChatMessageItem: React.FC<ChatMessageItemProps> = ({
  message,
  channelId,
  onEdit,
  onDelete,
  formatDate,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState<CommentDraft | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const handleSaveEdit = (): void => {
    if (!editDraft || editDraft.isEmpty) return;
    void onEdit(message.id, editDraft.contentJson).then(() => setIsEditing(false));
  };

  const handleDeleteConfirm = (): void => {
    setDeleteConfirmOpen(false);
    void onDelete(message.id);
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
      </Box>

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
          />
          <Box sx={{ display: 'flex', ml: 'auto' }}>
            <IconButton
              data-testid="chat-message-edit-button"
              size="small"
              aria-label="Edit message"
              onClick={() => setIsEditing(true)}
            >
              <EditIcon fontSize="small" />
            </IconButton>
            <IconButton
              data-testid="chat-message-delete-button"
              size="small"
              aria-label="Delete message"
              onClick={() => setDeleteConfirmOpen(true)}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Box>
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
