/**
 * Chat message/reply/reaction response schemas — the CLI --json shape for
 * message commands, mirroring comment-thread.ts's flattened camelCase shape.
 *
 * `delivered` is a cheap default field (not --fields opt-in): Phase 3's
 * gating evaluation reads from an already-cached per-item vector clock
 * (chat_channel_sync_state), never loading live docs per row, so it stays
 * within ADR/integration/cli-json-output-conventions.md Rule 2's bar for a
 * default field rather than needing the expensive-derived-field opt-in.
 */
import { z } from 'zod';

/**
 * Author identity fields shared by Message/Reply/Reaction (gh#131 code
 * review Finding - Code Smells / Data, High: these fields were previously
 * hand-duplicated across all three schemas' object literals). Reactions
 * only carry the authorId/authorName subset - authorHandle isn't needed
 * for a reaction's display.
 */
const chatAuthorSummaryShape = {
  authorId: z.string(),
  authorName: z.string(),
};

const chatAuthorShape = {
  ...chatAuthorSummaryShape,
  authorHandle: z.string(),
};

export const ReactionSchema = z.strictObject({
  id: z.string(),
  targetType: z.enum(['message', 'reply']),
  targetId: z.string(),
  emoji: z.string(),
  ...chatAuthorSummaryShape,
  created: z.number(),
});

export type Reaction = z.infer<typeof ReactionSchema>;

export const ReactionResultSchema = z.strictObject({
  success: z.boolean(),
  reactionId: z.string(),
  reaction: ReactionSchema.nullable(),
});

export const ReplySchema = z.strictObject({
  id: z.string(),
  messageId: z.string(),
  ...chatAuthorShape,
  content: z.string(),
  contentJson: z.string().nullable().optional(),
  created: z.number(),
  modified: z.number(),
});

export type Reply = z.infer<typeof ReplySchema>;

export const ReplyResultSchema = z.strictObject({
  success: z.boolean(),
  replyId: z.string(),
  reply: ReplySchema.nullable(),
});

/**
 * One embedded link a not-yet-delivered message is "catching up" on, with the
 * linked item's current title for display — resolved fresh at response-build
 * time (a plain SQL read, not a live CRDT doc load) rather than carried from
 * send-time stamping, so it always reflects the item's latest known title.
 */
export const PendingLinkSchema = z.strictObject({
  itemType: z.enum(['note', 'task', 'folder']),
  itemId: z.string(),
  title: z.string().nullable(),
});

export type PendingLink = z.infer<typeof PendingLinkSchema>;

export const MessageSchema = z.strictObject({
  id: z.string(),
  channelId: z.string(),
  ...chatAuthorShape,
  content: z.string(),
  contentJson: z.string().nullable().optional(),
  created: z.number(),
  modified: z.number(),
  editedAt: z.number().optional(),
  deleted: z.boolean(),
  deletedAt: z.number().nullable().optional(),
  delivered: z.boolean(),
  pending: z.array(PendingLinkSchema),
  replies: z.array(ReplySchema),
  reactions: z.array(ReactionSchema),
});

export type Message = z.infer<typeof MessageSchema>;

export const MessageListResponseSchema = z.array(MessageSchema);

export const MessagePostResultSchema = z.strictObject({
  success: z.boolean(),
  messageId: z.string(),
  message: MessageSchema.nullable(),
});

export const MessageListWithCursorResponseSchema = z.strictObject({
  messages: z.array(MessageSchema),
  nextCursor: z.string().nullable(),
});

export const MessageMutationResultSchema = z.strictObject({
  success: z.boolean(),
  message: MessageSchema.nullable(),
});
