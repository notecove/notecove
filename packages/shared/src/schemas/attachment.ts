/**
 * Attachment schema family — shared by `note attachments`/`task attachments`
 * (list) and the `note attachment add`/`task attachment add` shared CLI
 * factory (gh#123 Phase 12).
 *
 * Both list endpoints (GET /cli/notes/:noteId/attachments and
 * GET /cli/tasks/:taskId/attachments) build their items from the same
 * server-side AttachmentListItem interface and always populate `anchored`
 * and `markdownRef` — confirmed by reading both cli-server.ts handlers —
 * so one AttachmentListItemSchema covers both commands.
 */
import { z } from 'zod';

export const AttachmentListItemSchema = z.strictObject({
  type: z.enum(['image', 'pdf', 'video', 'file']),
  attachmentId: z.string(),
  filename: z.string().optional(),
  mimeType: z.string().optional(),
  alt: z.string().optional(),
  caption: z.string().optional(),
  anchored: z.boolean(),
  markdownRef: z.string(),
});

export const AttachmentListResponseSchema = z.strictObject({
  attachments: z.array(AttachmentListItemSchema),
});

/**
 * --json output of `note attachment add` / `task attachment add`
 * (createAttachmentAddCommand) — CLI-constructed from the upload result
 * plus a locally-computed markdownRef, not a raw server passthrough.
 */
export const AttachmentAddResultSchema = z.strictObject({
  attachmentId: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  size: z.number(),
  sdId: z.string(),
  markdownRef: z.string(),
});

export type AttachmentListItem = z.infer<typeof AttachmentListItemSchema>;
