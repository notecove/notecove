/**
 * Note Data Types
 *
 * Extracted from electron.d.ts for reuse across APIs.
 */

/**
 * Note list item (returned by note.list and link.getBacklinks)
 */
export interface NoteListItem {
  id: string;
  title: string;
  sdId: string;
  folderId: string | null;
  created: number;
  modified: number;
  deleted: boolean;
  pinned: boolean;
  contentPreview: string;
  contentText: string;
  listPosition?: string | null;
  folderListPosition?: string | null;
}

/**
 * Enriched backlink item with optional task metadata
 */
export interface BacklinkListItem extends NoteListItem {
  task?: {
    projectSlugPrefix: string;
    slug: string;
    stateName: string;
    stateColor: string;
  };
}

/**
 * Note info (returned by note.getInfo)
 */
export interface NoteInfo {
  id: string;
  title: string;
  sdId: string;
  sdName: string;
  sdPath: string;
  folderId: string | null;
  folderName: string | null;
  folderPath: string | null;
  fullFolderPath: string;
  created: number;
  modified: number;
  tags: string[];
  characterCount: number;
  wordCount: number;
  paragraphCount: number;
  vectorClock: Record<string, { sequence: number; offset: number; file: string }>;
  documentHash: string;
  crdtUpdateCount: number;
  noteDirPath: string;
  totalFileSize: number;
  snapshotCount: number;
  deleted: boolean;
  pinned: boolean;
  contentPreview: string;
}

/**
 * Note search result
 */
export interface NoteSearchResult {
  noteId: string;
  title: string;
  snippet: string;
  rank: number;
}

/**
 * Sync event (for note sync tracking)
 */
export interface NoteSyncEvent {
  id: string;
  timestamp: number;
  noteId: string;
  direction: 'outgoing' | 'incoming';
  instanceId: string;
  summary: string;
  sequence: number;
  updateSize: number;
}

/**
 * History timeline session
 */
export interface HistorySession {
  id: string;
  startTime: number;
  endTime: number;
  updateCount: number;
  instanceIds: string[];
  updates: {
    instanceId: string;
    timestamp: number;
    sequence: number;
    data: Uint8Array;
  }[];
}

/**
 * History stats
 */
export interface HistoryStats {
  totalUpdates: number;
  totalSessions: number;
  firstEdit: number | null;
  lastEdit: number | null;
  instanceCount: number;
  instances: string[];
}

/**
 * Link autocomplete result
 */
export interface LinkAutocompleteResult {
  id: string;
  title: string;
  sdId: string;
  folderId: string | null;
  folderPath: string;
  created: number;
  modified: number;
}

/**
 * Folder autocomplete result
 */
export interface FolderAutocompleteResult {
  id: string;
  name: string;
  path: string;
  sdId: string;
  sdName: string;
}

/**
 * Note heading
 */
export interface NoteHeading {
  text: string;
  level: number;
  id: string;
}
