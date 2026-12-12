/**
 * `search --json` response shapes — both the legacy/basic path and the
 * advanced path (`--semantic`/`--tag`/`--state`/`--project`/`--sort`/etc.).
 *
 * See ADR/integration/cli-json-output-conventions.md and gh#118: the
 * advanced path used to pass raw SQLite rows from
 * packages/shared/src/filters/query-builder.ts (snake_case aliases,
 * `is_terminal` as 0/1, `type_names_json` as an un-parsed JSON string)
 * straight through. The fix (confirmed via Phase 1 Q&A) makes task results
 * byte-for-byte TaskSummary — the same shape `task list`/`task show`
 * produce — and keeps note results in the narrower "SearchResult" shape
 * both paths already use for notes.
 */
import { z } from 'zod';
import { FormattedSlugSchema, TaskSummarySchema } from './task-summary.js';

export const SearchNoteResultSchema = z.strictObject({
  id: z.string(),
  type: z.literal('note'),
  title: z.string(),
  snippet: z.string(),
  folderId: z.string().nullable(),
  modified: z.number(),
  sdId: z.string(),
});

export const SearchTaskResultSchema = z.strictObject({
  id: z.string(),
  type: z.literal('task'),
  title: z.string(),
  snippet: z.string(),
  folderId: z.string().nullable(),
  modified: z.number(),
  sdId: z.string(),
  slug: FormattedSlugSchema,
});

/** Legacy/basic `search --json` path: a narrow, already-camelCase shape. */
export const SearchResultSchema = z.discriminatedUnion('type', [
  SearchNoteResultSchema,
  SearchTaskResultSchema,
]);

export const SearchResponseSchema = z.array(SearchResultSchema);

/**
 * Advanced `search --json` path (gh#118 fix): task results are byte-for-byte
 * `TaskSummarySchema` (plus a `type: 'task'` discriminator search adds, per
 * gh#118's "search can add its own fields"); note results stay the narrow
 * `SearchNoteResultSchema` shape, same as the legacy path.
 */
export const SearchAdvancedTaskResultSchema = TaskSummarySchema.extend({
  type: z.literal('task'),
});

export const SearchAdvancedResultSchema = z.discriminatedUnion('type', [
  SearchNoteResultSchema,
  SearchAdvancedTaskResultSchema,
]);

export const SearchAdvancedResponseSchema = z.array(SearchAdvancedResultSchema);
