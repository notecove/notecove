/**
 * `context snapshot` --json schema (gh#123 Phase 12).
 *
 * The GET /cli/context/snapshot handler's real shape diverges from the CLI's
 * local guessed types in two ways the schema corrects:
 *  - `modified` is an ISO-8601 string (`new Date(...).toISOString()`), not a
 *    number, on both hot and cold items.
 *  - `wings` entries are `{label, items: [{id, title, type}]}`, not
 *    `{itemIds, items: [{itemId, itemType}]}` as the CLI's local WingItem
 *    type guessed — the latter's shape doesn't exist anywhere server-side,
 *    which caused a crash in the human-readable output path (snapshot.ts's
 *    `wings.filter((w) => w.itemIds.length > 1)`), fixed alongside this
 *    schema in Phase 12.
 */
import { z } from 'zod';

export const SnapshotHotItemSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  type: z.enum(['note', 'task']),
  modified: z.string(),
  momentumScore: z.number(),
  editCount: z.number(),
  openCount: z.number(),
  preview: z.string().optional(),
  slug: z.string().optional(),
  stateName: z.string().optional(),
  stateColor: z.string().optional(),
});

export const SnapshotColdItemSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  type: z.enum(['note', 'task']),
  modified: z.string(),
  daysSinceActivity: z.number(),
  preview: z.string().optional(),
  slug: z.string().optional(),
  stateName: z.string().optional(),
});

export const SnapshotWingItemSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  type: z.enum(['note', 'task']),
});

export const SnapshotWingSchema = z.strictObject({
  label: z.string(),
  items: z.array(SnapshotWingItemSchema),
});

export const ContextSnapshotSchema = z.strictObject({
  generatedAt: z.string(),
  window: z.strictObject({
    hotDays: z.number(),
    coldDays: z.number(),
  }),
  hot: z.array(SnapshotHotItemSchema),
  cold: z.array(SnapshotColdItemSchema),
  wings: z.array(SnapshotWingSchema),
});

export type ContextSnapshot = z.infer<typeof ContextSnapshotSchema>;
