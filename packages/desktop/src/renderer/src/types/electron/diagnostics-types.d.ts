/**
 * Diagnostics Data Types
 *
 * Extracted from electron.d.ts for reuse across APIs.
 */

/**
 * Duplicate note entry
 */
export interface DuplicateNoteEntry {
  noteId: string;
  noteTitle: string;
  instances: {
    sdId: number;
    sdName: string;
    sdPath: string;
    modifiedAt: string;
    size: number;
    blockCount: number;
    preview: string;
  }[];
}

/**
 * Orphaned CRDT file
 */
export interface OrphanedCRDTFile {
  noteId: string;
  sdId: number;
  sdName: string;
  sdPath: string;
  filePath: string;
  title: string;
  preview: string;
  modifiedAt: string;
  size: number;
  blockCount: number;
}

/**
 * Missing CRDT file
 */
export interface MissingCRDTFile {
  noteId: string;
  noteTitle: string;
  sdId: number;
  sdName: string;
  sdPath: string;
  expectedPath: string;
  lastModified: string;
}

/**
 * Stale migration lock
 */
export interface StaleMigrationLock {
  sdId: number;
  sdName: string;
  sdPath: string;
  lockPath: string;
  ageMinutes: number;
  createdAt: string;
}

/**
 * Orphaned activity log
 */
export interface OrphanedActivityLog {
  instanceId: string;
  sdId: number;
  sdName: string;
  sdPath: string;
  logPath: string;
  lastSeen: string;
  daysSinceLastSeen: number;
  sizeBytes: number;
}
