/**
 * ChatThreadsList
 *
 * Sidebar view of threads (messages with replies) across every channel in
 * the active SD that this profile started or replied to, Slack-style
 * (gh#131 Threads nav item). Pure presentational component, mirroring
 * ChatChannelDeletedList.tsx's "back" header style and ChatChannelList.tsx's
 * unread-dot style.
 */

import React from 'react';
import {
  Box,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import type { ChatThreadSummaryResponse } from '../../types/electron';

interface ChatThreadsListProps {
  threads: ChatThreadSummaryResponse[];
  loading: boolean;
  onThreadSelect: (channelId: string, messageId: string) => void;
  onBack: () => void;
}

// CSS noWrap/ellipsis alone can't truncate here because ListItemText sits in
// a flex row (the unread dot is its sibling) and needs an explicit min-width:
// 0 to let overflow:hidden take effect, so abbreviate the string itself as a
// backstop (gh#131 bug fix).
const MAX_PREVIEW_LENGTH = 80;

function abbreviate(text: string, maxLength: number = MAX_PREVIEW_LENGTH): string {
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

export const ChatThreadsList: React.FC<ChatThreadsListProps> = ({
  threads,
  loading,
  onThreadSelect,
  onBack,
}) => {
  return (
    <>
      <Stack direction="row" sx={{ alignItems: 'center', px: 1, py: 0.5 }}>
        <IconButton
          size="small"
          data-testid="chat-threads-back-button"
          aria-label="Back to channels"
          onClick={onBack}
        >
          <ArrowBackIcon fontSize="small" />
        </IconButton>
        <Typography variant="body2" sx={{ ml: 1 }}>
          Threads
        </Typography>
      </Stack>
      {!loading && threads.length === 0 && (
        <Typography variant="body2" sx={{ px: 1, pb: 0.5, color: 'text.secondary' }}>
          No threads yet
        </Typography>
      )}
      <List data-testid="chat-threads-list" dense disablePadding>
        {threads.map((thread) => (
          <ListItemButton
            key={thread.message.id}
            data-testid={`chat-thread-item-${thread.message.id}`}
            onClick={() => onThreadSelect(thread.channelId, thread.message.id)}
          >
            <ListItemText
              sx={{ minWidth: 0 }}
              primary={`# ${thread.channelName}`}
              secondary={abbreviate(`${thread.message.authorName}: ${thread.message.content}`)}
              slotProps={{ secondary: { noWrap: true } }}
            />
            {thread.unread && (
              <Box
                data-testid={`chat-thread-unread-dot-${thread.message.id}`}
                role="img"
                aria-label="Unread messages"
                sx={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  bgcolor: 'error.main',
                  flexShrink: 0,
                  ml: 1,
                }}
              />
            )}
          </ListItemButton>
        ))}
      </List>
    </>
  );
};
