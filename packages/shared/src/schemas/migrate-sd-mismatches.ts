/**
 * `task migrate-sd-mismatches` --json schema (gh#123 Phase 12).
 *
 * Entirely CLI-constructed (no dedicated server endpoint; client-side filter
 * over listTasks()+listProjects()). Fixed alongside this schema: `--json`
 * used to return before the dry-run check, so passing `--json` without
 * `--dry-run` silently never performed the migration. Now `dryRun` reports
 * which mode ran, and each mismatch gets a `migrated`/`error` outcome once
 * the fix actually attempts it (absent when `dryRun` is true or there are no
 * mismatches to act on).
 */
import { z } from 'zod';

export const SdMismatchEntrySchema = z.strictObject({
  taskId: z.string(),
  taskSlug: z.string(),
  taskTitle: z.string(),
  taskSdId: z.string(),
  projectSlugPrefix: z.string(),
  projectSdId: z.string(),
  migrated: z.boolean().optional(),
  error: z.string().optional(),
});

export const MigrateSdMismatchesResultSchema = z.strictObject({
  totalTasks: z.number(),
  mismatchCount: z.number(),
  dryRun: z.boolean(),
  mismatches: z.array(SdMismatchEntrySchema),
});

export type MigrateSdMismatchesResult = z.infer<typeof MigrateSdMismatchesResultSchema>;
