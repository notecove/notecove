/**
 * Zod schemas for CLI --json response shapes.
 *
 * These schemas are the single source of truth for both the real --json
 * output and the generated --json-schema document: see
 * ADR/integration/cli-json-output-conventions.md.
 */

export { toJsonSchema } from './json-schema-utils.js';

export {
  FormattedSlugSchema,
  TaskStateSchema,
  TaskSummarySchema,
  TaskListResponseSchema,
  type TaskSummary,
} from './task-summary.js';
