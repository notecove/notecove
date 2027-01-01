/**
 * ChatThreadPanel
 *
 * Slack-style side panel showing a single message and its replies (gh#131:
 * start/open a thread from a message). Threads are flat - replies don't
 * nest further. Reuses CommentEditor for the reply composer, the same way
 * ChatChannelView's main composer does.
 */

import React, { useRef, useState } from 'react';
import { Box, IconButton, Typography, Button } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import {
  CommentEditor,
  type CommentDraft,
  type CommentEditorHandle,
} from '../CommentPanel/CommentEditor';
import { RichCommentContent } from '../CommentPanel/RichCommentContent';
import type { ChatMessageResponse } from '../../types/electron';

interface ChatThreadPanelProps {
  message: ChatMessageResponse;
  channelId: string;
  onClose: () => void;
  onAddReply: (messageId: string, contentJson: string) => Promise<void>;
  formatDate: (timestamp: number) => string;
  // Surfaces a reply-post failure to the user (gh#131 code review Finding #5).
  onError?: (message: string) => void;
}

export const ChatThreadPanel: React.FC<ChatThreadPanelProps> = ({
  message,
  channelId,
  onClose,
  onAddReply,
  formatDate,
  onError,
}) => {
  const [draft, setDraft] = useState<CommentDraft | null>(null);
  const editorRef = useRef<CommentEditorHandle>(null);
  const hasContent = !!draft && !draft.isEmpty;

  const handleSubmit = (): void => {
    if (!draft || draft.isEmpty) return;
    void onAddReply(message.id, draft.contentJson)
      .then(() => {
        editorRef.current?.clear();
        setDraft(null);
      })
      .catch((err: unknown) => {
        onError?.(err instanceof Error ? err.message : 'Failed to add reply');
      });
  };

  return (
    <Box
      data-testid="chat-thread-panel"
      sx={{
        width: 320,
        flexShrink: 0,
        borderLeft: 1,
        borderColor: 'divider',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 1.5,
          py: 1,
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <Typography variant="subtitle2">Thread</Typography>
        <IconButton
          data-testid="chat-thread-panel-close"
          size="small"
          aria-label="Close thread"
          onClick={onClose}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </Box>
      <Box sx={{ flex: 1, overflowY: 'auto', px: 1.5, py: 1 }}>
        <Box sx={{ pb: 1, mb: 1, borderBottom: 1, borderColor: 'divider' }}>
          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {message.authorName}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {formatDate(message.created)}
            </Typography>
          </Box>
          <RichCommentContent
            content={message.content}
            contentJson={message.contentJson}
            itemId={channelId}
            itemType="channel"
          />
        </Box>
        {message.replies.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            No replies yet.
          </Typography>
        ) : (
          message.replies.map((reply) => (
            <Box key={reply.id} data-testid="chat-thread-reply" sx={{ mb: 1.5 }}>
              <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {reply.authorName}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {formatDate(reply.created)}
                </Typography>
              </Box>
              <RichCommentContent
                content={reply.content}
                contentJson={reply.contentJson}
                itemId={channelId}
                itemType="channel"
              />
            </Box>
          ))
        )}
      </Box>
      <Box sx={{ p: 1.5, borderTop: 1, borderColor: 'divider' }}>
        <CommentEditor
          // Moves focus into the thread as soon as it opens (gh#131 code
          // review Finding - Accessibility, Informational: a keyboard/screen
          // reader user opening a thread previously landed with focus stuck
          // on whatever triggered it), mirroring CommentThreadParts.tsx's
          // autoFocus on its own newly-opened reply input.
          // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this panel opens (WCAG 2.4.3)
          autoFocus
          ref={editorRef}
          onChange={setDraft}
          onSubmit={handleSubmit}
          itemId={channelId}
          itemType="channel"
          placeholder="Reply…"
          ariaLabel="Thread reply composer"
          minRows={1}
          maxRows={6}
        />
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 0.5 }}>
          <Button
            data-testid="chat-thread-reply-submit"
            size="small"
            variant="contained"
            disabled={!hasContent}
            onClick={handleSubmit}
          >
            Reply
          </Button>
        </Box>
      </Box>
    </Box>
  );
};
