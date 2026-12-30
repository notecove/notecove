/**
 * ChatChannelView
 *
 * Message view + composer for a selected chat channel (gh#131 Phase 4).
 * Slack-like: renders message history and a top-of-panel composer that
 * posts new messages. Modeled on TaskCommentsSection.tsx's message list +
 * composer structure.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Box, Button, Typography, CircularProgress } from '@mui/material';
import {
  CommentEditor,
  type CommentDraft,
  type CommentEditorHandle,
} from '../CommentPanel/CommentEditor';
import { ChatMessageItem } from './ChatMessageItem';
import { ChatThreadPanel } from './ChatThreadPanel';
import { ChannelHistoryView } from './ChannelHistoryView';
import { ChatChannelHeader } from './ChatChannelHeader';
import { useChatChannel } from '../../hooks/useChatChannel';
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
  // Side-panel thread replies (gh#131: start/open a thread from a message).
  onAddReply?: (messageId: string, contentJson: string) => Promise<void>;
  onNavigateToNote?: (noteId: string, headingId?: string) => void;
  onTaskClick?: (taskId: string) => void;
  // Controlled by App.tsx's shared historyPanelOpen state, triggered via
  // Tools > View History / Cmd+Opt+H (gh#131 bug fix) - there is no
  // per-channel history button in this view.
  showHistoryPanel?: boolean;
  onHistoryPanelClose?: () => void;
  // Slack-style "new messages" divider boundary (gh#131 unread indicators):
  // render the divider above the first message newer than this. null/0
  // means "don't show a divider" (never read before, or nothing unread).
  unreadDividerBoundary?: number | null;
  // This device's own profile id (gh#131 bug fix): the divider must only ever
  // anchor on a message from another profile - a message the user just sent
  // themselves is never "new" to them, even though it's newer than the
  // boundary.
  currentAuthorId?: string | null;
  // Back/forward navigation (gh#131 bug fix: chat panes need the same
  // back/forward parity as note/task panels), forwarded to ChatChannelHeader.
  canGoBack?: boolean | undefined;
  canGoForward?: boolean | undefined;
  onGoBack?: (() => void) | undefined;
  onGoForward?: (() => void) | undefined;
  // Cross-channel thread navigation (gh#131 Threads nav item): App.tsx sets
  // this when a thread is selected from the global Threads list, so this
  // specific channel instance opens that message's thread panel. Cleared via
  // onThreadOpened once applied, so re-selecting the same thread later still
  // triggers the effect.
  initialThreadMessageId?: string | null;
  onThreadOpened?: () => void;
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
  onAddReply,
  onNavigateToNote,
  onTaskClick,
  showHistoryPanel = false,
  onHistoryPanelClose,
  unreadDividerBoundary,
  currentAuthorId,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  initialThreadMessageId,
  onThreadOpened,
}) => {
  const [draft, setDraft] = useState<CommentDraft | null>(null);
  const editorRef = useRef<CommentEditorHandle>(null);
  const [activeThreadMessageId, setActiveThreadMessageId] = useState<string | null>(null);
  const { channel, updateChannel } = useChatChannel(channelId);
  const messageListRef = useRef<HTMLDivElement>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  // Tracks which channel we've already done the open-scroll for, so a new
  // message arriving in an already-open channel doesn't yank the user's
  // scroll position back down (gh#131 bug fix: scroll to bottom/divider on
  // open, but only once per channel open).
  const scrolledForChannelRef = useRef<string | null>(null);
  // Live "stick to bottom" (gh#131 feature): while a channel is open, keep
  // following new messages down - but only if the user hasn't scrolled up to
  // read history, so an incoming message doesn't yank them away from what
  // they're reading.
  const isNearBottomRef = useRef(true);
  const lastMessageCountRef = useRef<{ channelId: string; count: number }>({
    channelId,
    count: messages.length,
  });
  const STICK_TO_BOTTOM_THRESHOLD_PX = 80;

  const handleMessageListScroll = (): void => {
    const container = messageListRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    isNearBottomRef.current = distanceFromBottom <= STICK_TO_BOTTOM_THRESHOLD_PX;
  };

  const hasContent = !!draft && !draft.isEmpty;

  const dividerMessageId =
    unreadDividerBoundary != null && unreadDividerBoundary > 0
      ? (messages.find((m) => m.created > unreadDividerBoundary && m.authorId !== currentAuthorId)
          ?.id ?? null)
      : null;

  useEffect(() => {
    if (loading) return;
    if (scrolledForChannelRef.current === channelId) return;
    scrolledForChannelRef.current = channelId;
    if (dividerRef.current) {
      dividerRef.current.scrollIntoView({ block: 'start' });
    } else if (messageListRef.current) {
      messageListRef.current.scrollTop = messageListRef.current.scrollHeight;
    }
  }, [channelId, loading, dividerMessageId]);

  useEffect(() => {
    const container = messageListRef.current;
    const switchedChannel = lastMessageCountRef.current.channelId !== channelId;
    const isNewMessage = !switchedChannel && messages.length > lastMessageCountRef.current.count;
    lastMessageCountRef.current = { channelId, count: messages.length };
    if (switchedChannel) {
      isNearBottomRef.current = true;
      return;
    }
    if (isNewMessage && isNearBottomRef.current && container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [channelId, messages]);

  useEffect(() => {
    if (initialThreadMessageId == null) return;
    setActiveThreadMessageId(initialThreadMessageId);
    onThreadOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialThreadMessageId]);

  useEffect(() => {
    if (activeThreadMessageId == null) return;
    void window.electronAPI.chatChannel.markThreadRead(activeThreadMessageId);
  }, [activeThreadMessageId]);

  const handleSubmit = (): void => {
    if (!draft || draft.isEmpty) return;
    void onPostMessage(draft.contentJson).then(() => {
      editorRef.current?.clear();
      setDraft(null);
    });
  };

  const activeThreadMessage =
    activeThreadMessageId != null
      ? (messages.find((m) => m.id === activeThreadMessageId) ?? null)
      : null;

  return (
    <Box sx={{ display: 'flex', height: '100%' }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
        <ChatChannelHeader
          channel={channel}
          onUpdate={updateChannel}
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          onGoBack={onGoBack}
          onGoForward={onGoForward}
        />
        {showHistoryPanel && (
          <ChannelHistoryView
            channelId={channelId}
            onClose={onHistoryPanelClose ?? ((): void => {})}
          />
        )}
        <Box
          ref={messageListRef}
          data-testid="chat-message-list"
          onScroll={handleMessageListScroll}
          sx={{ flex: 1, overflowY: 'auto' }}
        >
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
              <React.Fragment key={message.id}>
                {message.id === dividerMessageId && (
                  <Box
                    ref={dividerRef}
                    data-testid="chat-unread-divider"
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      px: 2,
                      py: 0.5,
                      '&::before, &::after': {
                        content: '""',
                        flex: 1,
                        borderBottom: 1,
                        borderColor: 'error.main',
                      },
                    }}
                  >
                    <Typography
                      variant="caption"
                      sx={{ px: 1, color: 'error.main', fontWeight: 'medium' }}
                    >
                      New messages
                    </Typography>
                  </Box>
                )}
                <ChatMessageItem
                  message={message}
                  channelId={channelId}
                  onEdit={onEditMessage}
                  onDelete={onDeleteMessage}
                  onRefreshPendingLink={onRefreshPendingLink}
                  formatDate={formatDate}
                  onOpenThread={setActiveThreadMessageId}
                  {...(onNavigateToNote ? { onOpenNote: onNavigateToNote } : {})}
                  {...(onTaskClick ? { onOpenTask: onTaskClick } : {})}
                />
              </React.Fragment>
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
      {activeThreadMessage && onAddReply && (
        <ChatThreadPanel
          message={activeThreadMessage}
          channelId={channelId}
          onClose={() => setActiveThreadMessageId(null)}
          onAddReply={onAddReply}
          formatDate={formatDate}
        />
      )}
    </Box>
  );
};
