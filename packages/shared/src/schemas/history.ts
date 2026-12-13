/**
 * History family schema — note/task history list, history tag list, and
 * note history diff. The real server-side `ActivitySession`/`RevisionTag`
 * types (packages/shared/src/history/timeline-builder.ts,
 * packages/shared/src/crdt/revision-tags-doc.ts) carry internal CRDT
 * bookkeeping (raw update bytes, state vectors) that must never reach the
 * CLI API — the desktop projection helpers strip those before responding.
 */
import { z } from 'zod';

export const HistoryTagSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  createdAt: z.number(),
  historyTimestamp: z.number().optional(),
});
export type HistoryTag = z.infer<typeof HistoryTagSchema>;

export const HistoryTagListResponseSchema = z.array(HistoryTagSchema);

export const HistorySessionSchema = z.strictObject({
  id: z.string(),
  startTime: z.number(),
  endTime: z.number(),
  updateCount: z.number(),
  instanceIds: z.array(z.string()),
  tags: z.array(HistoryTagSchema),
});
export type HistorySession = z.infer<typeof HistorySessionSchema>;

export const HistorySessionListResponseSchema = z.array(HistorySessionSchema);

export const HistoryDiffHunkSchema = z.strictObject({
  type: z.enum(['insert', 'delete', 'equal']),
  text: z.string(),
});

export const HistoryDiffResponseSchema = z.strictObject({
  textA: z.string(),
  textB: z.string(),
  markdownA: z.string(),
  markdownB: z.string(),
  hunks: z.array(HistoryDiffHunkSchema),
});
export type HistoryDiffResponse = z.infer<typeof HistoryDiffResponseSchema>;
