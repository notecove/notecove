/**
 * ChatChannelView
 *
 * Message view + composer for a selected chat channel (gh#131 Phase 4).
 * Slack-like: renders message history and a top-of-panel composer that
 * posts new messages. Modeled on TaskCommentsSection.tsx's message list +
 * composer structure.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Box, Button, Typography, CircularProgress, Snackbar } from '@mui/material';
import {
  CommentEditor,
  type CommentDraft,
  type CommentEditorHandle,
} from '../CommentPanel/CommentEditor';
import { ChatMessageItem } from './ChatMessageItem';
import { ChatThreadPanel } from './ChatThreadPanel';
import { ChannelHistoryView } from './ChannelHistoryView';
import { ChatChannelHeader } from './ChatChannelHeader';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';
import { useChatChannel } from '../../hooks/useChatChannel';
import type { ChatMessageResponse, ChatMessagePendingLink } from '../../types/electron';

// Mutations this view can perform on the channel's messages. Grouped into one
// object (gh#131 code review Finding - Code Smells/Structural, High: the
// component's prop list had grown to 20 flat props) since every one of these
// is required by essentially every caller/test - they're the view's core
// contract, as opposed to the optional, feature-scoped groups below.
interface ChatChannelViewActions {
  onPostMessage: (contentJson: string) => Promise<void>;
  onEditMessage: (messageId: string, contentJson: string) => Promise<void>;
  onDeleteMessage: (messageId: string) => Promise<void>;
  onRefreshPendingLink: (
    messageId: string,
    link: Pick<ChatMessagePendingLink, 'itemType' | 'itemId'>
  ) => Promise<void>;
  // Side-panel thread replies (gh#131: start/open a thread from a message).
  onAddReply?: (messageId: string, contentJson: string) => Promise<void>;
}

interface ChatChannelViewNavigation {
  onNavigateToNote?: (noteId: string, headingId?: string) => void;
  onTaskClick?: (taskId: string) => void;
}

// Controlled by App.tsx's shared historyPanelOpen state, triggered via
// Tools > View History / Cmd+Opt+H (gh#131 bug fix) - there is no
// per-channel history button in this view.
interface ChatChannelViewHistoryPanel {
  show?: boolean;
  onClose?: () => void;
}

// Back/forward navigation (gh#131 bug fix: chat panes need the same
// back/forward parity as note/task panels), forwarded to ChatChannelHeader.
interface ChatChannelViewPanelNav {
  canGoBack?: boolean;
  canGoForward?: boolean;
  onGoBack?: () => void;
  onGoForward?: () => void;
}

// Cross-channel thread navigation (gh#131 Threads nav item): App.tsx sets
// initialMessageId when a thread is selected from the global Threads list, so
// this specific channel instance opens that message's thread panel. Cleared
// via onOpened once applied, so re-selecting the same thread later still
// triggers the effect.
interface ChatChannelViewThreadNav {
  initialMessageId?: string | null;
  onOpened?: () => void;
}

interface ChatChannelViewProps {
  channelId: string;
  messages: ChatMessageResponse[];
  loading: boolean;
  actions: ChatChannelViewActions;
  navigation?: ChatChannelViewNavigation;
  historyPanel?: ChatChannelViewHistoryPanel;
  panelNav?: ChatChannelViewPanelNav;
  threadNav?: ChatChannelViewThreadNav;
  // Slack-style "new messages" divider boundary (gh#131 unread indicators):
  // render the divider above the first message newer than this. null/0
  // means "don't show a divider" (never read before, or nothing unread).
  unreadDividerBoundary?: number | null;
  // This device's own profile id. Used for: the unread divider (gh#131 bug
  // fix - it must only ever anchor on a message from another profile, since
  // a message the user just sent themselves is never "new" to them even
  // though it's newer than the boundary); and gating the Edit/Delete menu
  // items in ChatMessageItem to the message's author (gh#131 code review
  // Finding #7).
  currentAuthorId?: string | null;
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

export const ChatChannelView: React.FC<ChatChannelViewProps> = ({
  channelId,
  messages,
  loading,
  actions: { onPostMessage, onEditMessage, onDeleteMessage, onRefreshPendingLink, onAddReply },
  navigation: { onNavigateToNote, onTaskClick } = {},
  historyPanel: { show: showHistoryPanel = false, onClose: onHistoryPanelClose } = {},
  panelNav: { canGoBack, canGoForward, onGoBack, onGoForward } = {},
  threadNav: { initialMessageId: initialThreadMessageId, onOpened: onThreadOpened } = {},
  unreadDividerBoundary,
  currentAuthorId,
}) => {
  const [draft, setDraft] = useState<CommentDraft | null>(null);
  const editorRef = useRef<CommentEditorHandle>(null);
  const [activeThreadMessageId, setActiveThreadMessageId] = useState<string | null>(null);
  // Surfaces a mutation failure (post/edit/delete/refresh/reply) to the user
  // (gh#131 code review Finding #5) - the IPC handlers can resolve with
  // { success: false, error } instead of rejecting, and until now nothing
  // checked for that, so a failure was silently swallowed.
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const handleMutationError = (err: unknown, fallback: string): void => {
    setErrorMessage(err instanceof Error ? err.message : fallback);
  };
  // Screen-reader announcement for the "New messages" divider (ADR
  // accessibility.md Rule 3 + LiveAnnouncement.tsx's own documented
  // contract: a live region must already be in the DOM before its message
  // changes). The divider's own visual Box is virtualized - it is mounted
  // and unmounted as the user scrolls, so role="status"/aria-live on it
  // directly is unreliable (gh#131 ADR review). This state starts empty on
  // every mount and is set by the effect below, so the LiveAnnouncement
  // below always exists in the DOM first and only its text changes.
  const [unreadAnnouncement, setUnreadAnnouncement] = useState('');
  const { channel, updateChannel } = useChatChannel(channelId);
  const messageListRef = useRef<HTMLDivElement>(null);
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

  // Virtualized message list (gh#131 code review Finding - Performance): a
  // long-lived channel's history is unbounded, so only the visible window
  // (plus overscan) is mounted at a time, rather than every message ever
  // posted. Keyed by message id so the window follows a message even if
  // earlier messages are inserted/removed. initialRect gives a large virtual
  // viewport before the real container size is measured, so tests (JSDOM,
  // 0px container) and first paint still see nearby items instead of an
  // empty list.
  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => messageListRef.current,
    getItemKey: (index) => messages[index]?.id ?? index,
    estimateSize: () => 80,
    overscan: 5,
    initialRect: { width: 800, height: 10000 },
  });

  useEffect(() => {
    if (loading) return;
    if (scrolledForChannelRef.current === channelId) return;
    scrolledForChannelRef.current = channelId;
    if (dividerMessageId != null) {
      const dividerIndex = messages.findIndex((m) => m.id === dividerMessageId);
      if (dividerIndex >= 0) {
        virtualizer.scrollToIndex(dividerIndex, { align: 'start' });
      }
    } else if (messages.length > 0) {
      virtualizer.scrollToIndex(messages.length - 1, { align: 'end' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId, loading, dividerMessageId]);

  useEffect(() => {
    const switchedChannel = lastMessageCountRef.current.channelId !== channelId;
    const isNewMessage = !switchedChannel && messages.length > lastMessageCountRef.current.count;
    lastMessageCountRef.current = { channelId, count: messages.length };
    if (switchedChannel) {
      isNearBottomRef.current = true;
      return;
    }
    if (isNewMessage && isNearBottomRef.current && messages.length > 0) {
      virtualizer.scrollToIndex(messages.length - 1, { align: 'end' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId, messages]);

  useEffect(() => {
    setUnreadAnnouncement(dividerMessageId != null ? 'New messages' : '');
  }, [channelId, dividerMessageId]);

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
    void onPostMessage(draft.contentJson)
      .then(() => {
        editorRef.current?.clear();
        setDraft(null);
      })
      .catch((err: unknown) => handleMutationError(err, 'Failed to post message'));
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
            <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
              {virtualizer.getVirtualItems().map((vItem) => {
                const message = messages[vItem.index];
                if (!message) return null;
                return (
                  <div
                    key={vItem.key}
                    data-index={vItem.index}
                    ref={(el) => virtualizer.measureElement(el)}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${vItem.start}px)`,
                    }}
                  >
                    {message.id === dividerMessageId && (
                      <Box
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
                      onError={setErrorMessage}
                      currentAuthorId={currentAuthorId}
                      {...(onNavigateToNote ? { onOpenNote: onNavigateToNote } : {})}
                      {...(onTaskClick ? { onOpenTask: onTaskClick } : {})}
                    />
                  </div>
                );
              })}
            </div>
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
          onError={setErrorMessage}
        />
      )}
      <Snackbar
        open={errorMessage !== null}
        autoHideDuration={4000}
        onClose={() => setErrorMessage(null)}
        message={errorMessage}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />
      {/* Screen-reader-only announcements (ADR accessibility.md Rule 3):
          the Snackbar above is a purely visual toast with no aria-live of
          its own, so mutation failures get a matching announcement here
          (gh#131 ADR review). */}
      <LiveAnnouncement
        data-testid="chat-error-announcement"
        severity="error"
        message={errorMessage ?? ''}
      />
      <LiveAnnouncement data-testid="chat-unread-announcement" message={unreadAnnouncement} />
    </Box>
  );
};
