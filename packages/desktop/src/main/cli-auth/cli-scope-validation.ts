/**
 * Scope validation and resolution for CLI init.
 *
 * Validates that all references in a CLIAccessScope are valid:
 * - Project slugs exist
 * - Folder IDs exist, folder paths resolve to IDs
 *
 * Returns a resolved scope (with paths converted to IDs) and
 * human-readable details for the approval dialog.
 */

import type { CLIAccessScope } from './cli-auth-store.js';
import type { SqliteDatabase } from '../database/index.js';
import { parseFolderRef } from './cli-folder-path.js';

/**
 * Human-readable details about the resolved scope, for display in the approval dialog.
 */
export interface ResolvedScopeDetails {
  /** Map of slug → project name for each allowed slug */
  projectNames: Record<string, string>;
  /** Map of folder ID → human-readable path for each allowed folder */
  folderPaths: Record<string, string>;
}

export interface ValidationResult {
  /** The scope with folder paths resolved to IDs */
  resolvedScope: CLIAccessScope;
  /** Human-readable details for the approval dialog */
  resolvedDetails: ResolvedScopeDetails;
}

/**
 * Validate and resolve a CLI access scope against the database.
 * Throws an error with a descriptive message if validation fails.
 */
export async function validateAndResolveScope(
  scope: CLIAccessScope,
  database: SqliteDatabase
): Promise<ValidationResult> {
  const details: ResolvedScopeDetails = {
    projectNames: {},
    folderPaths: {},
  };

  // 1. Validate project slugs
  if (scope.projects.mode === 'allowlist') {
    const projectRepo = database.getProjectRepository();
    const allProjects = await projectRepo.listProjects();

    for (const slug of scope.projects.allowedSlugs) {
      const match = allProjects.find((p) => p.slugPrefix.toLowerCase() === slug.toLowerCase());
      if (!match) {
        const available = allProjects.map((p) => p.slugPrefix).join(', ');
        throw new Error(
          `Project "${slug}" not found. Available projects: ${available || '(none)'}`
        );
      }
      details.projectNames[slug] = match.name;
    }
  }

  // 2. Validate and resolve folder references
  if (
    scope.storage.mode === 'folder-scoped' &&
    scope.storage.folderAccess &&
    scope.storage.folderAccess.allowedFolderIds.length > 0
  ) {
    const resolvedFolderIds: string[] = [];

    // Determine which SDs to search (based on project scope)
    const searchSdIds = await getAuthorizedSdIds(scope, database);

    for (const ref of scope.storage.folderAccess.allowedFolderIds) {
      const parsed = parseFolderRef(ref);

      if (parsed.kind === 'error') {
        throw new Error(`Invalid folder reference "${ref}": ${parsed.message}`);
      }

      if (parsed.kind === 'id') {
        // It's a base32 ID - look it up directly
        const folder = await database.getFolder(parsed.id);
        if (!folder) {
          throw new Error(`Folder ID "${parsed.id}" not found`);
        }
        resolvedFolderIds.push(parsed.id);
        // Resolve the ID to a human-readable path
        details.folderPaths[parsed.id] = await computeFolderPath(database, parsed.id);
      } else {
        // It's a path - resolve it
        const folderId = await resolveFolderPath(
          database,
          parsed.segments,
          searchSdIds,
          parsed.sdName,
          ref
        );
        resolvedFolderIds.push(folderId);
        details.folderPaths[folderId] = parsed.segments.join('/');
      }
    }

    // Return scope with paths resolved to IDs
    const resolvedScope: CLIAccessScope = {
      ...scope,
      storage: {
        ...scope.storage,
        folderAccess: {
          ...scope.storage.folderAccess,
          allowedFolderIds: resolvedFolderIds,
        },
      },
    };

    return { resolvedScope, resolvedDetails: details };
  }

  // No folder resolution needed
  return { resolvedScope: scope, resolvedDetails: details };
}

/**
 * Get the SD IDs that the scope authorizes (for folder path searches).
 */
async function getAuthorizedSdIds(
  scope: CLIAccessScope,
  database: SqliteDatabase
): Promise<Set<string>> {
  const sdIds = new Set<string>();

  if (scope.projects.mode === 'all') {
    const sds = await database.getAllStorageDirs();
    for (const sd of sds) {
      sdIds.add(sd.id);
    }
  } else {
    const projectRepo = database.getProjectRepository();
    const allProjects = await projectRepo.listProjects();
    for (const slug of scope.projects.allowedSlugs) {
      const match = allProjects.find((p) => p.slugPrefix.toLowerCase() === slug.toLowerCase());
      if (match) {
        sdIds.add(match.sdId);
      }
    }
  }

  return sdIds;
}

/**
 * Resolve a folder path to a folder ID by walking the folder tree.
 */
async function resolveFolderPath(
  database: SqliteDatabase,
  segments: string[],
  authorizedSdIds: Set<string>,
  sdName: string | undefined,
  originalRef: string
): Promise<string> {
  // Determine which SDs to search
  let targetSdIds: string[];

  if (sdName) {
    // SD-prefixed: find the SD by name
    const allSds = await database.getAllStorageDirs();
    const matchingSd = allSds.find((sd) => sd.name.toLowerCase() === sdName.toLowerCase());
    if (!matchingSd) {
      const available = allSds.map((sd) => sd.name).join(', ');
      throw new Error(
        `Storage directory "${sdName}" not found. Available: ${available || '(none)'}`
      );
    }
    targetSdIds = [matchingSd.id];
  } else {
    targetSdIds = [...authorizedSdIds];
  }

  // Search each target SD for the path
  const matches: Array<{ folderId: string; sdName: string }> = [];

  for (const sdId of targetSdIds) {
    const folderId = await walkFolderPath(database, sdId, segments);
    if (folderId) {
      const allSds = await database.getAllStorageDirs();
      const sd = allSds.find((s) => s.id === sdId);
      matches.push({ folderId, sdName: sd?.name ?? sdId });
    }
  }

  if (matches.length === 0) {
    throw new Error(`Folder path "${originalRef}" not found in any authorized storage directory`);
  }

  if (matches.length > 1) {
    const sdNames = matches.map((m) => m.sdName).join(', ');
    throw new Error(
      `Folder path "${originalRef}" is ambiguous - found in multiple storage directories: ${sdNames}. ` +
        `Use SD-prefixed format to disambiguate: /${matches[0]!.sdName}/${segments.join('/')}`
    );
  }

  return matches[0]!.folderId;
}

/**
 * Walk a folder path within a single SD, returning the folder ID or null.
 */
async function walkFolderPath(
  database: SqliteDatabase,
  sdId: string,
  segments: string[]
): Promise<string | null> {
  // Start at root folders for this SD
  let currentFolders = await database.getRootFolders(sdId);

  for (let i = 0; i < segments.length; i++) {
    const segmentName = segments[i]!.toLowerCase();
    const match = currentFolders.find((f) => f.name.toLowerCase() === segmentName);

    if (!match) {
      return null;
    }

    if (i === segments.length - 1) {
      // Last segment - this is the target
      return match.id;
    }

    // Walk deeper
    currentFolders = await database.getChildFolders(match.id);
  }

  return null;
}

/**
 * Compute a human-readable path for a folder by walking up the parent chain.
 */
async function computeFolderPath(database: SqliteDatabase, folderId: string): Promise<string> {
  const parts: string[] = [];
  let currentId: string | null = folderId;

  while (currentId) {
    const folder = await database.getFolder(currentId);
    if (!folder) break;
    parts.unshift(folder.name);
    currentId = folder.parentId;
  }

  return parts.join('/');
}
