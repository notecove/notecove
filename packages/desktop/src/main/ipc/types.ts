/**
 * IPC Protocol Types
 *
 * Defines the communication protocol between main and renderer processes.
 */

/**
 * Note metadata
 */
export interface NoteMetadata {
  noteId: string;
  sdId: string;
  title: string;
  folderId: string;
  createdAt: number;
  modifiedAt: number;
  deleted: boolean;
  pinned: boolean;
}

/**
 * Sync progress information
 */
export interface SyncProgress {
  sdId: string;
  totalFiles: number;
  processedFiles: number;
  phase: 'scanning' | 'indexing' | 'complete';
}

/**
 * Sync status information for UI status indicator
 */
export interface SyncStatus {
  /** Total pending sync count across all SDs */
  pendingCount: number;
  /** Per-SD sync status */
  perSd: {
    sdId: string;
    sdName: string;
    pendingCount: number;
    pendingNoteIds: string[];
    /** Whether this SD's first activity-log catch-up pass (post-setup) has finished. */
    initialSyncComplete: boolean;
  }[];
  /** Whether any sync is in progress */
  isSyncing: boolean;
}
