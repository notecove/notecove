/**
 * IPC Protocol Types
 *
 * Defines the communication protocol between main and renderer processes.
 */

import type {
  NoteCache,
  StorageDir,
  PollingGroupStoredSettings,
  PollingGroupStatus,
} from '@notecove/shared';

/**
 * Commands (renderer → main)
 */
export interface IPCCommands {
  // Note operations
  'note:load': (noteId: string) => Promise<void>;
  'note:unload': (noteId: string) => Promise<void>;
  'note:applyUpdate': (
    noteId: string,
    update: Uint8Array,
    skipTimestampUpdate?: boolean
  ) => Promise<void>;
  'note:create': (sdId: string, folderId: string, initialContent: string) => Promise<string>;
  'note:delete': (noteId: string) => Promise<void>;
  'note:move': (noteId: string, newFolderId: string) => Promise<void>;
  'note:getMetadata': (noteId: string) => Promise<NoteMetadata>;
  'note:list': (sdId: string, folderId?: string | null) => Promise<NoteCache[]>;

  // Folder operations
  'folder:create': (sdId: string, parentId: string, name: string) => Promise<string>;
  'folder:delete': (folderId: string) => Promise<void>;

  // Storage Directory operations
  'sd:list': () => Promise<StorageDir[]>;
  'sd:create': (name: string, path: string) => Promise<string>;
  'sd:setActive': (sdId: string) => Promise<void>;
  'sd:getActive': () => Promise<string | null>;

  // App state operations
  'appState:get': (key: string) => Promise<string | null>;
  'appState:set': (key: string, value: string) => Promise<void>;

  // Sync status operations
  'sync:getStatus': () => Promise<SyncStatus>;

  // Polling group settings operations
  'polling:getSettings': () => Promise<PollingGroupStoredSettings>;
  'polling:setSettings': (settings: Partial<PollingGroupStoredSettings>) => Promise<void>;
  'polling:getSettingsForSd': (sdId: string) => Promise<PollingGroupStoredSettings>;
  'polling:setSettingsForSd': (
    sdId: string,
    settings: Partial<PollingGroupStoredSettings>
  ) => Promise<void>;
  'polling:getGroupStatus': () => Promise<PollingGroupStatus | null>;
}

/**
 * Events (main → renderer)
 */
export interface IPCEvents {
  // Note events
  'note:updated': (noteId: string, update: Uint8Array) => void;
  'note:deleted': (noteId: string) => void;

  // Folder events
  'folder:updated': (folderId: string) => void;

  // Sync events
  'sync:progress': (sdId: string, progress: SyncProgress) => void;
  'sync:status-changed': (status: SyncStatus) => void;
}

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
  }[];
  /** Whether any sync is in progress */
  isSyncing: boolean;
}
