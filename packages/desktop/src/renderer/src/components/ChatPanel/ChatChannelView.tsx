/**
 * ChatChannelView
 *
 * Message view + composer for a selected chat channel (gh#131 Phase 4).
 * Slack-like: renders message history and a top-of-panel composer that
 * posts new messages. Modeled on TaskCommentsSection.tsx's message list +
 * composer structure.
 */

import React, { useRef, useState } from 'react';
import { Box, Button, IconButton, Typography, CircularProgress } from '@mui/material';
import HistoryIcon from '@mui/icons-material/History';
import {
  CommentEditor,
  type CommentDraft,
  type CommentEditorHandle,
} from '../CommentPanel/CommentEditor';
import { ChatMessageItem } from './ChatMessageItem';
import { ChannelHistoryView } from './ChannelHistoryView';
import type { ChatMessageResponse, ChatMessagePendingLink } from '../../types/electron';

interface ChatChannelViewProps {
  channelId: string;
  messages: ChatMessageResponse[];
  loading: boolean;
  onPostMessage: (contentJson: string) => Promise<void>;
  onEditMessage: (messageId: string, contentJson: string) => Promise<void>;
  onDeleteMessage: (messageId: string) => Promise<void>;
  onRefreshPendingLink: (
    messageId: string,
    link: Pick<ChatMessagePendingLink, 'itemType' | 'itemId'>
  ) => Promise<void>;
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

export const ChatChannelView: React.FC<ChatChannelViewProps> = ({
  channelId,
  messages,
  loading,
  onPostMessage,
  onEditMessage,
  onDeleteMessage,
  onRefreshPendingLink,
}) => {
  const [draft, setDraft] = useState<CommentDraft | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const editorRef = useRef<CommentEditorHandle>(null);

  const hasContent = !!draft && !draft.isEmpty;

  const handleSubmit = (): void => {
    if (!draft || draft.isEmpty) return;
    void onPostMessage(draft.contentJson).then(() => {
      editorRef.current?.clear();
      setDraft(null);
    });
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'flex-end',
          p: 0.5,
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <IconButton
          data-testid="chat-channel-history-button"
          size="small"
          title="Channel history"
          onClick={() => setHistoryOpen(true)}
        >
          <HistoryIcon fontSize="small" />
        </IconButton>
      </Box>
      {historyOpen && (
        <ChannelHistoryView channelId={channelId} onClose={() => setHistoryOpen(false)} />
      )}
      <Box data-testid="chat-message-list" sx={{ flex: 1, overflowY: 'auto' }}>
        {loading && messages.length === 0 ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
            <CircularProgress size={20} />
          </Box>
        ) : messages.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
            No messages yet.
          </Typography>
        ) : (
          messages.map((message) => (
            <ChatMessageItem
              key={message.id}
              message={message}
              channelId={channelId}
              onEdit={onEditMessage}
              onDelete={onDeleteMessage}
              onRefreshPendingLink={onRefreshPendingLink}
              formatDate={formatDate}
            />
          ))
        )}
      </Box>

      <Box
        data-testid="chat-message-composer"
        sx={{ p: 1.5, borderTop: 1, borderColor: 'divider' }}
      >
        <CommentEditor
          ref={editorRef}
          onChange={setDraft}
          onSubmit={handleSubmit}
          itemId={channelId}
          itemType="channel"
          placeholder="Message this channel…"
          ariaLabel="Chat message composer"
          minRows={1}
          maxRows={6}
        />
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 0.5 }}>
          <Button
            data-testid="chat-message-composer-submit"
            size="small"
            variant="contained"
            disabled={!hasContent}
            onClick={handleSubmit}
          >
            Send
          </Button>
        </Box>
      </Box>
    </Box>
  );
};
