/**
 * Folder and Storage Directory Data Types
 *
 * Extracted from electron.d.ts for reuse across APIs.
 */

/**
 * Folder list item
 */
export interface FolderListItem {
  id: string;
  name: string;
  parentId: string | null;
  sdId: string;
  order: number;
  deleted: boolean;
}

/**
 * Storage directory list item
 */
export interface SDListItem {
  id: string;
  name: string;
  path: string;
  created: number;
  isActive: boolean;
  /** True when the SD's files are encrypted (NCE1) */
  encrypted?: boolean;
}

/**
 * Folder child info
 */
export interface FolderChildInfo {
  hasChildren: boolean;
  childCount: number;
  descendantCount: number;
}

/**
 * Folders grouped by storage directory
 */
export interface SDFolderGroup {
  sdId: string;
  sdName: string;
  folders: FolderListItem[];
}
