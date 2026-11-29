/**
 * Export and Import Data Types
 *
 * Extracted from electron.d.ts for reuse across APIs.
 */

/**
 * Note for export
 */
export interface NoteForExport {
  id: string;
  title: string;
  folderId: string | null;
  sdId: string;
  content: unknown;
  isEmpty: boolean;
  pinned: boolean;
  created: number;
  modified: number;
}

/**
 * Task body content for export (metadata like state/priority/assignee/project
 * is fetched separately via window.electronAPI.task.get)
 */
export interface TaskForExport {
  id: string;
  title: string;
  folderId: string | null;
  sdId: string;
  content: unknown;
  isEmpty: boolean;
  pinned: boolean;
  created: number;
  modified: number;
}

/**
 * Import scan file
 */
export interface ImportScanFile {
  absolutePath: string;
  relativePath: string;
  name: string;
  parentPath: string;
  size: number;
  modifiedAt: number;
}

/**
 * Import tree node
 */
export interface ImportTreeNode {
  name: string;
  path: string;
  isFolder: boolean;
  children?: ImportTreeNode[];
}

/**
 * Import scan result
 */
export interface ImportScanResult {
  rootPath: string;
  isDirectory: boolean;
  totalFiles: number;
  totalSize: number;
  files: ImportScanFile[];
  tree: ImportTreeNode;
}

/**
 * Import options
 */
export interface ImportOptions {
  sdId: string;
  targetFolderId: string | null;
  folderMode: 'preserve' | 'container' | 'flatten';
  containerName?: string;
  duplicateHandling: 'rename' | 'skip';
}

/**
 * Import result
 */
export interface ImportResult {
  success: boolean;
  notesCreated?: number;
  foldersCreated?: number;
  skipped?: number;
  noteIds?: string[];
  folderIds?: string[];
  error?: string;
}

/**
 * Import progress
 */
export interface ImportProgress {
  phase: 'scanning' | 'folders' | 'notes' | 'complete' | 'cancelled' | 'error';
  processedFiles: number;
  totalFiles: number;
  currentFile?: string;
  foldersCreated: number;
  notesCreated: number;
  notesSkipped: number;
  errors: { type: string; item: string; message: string }[];
}
