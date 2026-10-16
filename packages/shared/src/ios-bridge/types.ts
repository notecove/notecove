/**
 * iOS Bridge Types
 *
 * Shared type definitions for the iOS bridge interface.
 */

// Types for folder data exposed to Swift
export interface FolderInfo {
  id: string;
  name: string;
  parentId: string | null;
  sdId: string;
  order: number;
  deleted: boolean;
}

// Types for note metadata exposed to Swift
export interface NoteInfo {
  id: string;
  title: string;
  preview: string;
  folderId: string | null;
  created: number; // Unix timestamp in ms
  modified: number; // Unix timestamp in ms
  deleted: boolean;
  pinned: boolean;
}

// Types for task metadata exposed to Swift (extends NoteInfo with task-specific fields)
export interface TaskInfo extends NoteInfo {
  // Task-specific CRDT fields
  isTask: boolean;
  projectId: string | null;
  stateId: string | null;
  typeId: string | null;
  typeIds: string[]; // Multi-type support (always present; derived from typeId when typeIds not set)
  priority: number | null; // 1-5 (1=highest, 5=lowest)
  parentTaskId: string | null;
  assigneeId: string | null;
  // Slug information (computed from project + task number)
  slug: {
    prefix: string;
    number: number;
    short: string; // "ABC-123"
    full: string; // "task/ABC/123"
  };
  // Relationship counts (computed from database/CRDT)
  childCount: number;
  blockerCount: number; // Uncompleted blocker count (will be recomputed from DB)
  totalBlockerCount: number; // Total blocker count regardless of completion state
  discoveredFromCount: number;
}

// Types for projects metadata exposed to Swift
export interface ProjectsInfo {
  projects: Array<{
    id: string;
    name: string;
    slugPrefix: string;
    sdId: string;
    description: string | null;
    defaultFolderId: string | null;
    deleted: boolean;
    purged: boolean;
    created: number;
    modified: number;
    // Nested configurations
    states: Array<{
      id: string;
      name: string;
      color: string;
      isTerminal: boolean;
      order: number;
    }>;
    types: Array<{
      id: string;
      name: string;
      icon?: string;
      order: number;
    }>;
    boards: Array<{
      id: string;
      name: string;
      boardType: 'state-based' | 'custom';
      columns: Array<{
        id: string;
        name: string;
        stateId?: string;
        filter?: string;
        color?: string;
        /** JSON column sort (GH #54) */
        sort?: string;
        order: number;
      }>;
    }>;
  }>;
}

// Types for image references in notes
export interface ImageReference {
  imageId: string;
  sdId: string;
  alt: string;
}

// Types for comments (with Uint8Array fields serialized as base64)
export interface SerializedCommentThread {
  id: string;
  noteId: string;
  anchorStartBase64: string; // Uint8Array as base64
  anchorEndBase64: string; // Uint8Array as base64
  originalText: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  /** Serialized ProseMirror doc (rich comment); absent for legacy comments */
  contentJson?: string;
  created: number;
  modified: number;
  resolved: boolean;
  resolvedBy?: string;
  resolvedAt?: number;
}

export interface SerializedCommentReply {
  id: string;
  threadId: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  /** Serialized ProseMirror doc (rich reply); absent for legacy replies */
  contentJson?: string;
  created: number;
  modified: number;
}

export interface SerializedCommentReaction {
  id: string;
  targetType: 'thread' | 'reply';
  targetId: string;
  emoji: string;
  authorId: string;
  authorName: string;
  created: number;
}

// Types for smart folder metadata exposed to Swift
export interface SmartFolderInfo {
  id: string;
  name: string;
  icon: string;
  filterJson: string; // JSON-encoded FilterConfig
  sortJson: string; // JSON-encoded SortConfig
  sdId: string;
  created: number; // Unix timestamp in ms
  modified: number; // Unix timestamp in ms
  deleted: boolean;
}

// Vector clock tracking for incremental note loading
// Same format as desktop: {instanceId: {sequence, offset, file}}
export interface VectorClockEntry {
  sequence: number;
  offset: number;
  file: string;
}
export type VectorClock = Record<string, VectorClockEntry>;
