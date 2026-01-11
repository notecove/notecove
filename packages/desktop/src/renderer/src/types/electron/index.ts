/**
 * Electron API Type Definitions - Index
 *
 * This directory contains domain-specific type definitions that have been
 * extracted from the main electron.d.ts file for better organization.
 *
 * Currently extracted:
 * - task-types.ts: TaskCache, TaskFilter, TaskAPI
 * - project-types.ts: ProjectCache, StateConfig, TypeConfig, ProjectAPI
 *
 * Note: Remaining types are intentionally kept inline in electron.d.ts.
 * TypeScript has a limitation where callback parameter types are not properly
 * inferred when API interfaces (like NoteAPI, FolderAPI) are imported and used
 * in `declare global { interface Window { ... } }`. The inline types work
 * because TypeScript can directly analyze the callback signatures in context.
 *
 * The task and project types work because they're primarily used as return
 * types and parameter types (TaskCache, ProjectCache, etc.), not as complete
 * API interface replacements in the Window interface.
 */

// Task types
export type { TaskCache, TaskFilter, TaskAPI } from './task-types';

// Project types
export type {
  ProjectCache,
  StateConfig,
  TypeConfig,
  KanbanBoardConfig,
  KanbanColumnConfig,
  ProjectAPI,
} from './project-types';
