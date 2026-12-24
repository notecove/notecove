/**
 * Remove a storage directory from the profile: tear down watchers/sync, delete the database
 * records and tell renderers. The directory on disk is not touched.
 */

import type { HandlerContext } from './types';
import type { SqliteDatabase } from '../../database';

export async function removeStorageDirFromProfile(
  ctx: HandlerContext,
  sdId: string
): Promise<void> {
  const db = ctx.database as SqliteDatabase;

  // Fetch projects and smart folders before deletion so we can broadcast
  // deletion events after the database records are gone.
  const projects = await db.getProjectRepository().listProjects(sdId);
  const smartFolders = await db.getSmartFolderRepository().getSmartFoldersBySd(sdId);

  // Clean up watchers, sync state, and cached data before deleting from database
  if (ctx.onStorageDirDeleted) {
    await ctx.onStorageDirDeleted(sdId, projects);
  }

  await ctx.database.deleteStorageDir(sdId);

  // Notify all renderers that each project in the SD is gone.
  // This causes useProjects() to remove them from the sidebar immediately.
  for (const project of projects) {
    ctx.broadcastToAll('project.deleted', { projectId: project.id, sdId });
  }

  // Notify renderers about removed smart folders
  for (const sf of smartFolders) {
    ctx.broadcastToAll('smart_folder.updated', {
      sdId,
      operation: 'delete',
      smartFolderId: sf.id,
    });
  }

  ctx.broadcastToAll('storage_dir.updated', { operation: 'delete', sdId });
}
