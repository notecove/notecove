/**
 * Chat Channel Data Types (gh#131 Phase 4)
 *
 * Mirrors the response shapes built by chat-channel-response.ts and
 * chat-message-response.ts for both the
 * CLI-server REST routes and the desktop chatChannel:* IPC handlers.
 */

/**
 * Chat channel metadata
 */
export interface ChatChannelResponse {
  id: string;
  sdId: string;
  name: string;
  participants: string[];
  pinnedLinkId: string | null;
  description: string | null;
  deleted: boolean;
  created: number;
  modified: number;
}

/**
 * Reply to a chat message
 */
export interface ChatMessageReplyResponse {
  id: string;
  messageId: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  contentJson: string | null;
  created: number;
  modified: number;
}

/**
 * Reaction to a chat message
 */
export interface ChatMessageReactionResponse {
  id: string;
  targetType: 'message' | 'reply';
  targetId: string;
  emoji: string;
  authorId: string;
  authorName: string;
  created: number;
}

/**
 * One embedded link a not-yet-delivered message is "catching up" on
 */
export interface ChatMessagePendingLink {
  itemType: 'note' | 'task' | 'folder';
  itemId: string;
  title: string | null;
}

/**
 * Chat message, with its replies/reactions and delivery status for embedded links
 */
export interface ChatMessageResponse {
  id: string;
  channelId: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  contentJson: string | null;
  created: number;
  modified: number;
  editedAt?: number;
  deleted: boolean;
  deletedAt: number | null;
  delivered: boolean;
  pending: ChatMessagePendingLink[];
  replies: ChatMessageReplyResponse[];
  reactions: ChatMessageReactionResponse[];
}

/**
 * Author identity supplied by the renderer when posting a message or reply
 */
export interface ChatAuthorInput {
  authorId: string;
  authorName: string;
  authorHandle: string;
}

/**
 * A thread (root message + replies) this profile started or replied to,
 * for the global Threads nav item (gh#131 Threads nav item).
 */
export interface ChatThreadSummaryResponse {
  channelId: string;
  channelName: string;
  message: ChatMessageResponse;
  unread: boolean;
  latestActivityCreated: number;
}
