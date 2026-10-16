import type { ProjectsDoc } from '@shared/crdt';
import type { EntityId, TaskFieldVisibilityConfig, UpdateProjectInput } from '@notecove/shared';
import { DEFAULT_TASK_FIELD_VISIBILITY } from '@notecove/shared';
import { BoardValidationError } from './board-validation';
import { BoardNotFoundError } from './board-operations';

export const SETTINGS_OPERATIONS = ['updateProject', 'setFieldVisibility'] as const;
export type SettingsOperation = (typeof SETTINGS_OPERATIONS)[number];

export function isSettingsOperation(op: string): op is SettingsOperation {
  return (SETTINGS_OPERATIONS as readonly string[]).includes(op);
}

export interface SettingsOperationBody {
  updates?: unknown;
  field?: unknown;
  visible?: unknown;
}

export interface SettingsOperationResult {
  /** Set when the name changed (caller updates the open project window title). */
  renamedTo?: string;
  fieldVisibilityChanged?: boolean;
}

/**
 * Apply a project-level settings operation. Validates before mutating; reuses the
 * validation error classes from board-operations (mapped to 400/404 by the route).
 * `getFolderSd` resolves a folder id to its sdId (null if the folder does not exist).
 */
export async function applySettingsOperation(
  operation: SettingsOperation,
  doc: ProjectsDoc,
  project: { id: EntityId; sdId: string },
  body: SettingsOperationBody,
  getFolderSd: (folderId: string) => Promise<string | null>
): Promise<SettingsOperationResult> {
  if (operation === 'setFieldVisibility') {
    const { field, visible } = body;
    if (typeof field !== 'string' || !(field in DEFAULT_TASK_FIELD_VISIBILITY)) {
      throw new BoardValidationError(
        `field must be one of: ${Object.keys(DEFAULT_TASK_FIELD_VISIBILITY).join(', ')}`
      );
    }
    if (typeof visible !== 'boolean') {
      throw new BoardValidationError('visible must be a boolean');
    }
    doc.setFieldVisibility(project.id, field as keyof TaskFieldVisibilityConfig, visible);
    return { fieldVisibilityChanged: true };
  }

  // updateProject
  const raw = body.updates;
  if (typeof raw !== 'object' || raw === null || Object.keys(raw).length === 0) {
    throw new BoardValidationError('updates (name, description, defaultFolderId) is required');
  }
  const u = raw as Record<string, unknown>;
  const updates: UpdateProjectInput = {};

  if (u['name'] !== undefined) {
    if (typeof u['name'] !== 'string' || u['name'].trim() === '') {
      throw new BoardValidationError('name must be a non-empty string');
    }
    updates.name = u['name'].trim();
  }
  if (u['description'] !== undefined) {
    if (u['description'] !== null && typeof u['description'] !== 'string') {
      throw new BoardValidationError('description must be a string or null');
    }
    updates.description = u['description'];
  }
  if (u['defaultFolderId'] !== undefined) {
    const id = u['defaultFolderId'];
    if (id !== null) {
      if (typeof id !== 'string' || id === '') {
        throw new BoardValidationError('defaultFolderId must be a folder id or null');
      }
      const sdId = await getFolderSd(id);
      if (sdId === null) throw new BoardNotFoundError(`Folder not found: ${id}`);
      if (sdId !== project.sdId) {
        throw new BoardValidationError(
          'defaultFolderId must be a folder in the same storage directory as the project'
        );
      }
    }
    updates.defaultFolderId = id;
  }
  if (Object.keys(updates).length === 0) {
    throw new BoardValidationError('updates contained no recognised fields');
  }

  doc.updateProject(project.id, updates);
  return updates.name !== undefined ? { renamedTo: updates.name } : {};
}
