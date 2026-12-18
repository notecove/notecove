/**
 * `note headings` --json schema (gh#123 Phase 12).
 *
 * GET /cli/notes/:noteId/headings returns NoteRepository.getHeadingsForNote(),
 * which wraps heading-extractor.ts's HeadingInfo[] verbatim — exact match,
 * no leak/undersell.
 */
import { z } from 'zod';

export const HeadingInfoSchema = z.strictObject({
  id: z.string(),
  text: z.string(),
  level: z.number(),
});

export const NoteHeadingsResultSchema = z.strictObject({
  headings: z.array(HeadingInfoSchema),
});

export type HeadingInfo = z.infer<typeof HeadingInfoSchema>;
