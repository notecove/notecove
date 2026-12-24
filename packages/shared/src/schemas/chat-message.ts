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

export const ReactionSchema = z.strictObject({
  id: z.string(),
  targetType: z.enum(['message', 'reply']),
  targetId: z.string(),
  emoji: z.string(),
  authorId: z.string(),
  authorName: z.string(),
  created: z.number(),
});

export type Reaction = z.infer<typeof ReactionSchema>;

export const ReplySchema = z.strictObject({
  id: z.string(),
  messageId: z.string(),
  authorId: z.string(),
  authorName: z.string(),
  authorHandle: z.string(),
  content: z.string(),
  contentJson: z.string().nullable().optional(),
  created: z.number(),
  modified: z.number(),
});

export type Reply = z.infer<typeof ReplySchema>;

export const MessageSchema = z.strictObject({
  id: z.string(),
  channelId: z.string(),
  authorId: z.string(),
  authorName: z.string(),
  authorHandle: z.string(),
  content: z.string(),
  contentJson: z.string().nullable().optional(),
  created: z.number(),
  modified: z.number(),
  editedAt: z.number().optional(),
  deleted: z.boolean(),
  deletedAt: z.number().nullable().optional(),
  delivered: z.boolean(),
  replies: z.array(ReplySchema),
  reactions: z.array(ReactionSchema),
});

export type Message = z.infer<typeof MessageSchema>;

export const MessageListResponseSchema = z.array(MessageSchema);
