/**
 * Recent-items schema family — the CLI --json shape for `note recent`,
 * `task recent`, and the unified `recent` command.
 *
 * Per-item shapes reuse existing families rather than duplicating them:
 * notes reuse the same default-field NoteCache projection `note list`
 * already uses (NoteListResponseSchema, from note-cache.ts), and tasks
 * reuse the full TaskSummary shape (TaskListResponseSchema, from
 * task-summary.ts) — both widened from narrow hand-rolled NoteItem/TaskItem
 * types that undersold the real runtime payload (gh#123 Phase 10).
 *
 * Each command supports a single mode (a bare array, or `{notes, tasks}`
 * for the unified command) when only one of --hot/--cold is requested, and
 * a dual mode (`{hot, cold}`) when both are passed together.
 */
import { z } from 'zod';
import { NoteListResponseSchema } from './note-cache.js';
import { TaskListResponseSchema } from './task-summary.js';

export const NoteRecentSingleResponseSchema = NoteListResponseSchema;
export const NoteRecentDualResponseSchema = z.strictObject({
  hot: NoteListResponseSchema,
  cold: NoteListResponseSchema,
});

export const TaskRecentSingleResponseSchema = TaskListResponseSchema;
export const TaskRecentDualResponseSchema = z.strictObject({
  hot: TaskListResponseSchema,
  cold: TaskListResponseSchema,
});

export const RecentSingleResponseSchema = z.strictObject({
  notes: NoteListResponseSchema,
  tasks: TaskListResponseSchema,
});
export const RecentDualResponseSchema = z.strictObject({
  hot: RecentSingleResponseSchema,
  cold: RecentSingleResponseSchema,
});
