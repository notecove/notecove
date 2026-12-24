/**
 * ProjectResponse/Board family schema — the CLI --json shape for the project
 * and project board commands (project list/show/change, board
 * list/show/create/duplicate/change/delete).
 *
 * ProjectResponseSchema deliberately excludes `purged` and `order`: both are
 * present on the desktop `ProjectCache`/`Project` row (see
 * packages/desktop/src/main/database/project-repository.ts and
 * packages/shared/src/types/project-types.ts) but are internal bookkeeping
 * never meant for the CLI API. GET /cli/projects and GET
 * /cli/projects/:slugPrefix used to return `project` (and the PATCH
 * settings-update branch's `project` field) via a raw spread of that row,
 * which leaked both fields — the same raw-row-spread bug class as gh#118.
 */
import { z } from 'zod';

export const StateConfigSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  isTerminal: z.boolean(),
  order: z.number(),
});

export const TypeConfigSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  icon: z.string().optional(),
  order: z.number(),
});

export const ColumnResponseSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  stateId: z.string().optional(),
  filter: z.string().optional(),
  sort: z.string().optional(),
  color: z.string().optional(),
  order: z.number(),
});

export const BoardResponseSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  boardType: z.enum(['state-based', 'custom']),
  columns: z.array(ColumnResponseSchema),
});

/** `Required<TaskFieldVisibilityConfig>` — always fully populated on ProjectCache. */
export const TaskFieldVisibilitySchema = z.strictObject({
  slug: z.boolean(),
  typeBadge: z.boolean(),
  tags: z.boolean(),
  folderPath: z.boolean(),
  priority: z.boolean(),
  modifiedTime: z.boolean(),
  relationships: z.boolean(),
  discussion: z.boolean(),
  assignee: z.boolean(),
});

export const ProjectResponseSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  slugPrefix: z.string(),
  sdId: z.string(),
  description: z.string().nullable(),
  defaultFolderId: z.string().nullable(),
  deleted: z.boolean(),
  created: z.number(),
  modified: z.number(),
  stateCount: z.number(),
  typeCount: z.number(),
  taskCount: z.number(),
  activeTaskCount: z.number(),
  fieldVisibility: TaskFieldVisibilitySchema,
});

export type ProjectResponseShape = z.infer<typeof ProjectResponseSchema>;

/** `project list --json`: a bare array of ProjectResponseSchema items. */
export const ProjectListResponseSchema = z.array(ProjectResponseSchema);

/** `project show --json`: the list shape plus states/types/boards. */
export const ProjectShowResponseSchema = ProjectResponseSchema.extend({
  states: z.array(StateConfigSchema),
  types: z.array(TypeConfigSchema),
  boards: z.array(BoardResponseSchema),
});

export type ProjectShowResponse = z.infer<typeof ProjectShowResponseSchema>;

/** `project board list --json`: a bare array of BoardResponseSchema items. */
export const BoardListResponseSchema = z.array(BoardResponseSchema);

/**
 * `project change --json` / `project board create|duplicate|change|delete --json`:
 * PATCH /cli/projects/:slugPrefix response, shape depends on the operation.
 * `project change` can also print this document N times in a row (once per
 * settings body) when multiple settings flags are combined in one
 * invocation — --json-schema still describes a single document's shape.
 */
export const ProjectChangeResponseSchema = z.strictObject({
  success: z.literal(true),
  board: BoardResponseSchema.optional(),
  column: ColumnResponseSchema.optional(),
  warnings: z.array(z.string()).optional(),
  project: ProjectResponseSchema.optional(),
  fieldVisibility: TaskFieldVisibilitySchema.optional(),
});

export type ProjectChangeResponse = z.infer<typeof ProjectChangeResponseSchema>;
