/**
 * Folder Path Utilities
 *
 * Utilities for building folder paths and formatting them for display.
 * Shared between desktop and iOS applications.
 */

export interface FolderInfo {
  id: string;
  name: string;
  parentId: string | null;
}

/**
 * Build a folder path by traversing parent folders up to the root.
 *
 * Example: For a folder hierarchy like "Work > Projects > Q1",
 * returns "Work / Projects / Q1"
 *
 * @param folderId - The ID of the folder to build the path for
 * @param folders - Array of all folders to search through
 * @returns The folder path as a string, separated by " / ", or empty string if folder not found
 */
export function buildFolderPath(
  folderId: string,
  folders: FolderInfo[]
): string {
  const folder = folders.find((f) => f.id === folderId);
  if (!folder) return '';

  const path: string[] = [folder.name];
  let currentFolder = folder;

  // Traverse up the parent chain
  while (currentFolder.parentId) {
    const parent = folders.find((f) => f.id === currentFolder.parentId);
    if (!parent) break;
    path.unshift(parent.name); // Add to beginning
    currentFolder = parent;
  }

  return path.join(' / ');
}

/**
 * Get the full folder path for a note, including the SD name.
 *
 * This combines the SD name (if provided) with the folder path.
 * Format: "SD Name / Folder / Subfolder" or just "SD Name" for root notes.
 *
 * @param folderId - The folder ID of the note (null for root notes)
 * @param sdName - The name of the Storage Directory (optional)
 * @param folders - Array of all folders to search through
 * @returns The full path including SD name, or null if no SD/folder info available
 */
export function getFolderPathForNote(
  folderId: string | null,
  sdName: string | undefined,
  folders: FolderInfo[]
): string | null {
  const folderPath = folderId ? buildFolderPath(folderId, folders) : '';

  // If no SD name and no folder path, return null
  if (!sdName && !folderPath) return null;

  // Build full path: "SD Name / Folder / Path"
  if (folderPath) {
    return sdName ? `${sdName} / ${folderPath}` : folderPath;
  } else {
    // Root note - just show SD name
    return sdName || null;
  }
}
