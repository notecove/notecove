/**
 * ChatChannelDeletedList
 *
 * "Recently Deleted" view for soft-deleted chat channels (gh#131 Phase 4,
 * [[T:h7yyar9jnejy9gcd2qz32c3n25]]). Lets the user restore a channel back to
 * the active list, or permanently delete (purge) it for good. Pure
 * presentational component, mirroring ChatChannelList.tsx's style.
 */

import React, { useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  List,
  ListItem,
  ListItemSecondaryAction,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import RestoreIcon from '@mui/icons-material/Restore';
import DeleteForeverIcon from '@mui/icons-material/DeleteForever';
import type { ChatChannelResponse } from '../../types/electron';

interface ChatChannelDeletedListProps {
  channels: ChatChannelResponse[];
  onRestoreChannel: (channelId: string) => void;
  onPurgeChannel: (channelId: string) => void;
  onBack: () => void;
}

export const ChatChannelDeletedList: React.FC<ChatChannelDeletedListProps> = ({
  channels,
  onRestoreChannel,
  onPurgeChannel,
  onBack,
}) => {
  const [purgeTarget, setPurgeTarget] = useState<ChatChannelResponse | null>(null);

  const handleConfirmPurge = (): void => {
    if (purgeTarget) {
      onPurgeChannel(purgeTarget.id);
    }
    setPurgeTarget(null);
  };

  return (
    <>
      <Stack direction="row" sx={{ alignItems: 'center', px: 1, py: 0.5 }}>
        <IconButton
          size="small"
          data-testid="chat-channel-recently-deleted-back-button"
          aria-label="Back to channels"
          onClick={onBack}
        >
          <ArrowBackIcon fontSize="small" />
        </IconButton>
        {/* Rendered as a real h2 (ADR accessibility.md Rule 6: panel titles
            are h2) - this is the middle pane's own title while the Recently
            Deleted view is active (gh#131 ADR review). */}
        <Typography variant="body2" component="h2" sx={{ ml: 1 }}>
          Recently Deleted
        </Typography>
      </Stack>
      <List data-testid="chat-channel-recently-deleted-list" dense disablePadding>
        {channels.map((channel) => (
          <ListItem key={channel.id} data-testid={`chat-channel-deleted-item-${channel.id}`}>
            <ListItemText primary={`# ${channel.name}`} />
            <ListItemSecondaryAction>
              <IconButton
                edge="end"
                size="small"
                data-testid={`chat-channel-restore-button-${channel.id}`}
                aria-label={`Restore ${channel.name}`}
                onClick={() => onRestoreChannel(channel.id)}
              >
                <RestoreIcon fontSize="small" />
              </IconButton>
              <IconButton
                edge="end"
                size="small"
                data-testid={`chat-channel-purge-button-${channel.id}`}
                aria-label={`Delete ${channel.name} permanently`}
                onClick={() => setPurgeTarget(channel)}
              >
                <DeleteForeverIcon fontSize="small" />
              </IconButton>
            </ListItemSecondaryAction>
          </ListItem>
        ))}
      </List>
      <Dialog open={purgeTarget !== null} onClose={() => setPurgeTarget(null)}>
        <DialogTitle>Delete channel permanently</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Permanently delete &quot;{purgeTarget?.name}&quot;? This cannot be undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPurgeTarget(null)}>Cancel</Button>
          <Button onClick={handleConfirmPurge} color="error">
            Delete Permanently
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
};
