/**
 * ChannelsListPanel
 *
 * Middle-pane "channel browser" (gh#131 Phase 4 UI rework). Rendered by
 * App.tsx in place of NotesListPanel when the folder tree's "Channels" nav
 * row is selected — mirroring how selecting "Recently Deleted" swaps
 * NotesListPanel into its deleted-notes view, per the originally-approved
 * mockup and [[T:h7yyar9jnejy9gcd2qz32c3n25]]'s "mirrors the existing
 * desktop Recently Deleted UI pattern" instruction.
 *
 * Wraps useChatChannels and toggles between the active list
 * (ChatChannelList) and the deleted-channels view (ChatChannelDeletedList).
 */

import React, { useState } from 'react';
import { Box, ListItemButton, ListItemText } from '@mui/material';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import { ChatChannelList } from './ChatChannelList';
import { ChatChannelDeletedList } from './ChatChannelDeletedList';
import { ChatThreadsList } from './ChatThreadsList';
import { useChatChannels } from '../../hooks/useChatChannels';
import { useChatThreads } from '../../hooks/useChatThreads';

interface ChannelsListPanelProps {
  sdId: string | null | undefined;
  selectedChannelId: string | null;
  onChannelSelect: (channelId: string) => void;
  // This device's own profile id, for scoping the Threads nav item to
  // threads this profile started or replied to (gh#131 Threads nav item).
  // Passed down from App.tsx's useChatMessages-sourced profile rather than
  // fetched again here.
  profileId?: string | null;
  // Cross-channel thread navigation (gh#131 Threads nav item): selecting a
  // thread must open its channel and that specific message's thread panel,
  // not just the channel.
  onThreadSelect?: (channelId: string, messageId: string) => void;
}

export const ChannelsListPanel: React.FC<ChannelsListPanelProps> = ({
  sdId,
  selectedChannelId,
  onChannelSelect,
  profileId,
  onThreadSelect,
}) => {
  const {
    channels,
    deletedChannels,
    createChannel,
    deleteChannel,
    restoreChannel,
    purgeChannel,
    unreadChannelIds,
  } = useChatChannels(sdId);
  const [showRecentlyDeleted, setShowRecentlyDeleted] = useState(false);
  const [showThreads, setShowThreads] = useState(false);

  const { threads, hasUnread: hasUnreadThreads } = useChatThreads(sdId, profileId);

  const handleThreadSelect = (channelId: string, messageId: string): void => {
    // Stays on the threads list after selection (gh#131 bug fix): the user
    // may want to open several threads in a row without the middle pane
    // bouncing back to the channel list each time.
    onThreadSelect?.(channelId, messageId);
  };

  return (
    <Box sx={{ height: '100%', overflow: 'auto' }}>
      <ListItemButton
        data-testid="chat-threads-nav-button"
        selected={showThreads}
        onClick={() => setShowThreads(true)}
      >
        <ForumOutlinedIcon fontSize="small" sx={{ mr: 1 }} />
        <ListItemText primary="Threads" />
        {hasUnreadThreads && (
          <Box
            data-testid="chat-threads-nav-unread-dot"
            role="img"
            aria-label="Unread threads"
            sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'error.main', flexShrink: 0 }}
          />
        )}
      </ListItemButton>
      {showThreads ? (
        <ChatThreadsList
          threads={threads}
          loading={false}
          onThreadSelect={handleThreadSelect}
          onBack={() => setShowThreads(false)}
        />
      ) : showRecentlyDeleted ? (
        <ChatChannelDeletedList
          channels={deletedChannels}
          onRestoreChannel={(channelId) => void restoreChannel(channelId)}
          onPurgeChannel={(channelId) => void purgeChannel(channelId)}
          onBack={() => setShowRecentlyDeleted(false)}
        />
      ) : (
        <ChatChannelList
          channels={channels}
          selectedChannelId={selectedChannelId}
          onChannelSelect={onChannelSelect}
          onCreateChannel={createChannel}
          onDeleteChannel={(channelId) => void deleteChannel(channelId)}
          onShowRecentlyDeleted={() => setShowRecentlyDeleted(true)}
          unreadChannelIds={unreadChannelIds}
        />
      )}
    </Box>
  );
};
