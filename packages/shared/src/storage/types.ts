/**
 * File system abstraction types
 * These interfaces allow the storage layer to be implemented differently
 * on different platforms (Node.js for desktop, native APIs for iOS)
 */

/**
 * Sync Directory structure paths
 */
export interface SyncDirectoryPaths {
  root: string;
  notes: string;
  tasks: string;
  folders: string;
  activity: string;
  /** Profile presence files - identifies who is using this SD */
  profiles: string;
  /** Project CRDT storage */
  projects: string;
  /** Smart Folders singleton CRDT storage */
  virtualFolders: string;
  /** Deletion log files */
  deleted: string;
}

/**
 * Paths for a specific note
 */
export interface NotePaths {
  root: string;
  /** @deprecated Use logs instead - legacy .yjson format */
  updates: string;
  snapshots: string;
  /** New append-only log format */
  logs: string;
  /** Co-located media attachments */
  attachments: string;
}

/**
 * Paths for a specific task
 */
export interface TaskPaths {
  root: string;
  /** @deprecated Use logs instead - legacy .yjson format */
  updates: string;
  snapshots: string;
  /** New append-only log format */
  logs: string;
  /** Co-located media attachments */
  attachments: string;
}

/**
 * Paths for a specific project
 */
export interface ProjectPaths {
  root: string;
  /** @deprecated Use logs instead - legacy .yjson format */
  updates: string;
  snapshots: string;
  /** New append-only log format */
  logs: string;
}

/**
 * File system operations abstraction
 * Platform-specific implementations must provide these operations
 */
export interface FileSystemAdapter {
  /**
   * Check if a path exists
   */
  exists(path: string): Promise<boolean>;

  /**
   * Create a directory (and parent directories if needed)
   */
  mkdir(path: string): Promise<void>;

  /**
   * Read a file as binary data
   */
  readFile(path: string): Promise<Uint8Array>;

  /**
   * Write a file atomically (with temp file + rename)
   */
  writeFile(path: string, data: Uint8Array): Promise<void>;

  /**
   * Append data to a file (creates file if it doesn't exist)
   * For append-only log files
   */
  appendFile(path: string, data: Uint8Array): Promise<void>;

  /**
   * Delete a file
   */
  deleteFile(path: string): Promise<void>;

  /**
   * List files in a directory
   */
  listFiles(path: string): Promise<string[]>;

  /**
   * Join path segments
   */
  joinPath(...segments: string[]): string;

  /**
   * Get the base name of a path
   */
  basename(path: string): string;

  /**
   * Get file stats (size, timestamps)
   */
  stat(path: string): Promise<FileStats>;

  /**
   * Write data at a specific offset in an existing file (optional)
   * Used for crash-safe snapshot status byte updates.
   * If not implemented, falls back to read-modify-write.
   */
  seekWrite?(path: string, offset: number, data: Uint8Array): Promise<void>;

  /**
   * Read the byte range [start, end) of a file (optional), plus the file's total size.
   * Lets callers stream large files (e.g. video) without loading them whole. Offsets are
   * logical: for an encrypting adapter they address the plaintext. `end` is clamped to the
   * file size; a range past the end yields empty data.
   */
  readFileRange?(
    path: string,
    start: number,
    end: number
  ): Promise<{ data: Uint8Array; totalSize: number }>;

  /**
   * Rename a file or directory.
   * Used for atomic writes and profile ID migration.
   */
  rename(oldPath: string, newPath: string): Promise<void>;
}

/**
 * File statistics
 */
export interface FileStats {
  size: number; // File size in bytes
  mtimeMs: number; // Modified time in milliseconds
  ctimeMs: number; // Created time in milliseconds
  isDirectory?: boolean; // True if path is a directory
}

/**
 * File watcher abstraction
 */
export interface FileWatcher {
  /**
   * Watch a directory for changes
   */
  watch(path: string, callback: (event: FileWatchEvent) => void): Promise<void>;

  /**
   * Stop watching
   */
  unwatch(): Promise<void>;
}

/**
 * File watch event types
 */
export enum FileWatchEventType {
  Added = 'added',
  Changed = 'changed',
  Deleted = 'deleted',
}

/**
 * File watch event
 */
export interface FileWatchEvent {
  type: FileWatchEventType;
  path: string;
  filename: string;
}

/**
 * SD (Sync Directory) configuration
 */
export interface SyncDirectoryConfig {
  id: string;
  path: string;
  label: string; // User-friendly name
}

/**
 * Update file metadata
 */
export interface UpdateFile {
  filename: string;
  path: string;
  instanceId: string;
  documentId: string; // note-id or sd-id
  timestamp: number;
}
