/**
 * Similar-results family schema — shared by `note similar` and `task similar`,
 * which both call the same semantic-search endpoint shape
 * (SemanticSearchService.SimilarNoteResult on the desktop side).
 */
import { z } from 'zod';

export const SimilarResultSchema = z.strictObject({
  noteId: z.string(),
  title: z.string(),
  sdId: z.string(),
  folderId: z.string().nullable(),
  created: z.number(),
  modified: z.number(),
  heading: z.string().nullable(),
  distance: z.number(),
  inboundLinkCount: z.number(),
  score: z.number(),
  task: z
    .strictObject({
      slug: z.string(),
      stateColor: z.string(),
    })
    .optional(),
});

export type SimilarResult = z.infer<typeof SimilarResultSchema>;

export const SimilarResultListResponseSchema = z.array(SimilarResultSchema);
