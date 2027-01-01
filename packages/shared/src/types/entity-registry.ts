/**
 * Entity Registry — Canonical list of syncable entity types.
 *
 * This is the single source of truth for which entity types exist and what
 * sync test coverage is expected for each. Used by:
 *
 * - CI script (`tools/check-entity-sync-coverage.js`) to verify test files exist
 * - Unit tests (entity-registry.test.ts) to validate activity-sync's
 *   ACTIVITY_ITEM_TYPES and activity-logger's KNOWN_ITEM_TYPES stay in sync
 *   with each other and with this registry
 * - ADR/testing/sync-test-guardrails.md as the reference for new entity type checklists
 *
 * When adding a new entity type, add it here FIRST, then follow the checklist
 * in ADR/testing/sync-test-guardrails.md.
 */

import type { ActivityItemType } from '../storage/activity-sync.js';

/**
 * A syncable entity type with its expected test coverage.
 */
interface SyncableEntityTypeEntry {
  /** The activity log item type string — must match ActivityItemType */
  type: ActivityItemType;

  /** Human-readable label */
  label: string;

  /** Whether this is a singleton CRDT (one doc per SD) vs per-item (sharded) */
  singleton: boolean;

  /** Storage subdirectory under the SD root (e.g., 'notes', 'virtual-folders') */
  storagePath: string;

  /** Expected E2E sync test files (relative to packages/desktop/e2e/) */
  expectedSyncTestFiles: string[];
}

/**
 * Convenience type for the `type` field.
 */
export type SyncableEntityType = ActivityItemType;

/**
 * Canonical list of all syncable entity types and their expected test coverage.
 *
 * NOTE: media-note and media-task are intentionally excluded — they are
 * secondary item types that signal file availability, not independent entities
 * with their own CRDT documents.
 */
export const SYNCABLE_ENTITY_TYPES: readonly SyncableEntityTypeEntry[] = [
  {
    type: 'note',
    label: 'Note',
    singleton: false,
    storagePath: 'notes',
    expectedSyncTestFiles: [
      'note-sync.spec.ts',
      'ios-desktop-note-sync.spec.ts',
      'ios-sloppy-note-sync.spec.ts',
    ],
  },
  {
    type: 'task',
    label: 'Task',
    singleton: false,
    storagePath: 'tasks',
    expectedSyncTestFiles: [
      'task-sync.spec.ts',
      'ios-desktop-task-sync.spec.ts',
      'cross-machine-sloppy-task-sync.spec.ts',
      'ios-sloppy-task-sync.spec.ts',
    ],
  },
  {
    type: 'folder',
    label: 'Folder',
    singleton: true,
    storagePath: 'folders',
    expectedSyncTestFiles: [
      'folder-sync.spec.ts',
      'ios-desktop-folder-sync.spec.ts',
      'cross-machine-sloppy-folder-sync.spec.ts',
    ],
  },
  {
    type: 'project',
    label: 'Project',
    singleton: true,
    storagePath: 'projects',
    expectedSyncTestFiles: [
      'project-sync.spec.ts',
      'ios-desktop-project-sync.spec.ts',
      'cross-machine-sloppy-project-sync.spec.ts',
    ],
  },
  {
    type: 'virtual-folder',
    label: 'Smart Folder',
    singleton: true,
    storagePath: 'virtual-folders',
    expectedSyncTestFiles: [
      'smart-folder-sync.spec.ts',
      'ios-desktop-smart-folder-sync.spec.ts',
      'cross-machine-sloppy-smart-folder-sync.spec.ts',
    ],
  },
  {
    type: 'reference',
    label: 'Reference',
    singleton: false,
    storagePath: 'references',
    expectedSyncTestFiles: [
      'reference-sync.spec.ts',
      'cross-machine-sloppy-reference-sync.spec.ts',
    ],
  },
  {
    type: 'chat-channel',
    label: 'Chat Channel',
    singleton: false,
    storagePath: 'channels',
    expectedSyncTestFiles: [
      'chat-channel-sync.spec.ts',
      'cross-machine-sloppy-chat-channel-sync.spec.ts',
    ],
  },
] as const;
