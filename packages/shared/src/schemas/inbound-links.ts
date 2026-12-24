/**
 * `task inbound-links` --json schema (gh#123 Phase 12).
 *
 * GET /cli/tasks/:taskId/inbound-links returns LinkRepository.getBacklinksEnriched()
 * rows verbatim (BacklinkItem, packages/shared/src/database/schema.ts) — every
 * backlink is a NoteCache plus an optional `task` sub-object when the source is
 * itself a task.
 */
import { z } from 'zod';

export const BacklinkTaskInfoSchema = z.strictObject({
  projectSlugPrefix: z.string(),
  slug: z.string(),
  stateName: z.string(),
  stateColor: z.string(),
});

export const BacklinkItemSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  sdId: z.string(),
  folderId: z.string().nullable(),
  created: z.number(),
  modified: z.number(),
  deleted: z.boolean(),
  pinned: z.boolean(),
  contentPreview: z.string(),
  contentText: z.string(),
  task: BacklinkTaskInfoSchema.optional(),
});

export const TaskInboundLinksResultSchema = z.strictObject({
  backlinks: z.array(BacklinkItemSchema),
});

export type BacklinkItem = z.infer<typeof BacklinkItemSchema>;
