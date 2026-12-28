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
import { Box } from '@mui/material';
import { ChatChannelList } from './ChatChannelList';
import { ChatChannelDeletedList } from './ChatChannelDeletedList';
import { useChatChannels } from '../../hooks/useChatChannels';

interface ChannelsListPanelProps {
  sdId: string | null | undefined;
  selectedChannelId: string | null;
  onChannelSelect: (channelId: string) => void;
}

export const ChannelsListPanel: React.FC<ChannelsListPanelProps> = ({
  sdId,
  selectedChannelId,
  onChannelSelect,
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

  return (
    <Box sx={{ height: '100%', overflow: 'auto' }}>
      {showRecentlyDeleted ? (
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
