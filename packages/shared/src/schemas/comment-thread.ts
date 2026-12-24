import { z } from 'zod';

/**
 * `noteId` is the cache row's generic parent-entity id column: it holds a
 * note id for note comment threads and a task id for task comment threads
 * (see packages/desktop/src/main/cli-server/comment-response.ts, which
 * projects both kinds through the same function). `contentJson` is opt-in
 * via `--fields contentJson` on `comments list` (comment-response.ts),
 * never present otherwise — hence optional, not nullable-required.
 */
export const CommentReplySchema = z.strictObject({
  id: z.string(),
  threadId: z.string(),
  authorId: z.string(),
  authorName: z.string(),
  authorHandle: z.string(),
  content: z.string(),
  contentJson: z.string().nullable().optional(),
  created: z.number(),
  modified: z.number(),
});

export const CommentThreadSchema = z.strictObject({
  id: z.string(),
  noteId: z.string(),
  originalText: z.string(),
  authorId: z.string(),
  authorName: z.string(),
  authorHandle: z.string(),
  content: z.string(),
  contentJson: z.string().nullable().optional(),
  created: z.number(),
  modified: z.number(),
  resolved: z.boolean(),
  resolvedBy: z.string().nullable(),
  resolvedAt: z.number().nullable(),
  replies: z.array(CommentReplySchema),
});

export type CommentThread = z.infer<typeof CommentThreadSchema>;

export const CommentThreadListResponseSchema = z.array(CommentThreadSchema);

/** `comments add` response shape (note and task commands alike). */
export const CommentAddResultSchema = z.strictObject({
  success: z.boolean(),
  threadId: z.string(),
  thread: CommentThreadSchema,
});

/** `comments reply` response shape (note and task commands alike). */
export const CommentReplyResultSchema = z.strictObject({
  success: z.boolean(),
  replyId: z.string(),
});
