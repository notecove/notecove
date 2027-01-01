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

import React, { useEffect, useRef, useState } from 'react';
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
  ListItem,
  ListItemButton,
  ListItemText,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import type { ChatChannelResponse } from '../../types/electron';

interface ChatChannelListProps {
  channels: ChatChannelResponse[];
  selectedChannelId: string | null;
  onChannelSelect: (channelId: string) => void;
  onCreateChannel?: (
    name: string
  ) => Promise<{ success: boolean; channelId?: string; error?: string }>;
  onDeleteChannel?: (channelId: string) => void;
  onShowRecentlyDeleted?: () => void;
  unreadChannelIds?: Set<string>;
}

export const ChatChannelList: React.FC<ChatChannelListProps> = ({
  channels,
  selectedChannelId,
  onChannelSelect,
  onCreateChannel,
  onDeleteChannel,
  onShowRecentlyDeleted,
  unreadChannelIds,
}) => {
  const [deleteTarget, setDeleteTarget] = useState<ChatChannelResponse | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const channelNameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!createDialogOpen) return;
    const timer = setTimeout(() => {
      channelNameInputRef.current?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [createDialogOpen]);

  const handleConfirmDelete = (): void => {
    if (deleteTarget) {
      onDeleteChannel?.(deleteTarget.id);
    }
    setDeleteTarget(null);
  };

  const handleCreateClick = (): void => {
    setCreateDialogOpen(true);
    setNewChannelName('');
    setCreateError(null);
  };

  const handleCreateCancel = (): void => {
    setCreateDialogOpen(false);
    setNewChannelName('');
    setCreateError(null);
  };

  const handleCreateConfirm = async (): Promise<void> => {
    if (!onCreateChannel || !newChannelName.trim()) return;
    setCreateError(null);
    const result = await onCreateChannel(newChannelName.trim());
    if (result.success) {
      setCreateDialogOpen(false);
      setNewChannelName('');
      if (result.channelId) {
        onChannelSelect(result.channelId);
      }
    } else {
      setCreateError(result.error ?? 'Failed to create channel');
    }
  };

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', pr: 0.5 }}>
        {/* Rendered as a real h2 (ADR accessibility.md Rule 6: panel titles
            are h2) - this is the middle pane's own title, swapped in for
            NotesListPanelHeader's title the same way its sibling views are
            (gh#131 ADR review). component="h2" keeps the existing overline
            visual style while fixing the semantics, matching the explicit
            override ChannelHistoryView.tsx already uses for the same reason. */}
        <Typography
          variant="overline"
          component="h2"
          sx={{ px: 1, pt: 0.5, flex: 1, color: 'text.secondary' }}
        >
          Channels
        </Typography>
        {onCreateChannel && (
          <IconButton
            size="small"
            data-testid="chat-channel-create-button"
            onClick={handleCreateClick}
            title="Create channel"
          >
            <AddIcon fontSize="small" />
          </IconButton>
        )}
      </Box>
      {channels.length === 0 && (
        <Typography variant="body2" sx={{ px: 1, pb: 0.5, color: 'text.secondary' }}>
          No channels yet
        </Typography>
      )}
      <List data-testid="chat-channel-list" dense disablePadding>
        {channels.map((channel) => (
          // A <ul> may only directly contain <li> elements (axe "list" rule,
          // WCAG 1.3.1), and an interactive control must not nest inside
          // another (axe "nested-interactive" rule, WCAG 4.1.2) - the delete
          // IconButton used to be a child of the row's own ListItemButton, so
          // both move here: ListItem (li) is now the row's own direct List
          // child, and the IconButton is its secondaryAction, a sibling of
          // ListItemButton rather than a descendant (gh#131 ADR review).
          <ListItem
            key={channel.id}
            disablePadding
            secondaryAction={
              onDeleteChannel && (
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
              )
            }
          >
            <ListItemButton
              data-testid={`chat-channel-item-${channel.id}`}
              selected={channel.id === selectedChannelId}
              onClick={() => onChannelSelect(channel.id)}
            >
              <ListItemText primary={`# ${channel.name}`} />
              {unreadChannelIds?.has(channel.id) && (
                <Box
                  data-testid={`chat-channel-unread-dot-${channel.id}`}
                  role="img"
                  aria-label="Unread messages"
                  sx={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    bgcolor: 'error.main',
                    flexShrink: 0,
                    mr: onDeleteChannel ? 4 : 1,
                  }}
                />
              )}
            </ListItemButton>
          </ListItem>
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
      <Dialog
        open={createDialogOpen}
        onClose={handleCreateCancel}
        maxWidth="xs"
        fullWidth
        data-testid="chat-channel-create-dialog"
      >
        <DialogTitle>Create New Channel</DialogTitle>
        <DialogContent>
          <TextField
            inputRef={channelNameInputRef}
            margin="dense"
            label="Channel Name"
            fullWidth
            variant="outlined"
            value={newChannelName}
            onChange={(e) => setNewChannelName(e.target.value)}
            error={createError !== null}
            helperText={createError ?? undefined}
            data-testid="chat-channel-create-name-input"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleCreateConfirm();
              }
            }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCreateCancel}>Cancel</Button>
          <Button
            onClick={() => void handleCreateConfirm()}
            variant="contained"
            disabled={!newChannelName.trim()}
            data-testid="chat-channel-create-submit"
          >
            Create
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
};
