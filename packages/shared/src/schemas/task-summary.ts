/**
 * TaskSummary schema — the CLI --json element shape for `task list`.
 *
 * Mirrors the real runtime shape produced by
 * packages/desktop/src/main/cli-server/cli-server.ts's formatTaskForCLI(),
 * i.e. TaskCache (packages/desktop/src/main/database/task-repository.ts)
 * plus the computed `state` object. Kept in `packages/shared` so both the
 * CLI (runtime validation + --json-schema) and desktop (the producer) can
 * depend on the same source of truth instead of a hand-written doc string
 * that can silently drift (see ADR/integration/cli-json-output-conventions.md).
 *
 * `contentText` is intentionally omitted here: it is only populated on
 * single-task reads (`task show`), never on `task list`.
 */
import { z } from 'zod';
import { CommentThreadListResponseSchema } from './comment-thread.js';

export const FormattedSlugSchema = z.strictObject({
  full: z.string(),
  short: z.string(),
  uniquePrefix: z.string(),
  rest: z.string(),
});

export const TaskStateSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  isTerminal: z.boolean(),
});

export const TaskSummarySchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  sdId: z.string(),
  folderId: z.string().nullable(),
  created: z.number(),
  modified: z.number(),
  deleted: z.boolean(),
  pinned: z.boolean(),
  projectId: z.string(),
  stateId: z.string(),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  typeId: z.string().nullable(),
  typeIds: z.array(z.string()),
  parentTaskId: z.string().nullable(),
  position: z.string().nullable(),
  listPosition: z.string().nullable(),
  folderListPosition: z.string().nullable(),
  assigneeId: z.string().nullable(),
  contentPreview: z.string(),
  stateName: z.string(),
  stateColor: z.string(),
  isTerminal: z.boolean(),
  typeNames: z.array(z.string()),
  childCount: z.number(),
  hasGrandchildren: z.boolean(),
  hasGreatGrandchildren: z.boolean(),
  hasUncompletedBlockers: z.boolean(),
  blockerCount: z.number(),
  discoveredFromCount: z.number(),
  projectSlugPrefix: z.string(),
  commentCount: z.number(),
  slug: FormattedSlugSchema,
  state: TaskStateSchema,
});

export type TaskSummary = z.infer<typeof TaskSummarySchema>;

export const TaskListResponseSchema = z.array(TaskSummarySchema);

/**
 * `task show --json` response shape: a TaskSummary extended with fields the
 * command composes client-side (packages/cli/src/commands/task/show.ts).
 *
 * - `description`/`contentJson`/`historicalAt` come from the single-task GET
 *   endpoint (cli-server.ts) when content was requested or a historical
 *   timestamp was given; `contentJson` is an arbitrary Y.doc/ProseMirror JSON
 *   object (`doc.toJSON()`), not the serialized-string `contentJson` used by
 *   the CommentThread/Reply schemas.
 * - `parent`/`children`/`blockers`/`discoveredFrom` are each only fetched
 *   (and thus only present) when the base task has a parent / a positive
 *   childCount / blockerCount / discoveredFromCount.
 * - `comments` is always fetched and always present, even when empty.
 */
export const TaskShowResponseSchema = TaskSummarySchema.extend({
  description: z.string().optional(),
  contentJson: z.record(z.string(), z.unknown()).optional(),
  historicalAt: z.number().optional(),
  parent: TaskSummarySchema.optional(),
  children: TaskListResponseSchema.optional(),
  blockers: TaskListResponseSchema.optional(),
  discoveredFrom: TaskListResponseSchema.optional(),
  comments: CommentThreadListResponseSchema,
});

/**
 * `task tree --json` response shape: a TaskSummary with an optional
 * recursive `children` array (packages/cli/src/commands/task/tree.ts).
 * A node's `children` is present only when the recursion fetched it (depth
 * budget remaining and childCount > 0) — a leaf or depth-truncated node has
 * no `children` key at all, not an empty array.
 */
export type TaskTreeNode = TaskSummary & { children?: TaskTreeNode[] };

export const TaskTreeNodeSchema: z.ZodType<TaskTreeNode> = z.lazy(() =>
  TaskSummarySchema.extend({
    children: z.array(TaskTreeNodeSchema).optional(),
  })
);

/**
 * `task change --batch --json` response shape
 * (packages/cli/src/commands/task/change-batch.ts's executeBatch()).
 * Each result is either a success (carrying the updated TaskSummary, plus
 * any warnings) or a failure (carrying only an error message) — never both.
 */
export const TaskChangeBatchResultSchema = z.strictObject({
  slug: z.string(),
  success: z.boolean(),
  task: TaskSummarySchema.optional(),
  error: z.string().optional(),
  warnings: z.array(z.string()).optional(),
});

export const TaskChangeBatchResponseSchema = z.strictObject({
  results: z.array(TaskChangeBatchResultSchema),
  summary: z.strictObject({
    total: z.number(),
    succeeded: z.number(),
    failed: z.number(),
  }),
});
