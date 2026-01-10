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
 * Remaining types are still in the parent electron.d.ts file.
 * Future work should continue extracting into:
 * - note-types.ts: Note, History, Tag, Link APIs
 * - folder-types.ts: Folder API
 * - sync-types.ts: Sync, Polling, Recovery APIs
 * - comment-types.ts: Comment, Mention, User APIs
 * - app-types.ts: App, Config, Telemetry, Shell, Menu, etc.
 */

// Task types
export type { TaskCache, TaskFilter, TaskAPI } from './task-types';

// Project types
export type { ProjectCache, StateConfig, TypeConfig, ProjectAPI } from './project-types';
