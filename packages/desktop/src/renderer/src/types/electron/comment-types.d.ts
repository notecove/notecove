/**
 * Comment Data Types
 *
 * Extracted from electron.d.ts for reuse across APIs.
 */

/**
 * Comment thread
 */
export interface CommentThread {
  id: string;
  noteId: string;
  anchorStart: Uint8Array;
  anchorEnd: Uint8Array;
  originalText: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  contentJson?: string | null;
  created: number;
  modified: number;
  resolved: boolean;
  resolvedBy?: string;
  resolvedAt?: number;
}

/**
 * New comment thread input (without id)
 */
export interface CommentThreadInput {
  noteId: string;
  anchorStart: Uint8Array;
  anchorEnd: Uint8Array;
  originalText: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  contentJson?: string | null;
  created: number;
  modified: number;
  resolved: boolean;
  resolvedBy?: string;
  resolvedAt?: number;
}

/**
 * Comment reply
 */
export interface CommentReply {
  id: string;
  threadId: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  contentJson?: string | null;
  created: number;
  modified: number;
}

/**
 * New reply input (without id)
 */
export interface CommentReplyInput {
  threadId: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  contentJson?: string | null;
  created: number;
  modified: number;
}

/**
 * Comment reaction
 */
export interface CommentReaction {
  id: string;
  targetType: 'thread' | 'reply';
  targetId: string;
  emoji: string;
  authorId: string;
  authorName: string;
  created: number;
}

/**
 * New reaction input (without id)
 */
export interface CommentReactionInput {
  targetType: 'thread' | 'reply';
  targetId: string;
  emoji: string;
  authorId: string;
  authorName: string;
  created: number;
}

/**
 * Mention user
 */
export interface MentionUser {
  profileId: string;
  handle: string;
  name: string;
}

/**
 * User profile
 */
export interface UserProfile {
  profileId: string;
  username: string;
  handle: string;
}
