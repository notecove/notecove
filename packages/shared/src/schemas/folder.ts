/**
 * Folder family schema — the CLI --json shape for all 6 folder commands
 * (folder list/show/create/delete/move/rename).
 *
 * Two shapes exist at runtime for the same underlying folder row, depending
 * on which endpoint produced it:
 *  - FolderResponseSchema: the full enriched shape (id/name/parentId/sdId/
 *    order/deleted/path plus noteCount/taskCount/childCount). Returned by
 *    GET /cli/folders (list, flattened), POST /cli/folders (create), and as
 *    the base of FolderShowResponseSchema below.
 *  - FolderMutationResponseSchema: a narrower shape with no
 *    noteCount/taskCount/childCount. Returned by PATCH /cli/folders/:id
 *    (rename) and POST /cli/folders/:id/move (move) — these endpoints never
 *    compute the counts. api-client previously declared an even narrower TS
 *    type for these two (missing order/deleted too), which undersold the
 *    true runtime payload.
 */
import { z } from 'zod';

export const FolderResponseSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  parentId: z.string().nullable(),
  sdId: z.string(),
  order: z.number(),
  deleted: z.boolean(),
  noteCount: z.number(),
  taskCount: z.number(),
  childCount: z.number(),
  path: z.string(),
});

export type FolderResponseShape = z.infer<typeof FolderResponseSchema>;

/** `folder list --json`: a flat array across all storage directories. */
export const FolderListResponseSchema = z.array(FolderResponseSchema);

/**
 * `folder show --json` / `folder delete --json`: the base shape plus the
 * folder's direct children (delete prints the pre-deletion detail fetched
 * via the same getFolder() call as show).
 */
export const FolderShowResponseSchema = FolderResponseSchema.extend({
  children: z.array(
    z.strictObject({
      id: z.string(),
      name: z.string(),
      order: z.number(),
    })
  ),
});

export type FolderShowResponse = z.infer<typeof FolderShowResponseSchema>;

/** `folder rename --json` / `folder move --json`: no note/task/child counts. */
export const FolderMutationResponseSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  parentId: z.string().nullable(),
  sdId: z.string(),
  order: z.number(),
  deleted: z.boolean(),
  path: z.string(),
});

export type FolderMutationResponse = z.infer<typeof FolderMutationResponseSchema>;
