/**
 * Projects a desktop `ProjectCache` row down to the public `ProjectResponse`
 * shape (see packages/shared/src/schemas/project-response.ts). Explicit
 * field-by-field, never a raw spread: `ProjectCache` (via `Project`) also
 * carries `purged` and `order`, internal bookkeeping that must never reach
 * the CLI API.
 */
import type { ProjectCache } from '../database/project-repository';
import type { ProjectResponseShape } from '@notecove/shared/schemas';

export function toProjectResponse(project: ProjectCache): ProjectResponseShape {
  return {
    id: project.id,
    name: project.name,
    slugPrefix: project.slugPrefix,
    sdId: project.sdId,
    description: project.description,
    defaultFolderId: project.defaultFolderId,
    deleted: project.deleted,
    created: project.created,
    modified: project.modified,
    stateCount: project.stateCount,
    typeCount: project.typeCount,
    taskCount: project.taskCount,
    activeTaskCount: project.activeTaskCount,
    fieldVisibility: project.fieldVisibility,
  };
}
