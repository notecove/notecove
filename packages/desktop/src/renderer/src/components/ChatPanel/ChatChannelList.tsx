/**
 * ChatChannelList
 *
 * Sidebar list of chat channels for the active SD (gh#131 Phase 4). Pure
 * presentational component over useChatChannels.ts's channel list.
 *
 * Also hosts the per-channel delete action (soft-delete, with a confirm
 * dialog) and the entry point into the "Recently Deleted" channels view
 * ([[T:h7yyar9jnejy9gcd2qz32c3n25]]).
 */

import React, { useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  List,
  ListItemButton,
  ListItemSecondaryAction,
  ListItemText,
  Typography,
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import type { ChatChannelResponse } from '../../types/electron';

interface ChatChannelListProps {
  channels: ChatChannelResponse[];
  selectedChannelId: string | null;
  onChannelSelect: (channelId: string) => void;
  onDeleteChannel?: (channelId: string) => void;
  onShowRecentlyDeleted?: () => void;
}

export const ChatChannelList: React.FC<ChatChannelListProps> = ({
  channels,
  selectedChannelId,
  onChannelSelect,
  onDeleteChannel,
  onShowRecentlyDeleted,
}) => {
  const [deleteTarget, setDeleteTarget] = useState<ChatChannelResponse | null>(null);

  const handleConfirmDelete = (): void => {
    if (deleteTarget) {
      onDeleteChannel?.(deleteTarget.id);
    }
    setDeleteTarget(null);
  };

  return (
    <>
      <Typography
        variant="overline"
        sx={{ px: 1, pt: 0.5, display: 'block', color: 'text.secondary' }}
      >
        Channels
      </Typography>
      {channels.length === 0 && (
        <Typography variant="body2" sx={{ px: 1, pb: 0.5, color: 'text.secondary' }}>
          No channels yet
        </Typography>
      )}
      <List data-testid="chat-channel-list" dense disablePadding>
        {channels.map((channel) => (
          <ListItemButton
            key={channel.id}
            data-testid={`chat-channel-item-${channel.id}`}
            selected={channel.id === selectedChannelId}
            onClick={() => onChannelSelect(channel.id)}
          >
            <ListItemText primary={`# ${channel.name}`} />
            {onDeleteChannel && (
              <ListItemSecondaryAction>
                <IconButton
                  edge="end"
                  size="small"
                  data-testid={`chat-channel-delete-button-${channel.id}`}
                  aria-label={`Delete ${channel.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeleteTarget(channel);
                  }}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </ListItemSecondaryAction>
            )}
          </ListItemButton>
        ))}
      </List>
      {onShowRecentlyDeleted && (
        <Box sx={{ px: 1, py: 0.5 }}>
          <Button
            data-testid="chat-channel-recently-deleted-toggle"
            size="small"
            onClick={onShowRecentlyDeleted}
          >
            Recently Deleted
          </Button>
        </Box>
      )}
      <Dialog open={deleteTarget !== null} onClose={() => setDeleteTarget(null)}>
        <DialogTitle>Delete channel</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Delete &quot;{deleteTarget?.name}&quot;? It will be moved to Recently Deleted.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteTarget(null)}>Cancel</Button>
          <Button onClick={handleConfirmDelete} color="error">
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
};
