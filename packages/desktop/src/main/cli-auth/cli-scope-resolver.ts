import type { CLIAccessScope } from './cli-auth-store.js';
import type { SqliteDatabase } from '../database/index.js';

/**
 * Resolved access scope with concrete IDs for enforcement.
 */
export interface ResolvedAccessScope {
  /** Concrete project IDs the auth covers */
  projectIds: Set<string>;
  /** Whether notes/folder access is granted */
  hasNotesAccess: boolean;
  /** Concrete SD IDs for notes access (empty if no notes access) */
  sdIds: Set<string>;
  /** Concrete folder IDs for folder-scoped access (null = all folders in authorized SDs) */
  folderIds: Set<string> | null;
  /** Whether the token can create/rename/delete storage directories */
  hasSdAdminAccess: boolean;
  /** Whether the token may subscribe to the SSE /events stream */
  hasEventsSubscribeAccess: boolean;
}

/**
 * Resolve abstract access scope to concrete IDs using the database.
 *
 * This translates slugs → projectIds, derives SD associations,
 * and builds the concrete sets used for endpoint enforcement.
 */
export async function resolveAccessScope(
  scope: CLIAccessScope,
  database: SqliteDatabase
): Promise<ResolvedAccessScope> {
  const projectRepo = database.getProjectRepository();

  // 1. Resolve project IDs
  const projectIds = new Set<string>();
  const projectSdIds = new Set<string>();

  if (scope.projects.mode === 'all') {
    const allProjects = await projectRepo.listProjects();
    for (const p of allProjects) {
      projectIds.add(p.id);
      projectSdIds.add(p.sdId);
    }
  } else {
    // Resolve each allowed slug across all SDs
    const allProjects = await projectRepo.listProjects();
    for (const slug of scope.projects.allowedSlugs) {
      const slugLower = slug.toLowerCase();
      const match = allProjects.find((p) => p.slugPrefix.toLowerCase() === slugLower);
      if (match) {
        projectIds.add(match.id);
        projectSdIds.add(match.sdId);
      }
    }
  }

  // 2. Resolve storage access
  const hasNotesAccess = scope.storage.mode !== 'none';
  const sdIds = new Set<string>();
  let folderIds: Set<string> | null = null;

  if (hasNotesAccess) {
    switch (scope.storage.mode) {
      case 'sd-scoped':
        // SD-scoped: use the SDs from authorized projects
        if (scope.storage.allowedSdIds && scope.storage.allowedSdIds.length > 0) {
          for (const id of scope.storage.allowedSdIds) {
            sdIds.add(id);
          }
        } else {
          // Default: SDs of authorized projects
          for (const id of projectSdIds) {
            sdIds.add(id);
          }
        }
        break;

      case 'folder-scoped':
        // Folder-scoped: resolve folder IDs to their SDs
        folderIds = new Set<string>();
        if (scope.storage.folderAccess) {
          for (const fid of scope.storage.folderAccess.allowedFolderIds) {
            folderIds.add(fid);

            const folder = await database.getFolder(fid);
            if (folder) {
              sdIds.add(folder.sdId);
            } else {
              // Folder not in DB cache yet — fall back to project SDs
              // This handles the case where folder cache hasn't been populated
              for (const id of projectSdIds) {
                sdIds.add(id);
              }
            }

            // If inheritSubfolders, add all child folders recursively
            if (scope.storage.folderAccess.inheritSubfolders) {
              await addChildFolders(database, fid, folderIds);
            }
          }
        }
        break;

      case 'all': {
        // All SDs
        const allSds = await database.getAllStorageDirs();
        for (const sd of allSds) {
          sdIds.add(sd.id);
        }
        break;
      }
    }
  }

  return {
    projectIds,
    hasNotesAccess,
    sdIds,
    folderIds,
    hasSdAdminAccess: scope.sdAdmin === true,
    hasEventsSubscribeAccess: scope.events?.subscribe === true,
  };
}

/**
 * Recursively add child folder IDs.
 */
async function addChildFolders(
  database: Pick<SqliteDatabase, 'getChildFolders'>,
  parentId: string,
  folderIds: Set<string>
): Promise<void> {
  const children = await database.getChildFolders(parentId);
  for (const child of children) {
    folderIds.add(child.id);
    await addChildFolders(database, child.id, folderIds);
  }
}
