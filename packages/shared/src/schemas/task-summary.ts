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
