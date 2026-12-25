/**
 * ChatChannelList
 *
 * Sidebar list of chat channels for the active SD (gh#131 Phase 4). Pure
 * presentational component over useChatChannels.ts's channel list.
 */

import React from 'react';
import { List, ListItemButton, ListItemText } from '@mui/material';
import type { ChatChannelResponse } from '../../types/electron';

interface ChatChannelListProps {
  channels: ChatChannelResponse[];
  selectedChannelId: string | null;
  onChannelSelect: (channelId: string) => void;
}

export const ChatChannelList: React.FC<ChatChannelListProps> = ({
  channels,
  selectedChannelId,
  onChannelSelect,
}) => {
  return (
    <List data-testid="chat-channel-list" dense disablePadding>
      {channels.map((channel) => (
        <ListItemButton
          key={channel.id}
          data-testid={`chat-channel-item-${channel.id}`}
          selected={channel.id === selectedChannelId}
          onClick={() => onChannelSelect(channel.id)}
        >
          <ListItemText primary={`# ${channel.name}`} />
        </ListItemButton>
      ))}
    </List>
  );
};
