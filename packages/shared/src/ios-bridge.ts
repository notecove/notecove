/**
 * iOS Bridge Entry Point
 *
 * This file serves as the entry point for the bundled JavaScript that runs
 * in JavaScriptCore on iOS. It exposes a global NoteCoveBridge object that
 * Swift can call into.
 *
 * All I/O operations (file reads/writes) are delegated back to Swift via
 * callbacks. This keeps the JavaScript pure and testable.
 */

import * as Y from 'yjs';
import * as lib0 from 'lib0';
import {
  NoteDoc,
  FolderTreeDoc,
  ProjectsDoc,
  extractTitleFromFragment,
  parseUpdateFilename,
  generateUpdateFilename,
  parseSnapshotFilename,
  parsePackFilename,
  UpdateType,
  type UpdateFileMetadata,
  type SnapshotFileMetadata,
  type PackFileMetadata,
} from './crdt/index.js';
import { extractHeadingsFromFragment, type HeadingInfo } from './utils/heading-extractor.js';
import {
  parseLogFile,
  createLogFile,
  writeLogRecord,
  LOG_HEADER_SIZE,
  createSnapshotFile,
  parseSnapshotFile,
  type VectorClockEntry as BinaryVectorClockEntry,
} from './storage/binary-format.js';
import { generateCompactId } from './utils/uuid-encoding.js';
import { parseActivityFilename as sharedParseActivityFilename } from './storage/activity-sync.js';
import { compactActivityLogContent } from './storage/activity-logger.js';
import { formatTaskSlug, MIN_UNIQUE_PREFIX_LENGTH } from './utils/task-slug.js';
import type { CommentThread, CommentReply, CommentReaction } from './comments/types.js';
import { extractTags as sharedExtractTags } from './utils/tag-extractor.js';
import {
  buildFolderPath as sharedBuildFolderPath,
  getFolderPathForNote as sharedGetFolderPathForNote,
} from './utils/folder-path.js';
import {
  getRecentlyDeletedFolderId as sharedGetRecentlyDeletedFolderId,
  isRecentlyDeletedFolder as sharedIsRecentlyDeletedFolder,
} from './database/types.js';
import {
  selectSnapshotsForRetention as sharedSelectSnapshotsForRetention,
  type SnapshotRetentionPolicy,
} from './storage/snapshot-cleanup.js';
import type { SnapshotFileInfo } from './storage/snapshot-reader.js';
import { decompress as zstdDecompress } from 'fzstd';
import {
  PollingGroup,
  mergePollingSettings,
  type PollingGroupAddInput,
  type PollingItemType,
  type PollingGroupReason,
} from './storage/polling-group.js';

// Types for folder data exposed to Swift
interface FolderInfo {
  id: string;
  name: string;
  parentId: string | null;
  sdId: string;
  order: number;
  deleted: boolean;
}

// Types for note metadata exposed to Swift
interface NoteInfo {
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
interface TaskInfo extends NoteInfo {
  // Task-specific CRDT fields
  isTask: boolean;
  projectId: string | null;
  stateId: string | null;
  typeId: string | null;
  priority: number | null; // 1-5 (1=lowest, 5=highest)
  color: string | null; // TaskColor: red, orange, yellow, green, teal, blue, purple, pink, gray
  parentTaskId: string | null;
  // Slug information (computed from project + task number)
  slug: {
    prefix: string;
    number: number;
    short: string; // "ABC-123"
    full: string; // "task/ABC/123"
  };
  // Relationship counts (computed from database/CRDT)
  childCount: number;
  blockerCount: number;
  discoveredFromCount: number;
}

// Types for projects metadata exposed to Swift
interface ProjectsInfo {
  projects: Array<{
    id: string;
    name: string;
    slugPrefix: string;
    sdId: string;
    defaultFolderId: string | null;
    deleted: boolean;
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
      columns: Array<{
        id: string;
        name: string;
        stateId?: string;
        filter?: string;
        color?: string;
        order: number;
      }>;
    }>;
  }>;
}

// Types for image references in notes
interface ImageReference {
  imageId: string;
  sdId: string;
  alt: string;
}

// Types for comments (with Uint8Array fields serialized as base64)
interface SerializedCommentThread {
  id: string;
  noteId: string;
  anchorStartBase64: string; // Uint8Array as base64
  anchorEndBase64: string; // Uint8Array as base64
  originalText: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  created: number;
  modified: number;
  resolved: boolean;
  resolvedBy?: string;
  resolvedAt?: number;
}

interface SerializedCommentReply {
  id: string;
  threadId: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  created: number;
  modified: number;
}

interface SerializedCommentReaction {
  id: string;
  targetType: 'thread' | 'reply';
  targetId: string;
  emoji: string;
  authorId: string;
  authorName: string;
  created: number;
}

// Types for the bridge interface
interface NoteCoveBridge {
  // Note operations
  createNote(noteId: string): void;
  applyUpdate(noteId: string, updateBase64: string): void;
  applyLogFile(noteId: string, logFileBase64: string): number; // Returns number of updates applied
  // Apply multiple log files in a single bridge call (reduces Swift↔JS overhead)
  applyMultipleLogFiles(
    noteId: string,
    files: Array<{ base64Data: string; filename: string }>,
    withTracking: boolean
  ): number;
  getDocumentState(noteId: string): string;
  extractTitle(stateBase64: string): string;
  extractContent(stateBase64: string): string;
  extractNoteMetadata(noteId: string): NoteInfo; // Extract metadata from loaded note
  extractContentAsHTML(noteId: string): string; // Get note content as HTML for rendering
  extractImageReferences(noteId: string): ImageReference[]; // Get all image references in note
  extractHeadings(noteId: string): HeadingInfo[]; // Get all headings from note for link autocomplete
  closeNote(noteId: string): void;
  isNoteOpen(noteId: string): boolean; // Check if a note is currently open
  moveNoteToFolder(noteId: string, folderId: string | null): string; // Move note to folder, returns update base64
  setPinned(noteId: string, pinned: boolean): string; // Set pinned state, returns update base64

  // Comment operations
  getCommentThreads(noteId: string): SerializedCommentThread[];
  getCommentReplies(noteId: string, threadId: string): SerializedCommentReply[];
  getCommentReactions(noteId: string, threadId: string): SerializedCommentReaction[];
  addCommentThread(
    noteId: string,
    thread: Omit<SerializedCommentThread, 'id'>
  ): { threadId: string; updateBase64: string };
  updateCommentThread(
    noteId: string,
    threadId: string,
    updates: Partial<
      Pick<SerializedCommentThread, 'content' | 'resolved' | 'resolvedBy' | 'resolvedAt'>
    >
  ): string; // Returns updateBase64
  deleteCommentThread(noteId: string, threadId: string): string; // Returns updateBase64
  addCommentReply(
    noteId: string,
    threadId: string,
    reply: Omit<SerializedCommentReply, 'id' | 'threadId'>
  ): { replyId: string; updateBase64: string };
  updateCommentReply(noteId: string, threadId: string, replyId: string, content: string): string; // Returns updateBase64
  deleteCommentReply(noteId: string, threadId: string, replyId: string): string; // Returns updateBase64
  addCommentReaction(
    noteId: string,
    reaction: Omit<SerializedCommentReaction, 'id'>
  ): { reactionId: string; updateBase64: string };
  removeCommentReaction(noteId: string, threadId: string, reactionId: string): string; // Returns updateBase64
  generateCommentId(): string;

  // Folder tree operations
  createFolderTree(sdId: string): void;
  loadFolderTree(sdId: string, stateBase64: string): void;
  applyFolderTreeUpdate(sdId: string, updateBase64: string): void;
  applyFolderTreeLogFile(sdId: string, logFileBase64: string): number; // Returns number of updates applied
  getFolderTreeState(sdId: string): string;
  extractFolders(sdId: string): FolderInfo[];
  closeFolderTree(sdId: string): void;

  // Folder manipulation operations - all return incremental updates
  createFolder(
    sdId: string,
    parentId: string | null,
    name: string
  ): { folderId: string; updateBase64: string };
  renameFolder(sdId: string, folderId: string, newName: string): string; // Returns updateBase64
  deleteFolder(sdId: string, folderId: string): { updateBase64: string; parentId: string | null };
  moveFolder(sdId: string, folderId: string, newParentId: string | null): string; // Returns updateBase64
  reorderFolder(sdId: string, folderId: string, newIndex: number): string; // Returns updateBase64
  generateFolderId(): string;

  // Projects operations
  createProjectsDoc(sdId: string): void; // Create a new ProjectsDoc for SD
  createProjectsDocWithGuid(sdId: string, guid: string): void; // Create ProjectsDoc with explicit GUID
  loadProjectsDoc(sdId: string, stateBase64: string): void; // Load ProjectsDoc from base64 state
  applyProjectsUpdate(sdId: string, updateBase64: string): void; // Apply update to ProjectsDoc
  applyProjectsLogFile(sdId: string, logFileBase64: string): number; // Parse and apply projects log file
  getProjectsState(sdId: string): string; // Get ProjectsDoc state as base64
  extractProjects(sdId: string): ProjectsInfo; // Extract all projects with configs
  closeProjectsDoc(sdId: string): void; // Close ProjectsDoc

  // Task metadata operations
  extractTaskMetadata(noteId: string): TaskInfo; // Extract enhanced task metadata from loaded note
  computeTaskSlug(taskId: string, projectSlugPrefix: string): { short: string; full: string }; // Compute task slug

  // File name parsing utilities
  parseUpdateFilename(filename: string): UpdateFileMetadata | null;
  generateUpdateFilename(
    type: UpdateType,
    instanceId: string,
    documentId: string,
    timestamp?: number,
    sequence?: number
  ): string;
  parseSnapshotFilename(filename: string): SnapshotFileMetadata | null;
  parsePackFilename(filename: string): PackFileMetadata | null;

  // Log file creation utilities
  createLogFileFromUpdate(updateBase64: string, timestamp: number, sequence?: number): string;
  createLogRecordFromUpdate(updateBase64: string, timestamp: number, sequence?: number): string;
  generateLogFilename(profileId: string, instanceId: string, timestamp: number): string;
  getLogHeaderSize(): number;

  // ID generation
  generateNoteId(): string;

  // Memory management
  clearDocumentCache(): void;
  getOpenDocumentCount(): number;

  // Activity sync helpers
  // Process an activity file and return notes that need syncing
  // Returns: Array of {noteId, profileId, sequence, instanceId}
  processActivityFile(
    filename: string,
    content: string,
    ownProfileId: string,
    ownInstanceId: string
  ): Array<{
    noteId: string;
    profileId: string;
    sequence: number;
    instanceId: string; // From filename, for CRDT file matching
  }>;

  // Reset activity sync watermarks (e.g., when switching SDs)
  resetActivityWatermarks(): void;

  // Initialize activity watermarks from persisted DB data
  // Called on bridge init to restore watermarks from previous session
  initActivityWatermarks(): void;

  // Get current watermark for a file (for debugging)
  getActivityWatermark(filenameOrInstanceId: string): number;

  // Compact activity log content (for iOS to call when log reaches 100k entries)
  compactActivityLog(
    content: string,
    maxEntries?: number
  ): { compacted: string; lineCount: number } | null;

  // Parse activity filename to extract profileId and instanceId
  parseActivityFilename(filename: string): { profileId: string | null; instanceId: string } | null;

  // Shared utility functions
  extractTags(text: string): string[]; // Extract tags from text content
  buildFolderPath(folderId: string, folders: FolderInfo[]): string; // Build folder path from folder ID
  getFolderPathForNote(
    folderId: string | null,
    sdName: string | undefined,
    folders: FolderInfo[]
  ): string | null; // Get full folder path including SD name

  // Recently Deleted folder utilities
  getRecentlyDeletedFolderId(sdId: string | undefined): string; // Get folder ID for Recently Deleted virtual folder
  isRecentlyDeletedFolder(folderId: string): boolean; // Check if folder ID is a Recently Deleted folder

  // Note delete/restore operations
  markNoteDeleted(noteId: string): string; // Soft delete a note, returns update as base64
  markNoteRestored(noteId: string): string; // Restore a deleted note, returns update as base64

  // Snapshot caching operations (matches desktop format)
  // Load note from cached state, returns true if cache was used
  loadNoteFromCache(noteId: string, cachedStateBase64: string, vectorClockJson: string): boolean;
  // Apply a log file and update vector clock, returns number of updates applied
  // filename format: {profileId}.{instanceId}.{timestamp}.crdtlog (also accepts legacy underscore format)
  applyLogFileWithTracking(noteId: string, logFileBase64: string, filename: string): number;
  // Get the current vector clock for a note as JSON (matches desktop VectorClock format)
  getVectorClock(noteId: string): string;
  // Check if log file has new records based on vector clock
  // Returns: { shouldApply: boolean, startSequence: number } - startSequence is 0 to apply all records
  shouldApplyLogFile(
    vectorClockJson: string,
    filename: string,
    instanceId: string
  ): { shouldApply: boolean; startSequence: number };
  // Parse a log filename to extract instanceId (for vector clock lookup)
  parseLogFilename(
    filename: string
  ): { profileId: string | null; instanceId: string; timestamp: number } | null;

  // Filesystem snapshot operations (for cross-device sync via iCloud/Google Drive)
  // Create a snapshot binary for writing to filesystem
  // Returns: { filename: string, data: string } where data is base64-encoded binary
  createSnapshotForFilesystem(
    noteId: string,
    profileId: string,
    instanceId: string
  ): { filename: string; data: string } | null;
  // Parse a snapshot binary from filesystem
  // Returns: { vectorClock: string, documentState: string } where both are JSON/base64
  parseSnapshotFromFilesystem(
    base64Data: string
  ): { vectorClock: string; documentState: string; complete: boolean } | null;
  // List snapshot files in a directory and return metadata
  // Returns array of { filename, profileId, instanceId, timestamp }
  listSnapshotFiles(files: string[]): Array<{
    filename: string;
    profileId: string | null;
    instanceId: string;
    timestamp: number;
  }>;
  // Generate a snapshot filename with the correct format
  generateSnapshotFilename(profileId: string, instanceId: string, timestamp: number): string;

  // Snapshot cleanup with exponential decay (Phase 12)
  // Select which snapshots to retain based on deterministic decay algorithm
  // Returns array of filenames to KEEP (iOS handles deletion)
  selectSnapshotsForRetention(
    files: string[],
    nowMs: number,
    policy?: { weeklyForWeeks: number; monthlyForMonths: number }
  ): string[];

  // zstd Decompression (Phase 13)
  // Note: Compression is handled natively in Swift using the zstd.swift package.
  // Decompression uses the pure-JS fzstd library (no WASM needed for JavaScriptCore).
  decompressZstd(base64Data: string): string;
  isZstdCompressed(base64Data: string): boolean;

  // Polling Group operations (shared PollingGroup class, iOS-tuned settings)
  pollingGroupAdd(inputJson: string): void;
  pollingGroupRemove(itemId: string, itemType: string, sdId: string): void;
  pollingGroupGetNextBatch(maxCount: number): string;
  pollingGroupMarkPolled(itemId: string, itemType: string, sdId: string, wasHit: boolean): void;
  pollingGroupCheckExitCriteria(itemId: string, itemType: string, sdId: string): boolean;
  pollingGroupSetOpenItems(sdId: string, itemType: string, itemIdsJson: string): void;
  pollingGroupSetItemsInLists(sdId: string, itemType: string, itemIdsJson: string): void;
  pollingGroupGetStatus(): string;
  pollingGroupClear(): void;
  pollingGroupRunFullRepoll(itemsJson: string): void;

  // Internal state
  _openNotes: Map<string, Y.Doc>;
  _openFolderTrees: Map<string, FolderTreeDoc>;
  _openProjectsDocs: Map<string, ProjectsDoc>;
  _activityWatermarks: Map<string, number>; // instanceId -> line count
  _noteVectorClocks: Map<string, VectorClock>; // noteId -> VectorClock
}

// Initialize the global bridge object
declare global {
  var NoteCoveBridge: NoteCoveBridge | undefined;
  interface Window {
    NoteCoveBridge: NoteCoveBridge;
  }

  // File I/O functions exposed from Swift
  function _swiftReadFile(path: string): string | null;
  function _swiftWriteFile(path: string, base64Data: string): boolean;
  function _swiftDeleteFile(path: string): boolean;
  function _swiftListFiles(directory: string, pattern: string | null): string[];
  function _swiftFileExists(path: string): boolean;
  function _swiftCreateDirectory(path: string): boolean;

  // Activity watermark persistence functions exposed from Swift
  function _swiftSaveActivityWatermark(instanceId: string, lineCount: number): boolean;
  function _swiftLoadActivityWatermarks(): string; // JSON array of {instanceId, lineCount}
}

// Storage for open documents
const openNotes = new Map<string, Y.Doc>();
const openFolderTrees = new Map<string, FolderTreeDoc>();
const openProjectsDocs = new Map<string, ProjectsDoc>(); // sdId -> ProjectsDoc
const activityWatermarks = new Map<string, number>(); // filename -> line count processed

// Reference counting for open notes (prevents "already open" errors)
const noteRefCounts = new Map<string, number>();

// Vector clock tracking for incremental note loading
// Same format as desktop: {instanceId: {sequence, offset, file}}
// Maps noteId -> VectorClock
interface VectorClockEntry {
  sequence: number;
  offset: number;
  file: string;
}
type VectorClock = Record<string, VectorClockEntry>;
const noteVectorClocks = new Map<string, VectorClock>();

// Polling group instance with iOS-tuned settings
// - Lower poll rate (iOS has 3s tick vs desktop 500ms)
// - Lower burst cap for battery conservation
const pollingGroup = new PollingGroup(
  mergePollingSettings({
    pollRatePerMinute: 40,
    maxBurstPerSecond: 5,
  })
);

/**
 * Parse a log filename to extract components.
 * Supports both formats:
 * - New dot format: {profileId}.{instanceId}.{timestamp}.crdtlog
 * - Old underscore format: {profileId}_{instanceId}_{timestamp}.crdtlog
 */
function parseLogFilenameHelper(
  filename: string
): { profileId: string | null; instanceId: string; timestamp: number } | null {
  // Strip .zst suffix if present (compressed log files)
  const baseName = filename.endsWith('.zst') ? filename.slice(0, -4) : filename;

  // Try new dot format first: {profileId}.{instanceId}.{timestamp}.crdtlog
  const dotMatch = baseName.match(/^(.+)\.([^.]+)\.(\d+)\.crdtlog$/);
  if (dotMatch && dotMatch[1] && dotMatch[2] && dotMatch[3]) {
    return {
      profileId: dotMatch[1],
      instanceId: dotMatch[2],
      timestamp: parseInt(dotMatch[3], 10),
    };
  }

  // Try old underscore format: {instanceId}_{timestamp}.crdtlog (no profileId)
  // or {profileId}_{instanceId}_{timestamp}.crdtlog
  const underscoreMatch = baseName.match(/^(.+)_(\d+)\.crdtlog$/);
  if (underscoreMatch && underscoreMatch[1] && underscoreMatch[2]) {
    const prefix = underscoreMatch[1];
    const timestamp = parseInt(underscoreMatch[2], 10);

    // Check if prefix contains underscore (has profileId)
    const lastUnderscore = prefix.lastIndexOf('_');
    if (lastUnderscore > 0) {
      return {
        profileId: prefix.substring(0, lastUnderscore),
        instanceId: prefix.substring(lastUnderscore + 1),
        timestamp,
      };
    }

    // No underscore in prefix, entire prefix is instanceId
    return {
      profileId: null,
      instanceId: prefix,
      timestamp,
    };
  }

  return null;
}

// Utility: Base64 encoding/decoding
function base64ToUint8Array(base64: string): Uint8Array {
  if (!base64) {
    console.log('[ios-bridge] base64ToUint8Array: received empty string');
    return new Uint8Array(0);
  }
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

// Utility: Decode LEB128 varint at a specific offset
function decodeVarintAt(buffer: Uint8Array, offset: number): { value: number; bytesRead: number } {
  let value = 0;
  let shift = 0;
  let bytesRead = 0;

  for (;;) {
    if (offset + bytesRead >= buffer.length) {
      throw new Error('Incomplete varint: buffer ends mid-encoding');
    }

    const byte = buffer[offset + bytesRead];
    bytesRead++;

    // Add the low 7 bits to our value
    value += (byte & 0x7f) * Math.pow(2, shift);
    shift += 7;

    // If high bit is not set, this is the last byte
    if ((byte & 0x80) === 0) {
      break;
    }

    // Safety check for overflow
    if (shift > 56) {
      throw new Error('Varint too large for safe JavaScript integer');
    }
  }

  return { value, bytesRead };
}

function uint8ArrayToBase64(bytes: Uint8Array | undefined | null): string {
  if (!bytes) {
    console.log('[ios-bridge] uint8ArrayToBase64: received null/undefined');
    return '';
  }
  let binaryString = '';
  for (let i = 0; i < bytes.length; i++) {
    binaryString += String.fromCharCode(bytes[i]);
  }
  return btoa(binaryString);
}

// ==================== Comment Serialization Helpers ====================

/**
 * Serialize a CommentThread for Swift (converts Uint8Array to base64)
 */
function serializeCommentThread(thread: CommentThread): SerializedCommentThread {
  // Debug: log thread fields
  console.log(
    '[ios-bridge] serializeCommentThread: id=',
    thread.id,
    'anchorStart type=',
    typeof thread.anchorStart,
    'anchorEnd type=',
    typeof thread.anchorEnd
  );

  return {
    id: thread.id,
    noteId: thread.noteId,
    anchorStartBase64: uint8ArrayToBase64(thread.anchorStart),
    anchorEndBase64: uint8ArrayToBase64(thread.anchorEnd),
    originalText: thread.originalText ?? '',
    authorId: thread.authorId ?? '',
    authorName: thread.authorName ?? '',
    authorHandle: thread.authorHandle ?? '',
    content: thread.content ?? '',
    created: thread.created ?? 0,
    modified: thread.modified ?? 0,
    resolved: thread.resolved ?? false,
    resolvedBy: thread.resolvedBy,
    resolvedAt: thread.resolvedAt,
  };
}

/**
 * Deserialize a CommentThread from Swift (converts base64 to Uint8Array)
 */
function deserializeCommentThread(
  serialized: Omit<SerializedCommentThread, 'id'>
): Omit<CommentThread, 'id'> {
  return {
    noteId: serialized.noteId,
    anchorStart: base64ToUint8Array(serialized.anchorStartBase64),
    anchorEnd: base64ToUint8Array(serialized.anchorEndBase64),
    originalText: serialized.originalText,
    authorId: serialized.authorId,
    authorName: serialized.authorName,
    authorHandle: serialized.authorHandle,
    content: serialized.content,
    created: serialized.created,
    modified: serialized.modified,
    resolved: serialized.resolved,
    resolvedBy: serialized.resolvedBy,
    resolvedAt: serialized.resolvedAt,
  };
}

/**
 * Serialize a CommentReply for Swift
 */
function serializeCommentReply(reply: CommentReply): SerializedCommentReply {
  return {
    id: reply.id,
    threadId: reply.threadId,
    authorId: reply.authorId,
    authorName: reply.authorName,
    authorHandle: reply.authorHandle,
    content: reply.content,
    created: reply.created,
    modified: reply.modified,
  };
}

/**
 * Serialize a CommentReaction for Swift
 */
function serializeCommentReaction(reaction: CommentReaction): SerializedCommentReaction {
  return {
    id: reaction.id,
    targetType: reaction.targetType,
    targetId: reaction.targetId,
    emoji: reaction.emoji,
    authorId: reaction.authorId,
    authorName: reaction.authorName,
    created: reaction.created,
  };
}

// ==================== File I/O Wrappers ====================

/**
 * Read a file from the file system
 * @param path Absolute path to the file
 * @returns File contents as Uint8Array, or null if file doesn't exist
 */
export function readFile(path: string): Uint8Array | null {
  const base64 = _swiftReadFile(path);
  if (!base64) {
    return null;
  }
  return base64ToUint8Array(base64);
}

/**
 * Write a file to the file system (atomic write)
 * @param path Absolute path to the file
 * @param data File contents
 * @returns true on success, false on failure
 */
export function writeFile(path: string, data: Uint8Array): boolean {
  const base64 = uint8ArrayToBase64(data);
  return _swiftWriteFile(path, base64);
}

/**
 * Delete a file from the file system
 * @param path Absolute path to the file
 * @returns true on success, false on failure
 */
export function deleteFile(path: string): boolean {
  return _swiftDeleteFile(path);
}

/**
 * List files in a directory, optionally filtered by pattern
 * @param directory Absolute path to the directory
 * @param pattern Optional glob pattern (e.g., "*.yjson")
 * @returns Array of absolute file paths
 */
export function listFiles(directory: string, pattern?: string): string[] {
  return _swiftListFiles(directory, pattern ?? null);
}

/**
 * Check if a file exists
 * @param path Absolute path to check
 * @returns true if file exists, false otherwise
 */
export function fileExists(path: string): boolean {
  return _swiftFileExists(path);
}

/**
 * Create a directory (with intermediate directories)
 * @param path Absolute path to the directory
 * @returns true on success, false on failure
 */
export function createDirectory(path: string): boolean {
  return _swiftCreateDirectory(path);
}

// Store references to imported utility functions to avoid name collisions in bridge object
const _getRecentlyDeletedFolderId = sharedGetRecentlyDeletedFolderId;
const _isRecentlyDeletedFolder = sharedIsRecentlyDeletedFolder;
const _buildFolderPath = sharedBuildFolderPath;
const _getFolderPathForNote = sharedGetFolderPathForNote;
const _extractTags = sharedExtractTags;

// Create the bridge object
const bridge: NoteCoveBridge = {
  // ==================== Note Operations ====================

  createNote(noteId: string): void {
    // Reference counting: if already open, just increment ref count
    if (openNotes.has(noteId)) {
      const count = noteRefCounts.get(noteId) ?? 1;
      noteRefCounts.set(noteId, count + 1);
      return; // Already open, no need to create again
    }

    const noteDoc = new NoteDoc(noteId);
    // Note: We don't call initializeNote() here because we don't have metadata yet
    // The note structure will be initialized when first edited

    openNotes.set(noteId, noteDoc.doc);
    noteRefCounts.set(noteId, 1);
  },

  applyUpdate(noteId: string, updateBase64: string): void {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const updateBytes = base64ToUint8Array(updateBase64);
    Y.applyUpdate(doc, updateBytes);
  },

  applyLogFile(noteId: string, logFileBase64: string): number {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const fileBytes = base64ToUint8Array(logFileBase64);
    const parsed = parseLogFile(fileBytes);

    let applied = 0;
    for (const record of parsed.records) {
      Y.applyUpdate(doc, record.data);
      applied++;
    }

    return applied;
  },

  applyMultipleLogFiles(
    noteId: string,
    files: Array<{ base64Data: string; filename: string }>,
    withTracking: boolean
  ): number {
    console.log(
      `[ios-bridge] applyMultipleLogFiles: noteId=${noteId}, files=${files.length}, withTracking=${withTracking}`
    );
    const doc = openNotes.get(noteId);
    if (!doc) {
      console.log(`[ios-bridge] applyMultipleLogFiles: note ${noteId} is NOT open!`);
      throw new Error(`Note ${noteId} is not open`);
    }

    let totalApplied = 0;

    for (const file of files) {
      console.log(
        `[ios-bridge] applyMultipleLogFiles: applying ${file.filename} (${file.base64Data?.length ?? 0} base64 chars)`
      );
      try {
        if (withTracking) {
          totalApplied += bridge.applyLogFileWithTracking(noteId, file.base64Data, file.filename);
        } else {
          totalApplied += bridge.applyLogFile(noteId, file.base64Data);
        }
        console.log(`[ios-bridge] applyMultipleLogFiles: ${file.filename} applied OK`);
      } catch (e) {
        console.warn(
          `[ios-bridge] Error applying log file ${file.filename}:`,
          e instanceof Error ? e.message : e
        );
        // Continue with next file
      }
    }

    console.log(`[ios-bridge] applyMultipleLogFiles: totalApplied=${totalApplied}`);
    return totalApplied;
  },

  getDocumentState(noteId: string): string {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    // Debug: log comment info when getting state
    const noteDoc = new NoteDoc(noteId, doc);
    const commentsSize = noteDoc.comments.size;
    console.log(
      '[ios-bridge] getDocumentState: note',
      noteId,
      'has',
      commentsSize,
      'comments in Y.Map'
    );

    const stateBytes = Y.encodeStateAsUpdate(doc);
    return uint8ArrayToBase64(stateBytes);
  },

  extractTitle(stateBase64: string): string {
    const stateBytes = base64ToUint8Array(stateBase64);

    // Create a temporary doc to decode the state
    const tempDoc = new Y.Doc();
    Y.applyUpdate(tempDoc, stateBytes);

    // Extract the fragment and get the title
    const fragment = tempDoc.getXmlFragment('content');
    const title = extractTitleFromFragment(fragment);

    tempDoc.destroy();
    return title;
  },

  extractContent(stateBase64: string): string {
    const stateBytes = base64ToUint8Array(stateBase64);
    // Create a temporary doc to decode the state
    const tempDoc = new Y.Doc();
    Y.applyUpdate(tempDoc, stateBytes);
    // Extract all text content from the fragment
    const fragment = tempDoc.getXmlFragment('content');
    let contentText = '';

    // Recursively extract text from elements
    const extractText = (elem: Y.XmlElement): string => {
      let text = '';
      elem.forEach((child) => {
        if (child instanceof Y.XmlText) {
          text += String(child.toString());
        } else if (child instanceof Y.XmlElement) {
          text += extractText(child);
        }
      });
      return text;
    };

    // Iterate through all top-level items
    fragment.forEach((item) => {
      if (item instanceof Y.XmlText) {
        contentText += String(item.toString()) + '\n';
      } else if (item instanceof Y.XmlElement) {
        contentText += extractText(item) + '\n';
      }
    });

    tempDoc.destroy();
    return contentText;
  },

  extractNoteMetadata(noteId: string): NoteInfo {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const metadata = doc.getMap('metadata');
    const content = doc.getXmlFragment('content');
    const isTask = (metadata.get('isTask') as boolean | undefined) ?? false;

    // Log CRDT content structure for tasks
    if (isTask) {
      console.log(`[ios-bridge] Extracting metadata for task: ${noteId}`);
      console.log(`[ios-bridge] Content fragment length: ${content.length}`);
      console.log(`[ios-bridge] Content structure:`);
      content.forEach((item, index) => {
        if (item instanceof Y.XmlElement) {
          console.log(`  [${index}] XmlElement nodeName="${item.nodeName}"`);
          let itemText = '';
          item.forEach((child) => {
            if (child instanceof Y.XmlText) {
              itemText += String(child.toString());
            }
          });
          console.log(
            `      Text content: "${itemText.substring(0, 100)}${itemText.length > 100 ? '...' : ''}"`
          );
        } else if (item instanceof Y.XmlText) {
          const text = String(item.toString());
          console.log(
            `  [${index}] XmlText: "${text.substring(0, 100)}${text.length > 100 ? '...' : ''}"`
          );
        }
      });
    }

    // Extract title using the helper
    const title = extractTitleFromFragment(content);

    // Extract preview text (first ~200 chars of content)
    let previewText = '';
    const extractText = (elem: Y.XmlElement): string => {
      let text = '';
      elem.forEach((child) => {
        if (child instanceof Y.XmlText) {
          text += String(child.toString());
        } else if (child instanceof Y.XmlElement) {
          text += extractText(child);
        }
      });
      return text;
    };

    // Skip first paragraph (title) and get content preview
    let isFirst = true;
    content.forEach((item) => {
      if (isFirst) {
        isFirst = false;
        return; // Skip title
      }
      if (item instanceof Y.XmlText) {
        previewText += String(item.toString()) + ' ';
      } else if (item instanceof Y.XmlElement) {
        previewText += extractText(item) + ' ';
      }
    });
    const preview = previewText.trim().slice(0, 200);

    if (isTask) {
      console.log(`[ios-bridge] Extracted title: "${title}"`);
      console.log(
        `[ios-bridge] Extracted preview: "${preview.substring(0, 100)}${preview.length > 100 ? '...' : ''}"`
      );
    }

    const now = Date.now();
    return {
      id: (metadata.get('id') as string) ?? noteId,
      title,
      preview,
      folderId: (metadata.get('folderId') as string | null) ?? null,
      created: (metadata.get('created') as number) ?? now,
      modified: (metadata.get('modified') as number) ?? now,
      deleted: (metadata.get('deleted') as boolean) ?? false,
      pinned: (metadata.get('pinned') as boolean) ?? false,
    };
  },

  extractContentAsHTML(noteId: string): string {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const content = doc.getXmlFragment('content');

    // Convert Y.XmlFragment to HTML
    const convertToHTML = (elem: Y.XmlElement | Y.XmlText): string => {
      if (elem instanceof Y.XmlText) {
        let text: string = String(elem.toString());
        // Apply marks (bold, italic, etc.)
        const attrs = elem.getAttributes();
        if (attrs.bold) text = `<strong>${text}</strong>`;
        if (attrs.italic) text = `<em>${text}</em>`;
        if (attrs.underline) text = `<u>${text}</u>`;
        if (attrs.strike) text = `<s>${text}</s>`;
        if (attrs.code) text = `<code>${text}</code>`;
        return text;
      }

      const tagName = elem.nodeName;
      let html = '';

      // Get attributes
      const attrs = elem.getAttributes();

      // Handle specific node types
      switch (tagName) {
        case 'paragraph':
          html = '<p>';
          elem.forEach((child) => {
            if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</p>';
          break;

        case 'heading': {
          const level = attrs.level || 1;
          html = `<h${level}>`;
          elem.forEach((child) => {
            if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += `</h${level}>`;
          break;
        }

        case 'bulletList':
          html = '<ul>';
          elem.forEach((child) => {
            if (child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</ul>';
          break;

        case 'orderedList':
          html = '<ol>';
          elem.forEach((child) => {
            if (child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</ol>';
          break;

        case 'listItem':
          html = '<li>';
          elem.forEach((child) => {
            if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</li>';
          break;

        case 'taskList':
          html = '<div class="task-list">';
          elem.forEach((child) => {
            if (child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</div>';
          break;

        case 'taskItem': {
          // Support tri-state: 'unchecked', 'checked', 'nope' (or legacy 'true'/'false')
          const checked = attrs.checked as string | boolean | undefined;
          let state: 'unchecked' | 'checked' | 'nope' = 'unchecked';
          if (checked === 'checked' || checked === 'true' || checked === true) {
            state = 'checked';
          } else if (checked === 'nope') {
            state = 'nope';
          }
          const isCompleted = state === 'checked' || state === 'nope';
          const checkboxClass = `task-checkbox task-checkbox-${state}`;
          const contentClass = isCompleted ? 'task-content completed' : 'task-content';
          html = `<div class="task-item" data-checked="${state}">`;
          html += `<span class="${checkboxClass}"></span>`;
          html += `<span class="${contentClass}">`;
          elem.forEach((child) => {
            if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</span></div>';
          break;
        }

        case 'blockquote':
          html = '<blockquote>';
          elem.forEach((child) => {
            if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</blockquote>';
          break;

        case 'codeBlock': {
          const lang = attrs.language || '';
          html = `<pre><code class="language-${lang}">`;
          elem.forEach((child) => {
            if (child instanceof Y.XmlText) {
              html += String(child.toString()).replace(/</g, '&lt;').replace(/>/g, '&gt;');
            }
          });
          html += '</code></pre>';
          break;
        }

        case 'horizontalRule':
          html = '<hr>';
          break;

        case 'image': {
          const src = attrs.src || '';
          const alt = attrs.alt || '';
          const title = attrs.title || '';
          // Image src will be replaced on iOS side with local file path
          html = `<img src="${src}" alt="${alt}" title="${title}" class="note-image">`;
          break;
        }

        case 'notecoveImage': {
          // NoteCove image node - stored in SD media folder
          // Output with data attributes for Swift to resolve
          const imageId = attrs.imageId || '';
          const sdId = attrs.sdId || '';
          const imgAlt = attrs.alt || '';
          const caption = attrs.caption || '';
          const width = attrs.width || '';

          // Use a custom URL scheme that WKWebView's scheme handler will intercept
          // Format: notecove://image/{sdId}/{imageId}
          let imgHtml = `<figure class="notecove-image" data-image-id="${imageId}" data-sd-id="${sdId}">`;
          imgHtml += `<img src="notecove://image/${sdId}/${imageId}" alt="${imgAlt}"`;
          if (width) {
            imgHtml += ` style="width: ${width}"`;
          }
          imgHtml += ` class="notecove-image-element">`;
          if (caption) {
            imgHtml += `<figcaption>${caption}</figcaption>`;
          }
          imgHtml += '</figure>';
          html = imgHtml;
          break;
        }

        case 'table':
          html = '<table>';
          elem.forEach((child) => {
            if (child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</table>';
          break;

        case 'tableRow':
          html = '<tr>';
          elem.forEach((child) => {
            if (child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</tr>';
          break;

        case 'tableHeader':
          html = '<th>';
          elem.forEach((child) => {
            if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</th>';
          break;

        case 'tableCell':
          html = '<td>';
          elem.forEach((child) => {
            if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</td>';
          break;

        case 'hardBreak':
          html = '<br>';
          break;

        default:
          // Generic element handling
          html = `<div class="${tagName}">`;
          elem.forEach((child) => {
            if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
              html += convertToHTML(child);
            }
          });
          html += '</div>';
      }

      return html;
    };

    let html = '';
    content.forEach((item) => {
      if (item instanceof Y.XmlText || item instanceof Y.XmlElement) {
        html += convertToHTML(item);
      }
    });

    return html;
  },

  extractImageReferences(noteId: string): ImageReference[] {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const content = doc.getXmlFragment('content');
    const images: ImageReference[] = [];

    // Recursively find all notecoveImage nodes
    const findImages = (elem: Y.XmlElement | Y.XmlText): void => {
      if (elem instanceof Y.XmlText) {
        return;
      }

      const tagName = elem.nodeName;
      if (tagName === 'notecoveImage') {
        const attrs = elem.getAttributes();
        const imageId = attrs.imageId;
        const sdId = attrs.sdId;
        if (imageId && sdId) {
          images.push({
            imageId: String(imageId),
            sdId: String(sdId),
            alt: String(attrs.alt || ''),
          });
        }
      }

      // Recurse into children
      elem.forEach((child) => {
        if (child instanceof Y.XmlElement) {
          findImages(child);
        }
      });
    };

    content.forEach((item) => {
      if (item instanceof Y.XmlElement) {
        findImages(item);
      }
    });

    return images;
  },

  extractHeadings(noteId: string): HeadingInfo[] {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    const content = doc.getXmlFragment('content');
    return extractHeadingsFromFragment(content);
  },

  closeNote(noteId: string): void {
    const doc = openNotes.get(noteId);
    if (!doc) {
      return; // Already closed
    }

    // Reference counting: only actually close when ref count reaches 0
    const count = noteRefCounts.get(noteId) ?? 1;
    if (count > 1) {
      noteRefCounts.set(noteId, count - 1);
      return; // Still has references, don't actually close
    }

    doc.destroy();
    openNotes.delete(noteId);
    noteRefCounts.delete(noteId);
    noteVectorClocks.delete(noteId); // Clean up vector clock tracking
  },

  isNoteOpen(noteId: string): boolean {
    return openNotes.has(noteId);
  },

  moveNoteToFolder(noteId: string, folderId: string | null): string {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    // Capture state vector before mutation for delta encoding
    const sv = Y.encodeStateVector(doc);

    // Update the note's folderId metadata
    const metadata = doc.getMap('metadata');
    doc.transact(() => {
      metadata.set('folderId', folderId);
      metadata.set('modified', Date.now());
    });

    // Return only the delta (not full state)
    const update = Y.encodeStateAsUpdate(doc, sv);
    return uint8ArrayToBase64(update);
  },

  setPinned(noteId: string, pinned: boolean): string {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    // Capture state vector before mutation for delta encoding
    const sv = Y.encodeStateVector(doc);

    // Update the note's pinned metadata
    const metadata = doc.getMap('metadata');
    doc.transact(() => {
      metadata.set('pinned', pinned);
      metadata.set('modified', Date.now());
    });

    // Return only the delta (not full state)
    const update = Y.encodeStateAsUpdate(doc, sv);
    return uint8ArrayToBase64(update);
  },

  // ==================== Folder Tree Operations ====================

  createFolderTree(sdId: string): void {
    // If already open, just return (idempotent)
    if (openFolderTrees.has(sdId)) {
      return;
    }

    const folderTree = new FolderTreeDoc(sdId);
    openFolderTrees.set(sdId, folderTree);
  },

  loadFolderTree(sdId: string, stateBase64: string): void {
    if (openFolderTrees.has(sdId)) {
      throw new Error(`Folder tree for SD ${sdId} is already open`);
    }

    const folderTree = new FolderTreeDoc(sdId);
    const stateBytes = base64ToUint8Array(stateBase64);
    folderTree.applyUpdate(stateBytes);

    openFolderTrees.set(sdId, folderTree);
  },

  applyFolderTreeUpdate(sdId: string, updateBase64: string): void {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    const updateBytes = base64ToUint8Array(updateBase64);
    folderTree.applyUpdate(updateBytes);
  },

  applyFolderTreeLogFile(sdId: string, logFileBase64: string): number {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    const fileBytes = base64ToUint8Array(logFileBase64);
    const parsed = parseLogFile(fileBytes);

    let applied = 0;
    for (const record of parsed.records) {
      folderTree.applyUpdate(record.data);
      applied++;
    }

    return applied;
  },

  getFolderTreeState(sdId: string): string {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    const stateBytes = folderTree.encodeStateAsUpdate();
    return uint8ArrayToBase64(stateBytes);
  },

  closeFolderTree(sdId: string): void {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      return; // Already closed
    }

    folderTree.destroy();
    openFolderTrees.delete(sdId);
  },

  extractFolders(sdId: string): FolderInfo[] {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    // Use getVisibleFolders to filter out deleted folders and orphans
    const folders = folderTree.getVisibleFolders();
    return folders.map((f) => ({
      id: f.id,
      name: f.name,
      parentId: f.parentId,
      sdId: f.sdId,
      order: f.order,
      deleted: f.deleted,
    }));
  },

  // ==================== Folder Manipulation Operations ====================

  // Returns { folderId: string, updateBase64: string } - the new folder ID and the incremental update
  createFolder(
    sdId: string,
    parentId: string | null,
    name: string
  ): { folderId: string; updateBase64: string } {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    // Generate new folder ID
    const folderId = generateCompactId();

    // Determine order: place at end of siblings
    const siblings = parentId ? folderTree.getChildFolders(parentId) : folderTree.getRootFolders();
    const maxOrder = siblings.length > 0 ? Math.max(...siblings.map((f) => f.order)) : -1;
    const order = maxOrder + 1;

    // Capture the update from the operation
    let updateBytes: Uint8Array | null = null;
    const updateHandler = (update: Uint8Array) => {
      updateBytes = update;
    };
    folderTree.doc.on('update', updateHandler);

    try {
      // Create the folder
      folderTree.createFolder({
        id: folderId,
        name,
        parentId,
        sdId,
        order,
        deleted: false,
      });
    } finally {
      folderTree.doc.off('update', updateHandler);
    }

    if (!updateBytes) {
      throw new Error('No update generated from createFolder');
    }

    return {
      folderId,
      updateBase64: uint8ArrayToBase64(updateBytes),
    };
  },

  // Returns the incremental update as base64
  renameFolder(sdId: string, folderId: string, newName: string): string {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    let updateBytes: Uint8Array | null = null;
    const updateHandler = (update: Uint8Array) => {
      updateBytes = update;
    };
    folderTree.doc.on('update', updateHandler);

    try {
      folderTree.updateFolder(folderId, { name: newName });
    } finally {
      folderTree.doc.off('update', updateHandler);
    }

    if (!updateBytes) {
      throw new Error('No update generated from renameFolder');
    }

    return uint8ArrayToBase64(updateBytes);
  },

  // Returns { updateBase64: string, parentId: string | null } - the incremental update and the deleted folder's parent
  deleteFolder(sdId: string, folderId: string): { updateBase64: string; parentId: string | null } {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    // Get the folder's parent before deleting (for note migration)
    const folder = folderTree.getFolder(folderId);
    const parentId = folder?.parentId ?? null;

    let updateBytes: Uint8Array | null = null;
    const updateHandler = (update: Uint8Array) => {
      updateBytes = update;
    };
    folderTree.doc.on('update', updateHandler);

    try {
      folderTree.deleteFolder(folderId);
    } finally {
      folderTree.doc.off('update', updateHandler);
    }

    if (!updateBytes) {
      throw new Error('No update generated from deleteFolder');
    }

    return {
      updateBase64: uint8ArrayToBase64(updateBytes),
      parentId,
    };
  },

  // Returns the incremental update as base64
  moveFolder(sdId: string, folderId: string, newParentId: string | null): string {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    // Get order for new location (place at end of new siblings)
    const newSiblings = newParentId
      ? folderTree.getChildFolders(newParentId)
      : folderTree.getRootFolders();
    const maxOrder = newSiblings.length > 0 ? Math.max(...newSiblings.map((f) => f.order)) : -1;

    let updateBytes: Uint8Array | null = null;
    const updateHandler = (update: Uint8Array) => {
      updateBytes = update;
    };
    folderTree.doc.on('update', updateHandler);

    try {
      folderTree.updateFolder(folderId, {
        parentId: newParentId,
        order: maxOrder + 1,
      });
    } finally {
      folderTree.doc.off('update', updateHandler);
    }

    if (!updateBytes) {
      throw new Error('No update generated from moveFolder');
    }

    return uint8ArrayToBase64(updateBytes);
  },

  // Returns the incremental update as base64
  reorderFolder(sdId: string, folderId: string, newIndex: number): string {
    const folderTree = openFolderTrees.get(sdId);
    if (!folderTree) {
      throw new Error(`Folder tree for SD ${sdId} is not open`);
    }

    let updateBytes: Uint8Array | null = null;
    const updateHandler = (update: Uint8Array) => {
      updateBytes = update;
    };
    folderTree.doc.on('update', updateHandler);

    try {
      folderTree.reorderFolder(folderId, newIndex);
    } finally {
      folderTree.doc.off('update', updateHandler);
    }

    if (!updateBytes) {
      throw new Error('No update generated from reorderFolder');
    }

    return uint8ArrayToBase64(updateBytes);
  },

  generateFolderId(): string {
    return generateCompactId();
  },

  // ==================== Projects Operations ====================

  createProjectsDoc(sdId: string): void {
    // If already open, just return (idempotent)
    if (openProjectsDocs.has(sdId)) {
      return;
    }

    const projectsDoc = ProjectsDoc.create(sdId);
    openProjectsDocs.set(sdId, projectsDoc);
  },

  createProjectsDocWithGuid(sdId: string, guid: string): void {
    // If already open, just return (idempotent)
    if (openProjectsDocs.has(sdId)) {
      return;
    }

    console.log(`[ios-bridge] Creating ProjectsDoc with requested GUID: ${guid}`);
    const doc = new Y.Doc({ guid });
    console.log(`[ios-bridge] Doc created, actual doc.guid: ${doc.guid}`);
    const projectsDoc = new ProjectsDoc(sdId, doc);
    openProjectsDocs.set(sdId, projectsDoc);
  },

  loadProjectsDoc(sdId: string, stateBase64: string): void {
    if (openProjectsDocs.has(sdId)) {
      throw new Error(`ProjectsDoc for SD ${sdId} is already open`);
    }

    const stateBytes = base64ToUint8Array(stateBase64);
    const projectsDoc = ProjectsDoc.fromUpdate(sdId, stateBytes);
    openProjectsDocs.set(sdId, projectsDoc);
  },

  /**
   * Parse a projects log file and apply all records
   */
  applyProjectsLogFile(sdId: string, logFileBase64: string): number {
    console.log(`[ios-bridge] applyProjectsLogFile called for SD: ${sdId}`);
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }

    const logFileBytes = base64ToUint8Array(logFileBase64);
    console.log(`[ios-bridge] Parsing log file with ${logFileBytes.length} bytes`);

    // Validate we have at least header
    if (logFileBytes.length < 5) {
      throw new Error('Log file too short (need at least 5 bytes for header)');
    }

    // Parse log file header (5 bytes) - read bytes manually for big-endian
    const magic =
      (logFileBytes[0] << 24) | (logFileBytes[1] << 16) | (logFileBytes[2] << 8) | logFileBytes[3];
    const version = logFileBytes[4];

    console.log(`[ios-bridge] Log file magic: 0x${magic.toString(16)}, version: ${version}`);

    if (magic !== 0x4e434c47) {
      // "NCLG"
      throw new Error(`Invalid log file magic: 0x${magic.toString(16)}`);
    }

    if (version !== 1) {
      throw new Error(`Unsupported log file version: ${version}`);
    }

    // Parse records starting after header (byte 5)
    let offset = 5;
    let recordCount = 0;

    while (offset < logFileBytes.length) {
      try {
        // Read length prefix (varint)
        const lengthResult = decodeVarintAt(logFileBytes, offset);
        const payloadLength = lengthResult.value;
        offset += lengthResult.bytesRead;

        // Check for termination sentinel (length = 0)
        if (payloadLength === 0) {
          console.log(`[ios-bridge] Found termination sentinel at offset ${offset}`);
          break;
        }

        // Verify we have enough bytes for payload
        if (offset + payloadLength > logFileBytes.length) {
          throw new Error(
            `Truncated record: need ${payloadLength} bytes, have ${logFileBytes.length - offset}`
          );
        }

        // Read timestamp (8 bytes, big-endian) - skip it, we don't need it
        offset += 8;

        // Read sequence (varint)
        const sequenceResult = decodeVarintAt(logFileBytes, offset);
        const sequence = sequenceResult.value;
        offset += sequenceResult.bytesRead;

        // Calculate data length (remaining bytes in payload)
        const dataLength = payloadLength - 8 - sequenceResult.bytesRead;
        const updateData = logFileBytes.slice(offset, offset + dataLength);
        offset += dataLength;

        console.log(
          `[ios-bridge] Record ${recordCount + 1}: seq=${sequence}, dataLen=${dataLength}`
        );

        // Apply the update
        projectsDoc.applyUpdate(updateData);
        recordCount++;
      } catch (error) {
        console.log('[ios-bridge] End of log file or error:', error);
        break;
      }
    }

    console.log(`[ios-bridge] Applied ${recordCount} records from log file`);
    return recordCount;
  },

  applyProjectsUpdate(sdId: string, updateBase64: string): void {
    console.log(`[ios-bridge] applyProjectsUpdate called for SD: ${sdId}`);
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }

    console.log(`[ios-bridge] Current doc.guid: ${projectsDoc.doc.guid}`);

    const updateBytes = base64ToUint8Array(updateBase64);
    console.log(`[ios-bridge] Applying update with ${updateBytes.length} bytes`);

    // Decode the update to see what GUID it expects
    try {
      const decoder = new lib0.decoding.Decoder(updateBytes);
      const messageType = lib0.decoding.readVarUint(decoder);
      console.log(`[ios-bridge] Update message type: ${messageType}`);

      // Try to read the origin (this is a heuristic - may not always work)
      if (messageType === 0) {
        // Y.messageSync
        const syncMessageType = lib0.decoding.readVarUint(decoder);
        console.log(`[ios-bridge] Sync message type: ${syncMessageType}`);
      }
    } catch (e) {
      console.log('[ios-bridge] Could not decode update metadata:', e);
    }

    try {
      projectsDoc.applyUpdate(updateBytes);
      console.log(`[ios-bridge] Update applied successfully`);
      console.log(`[ios-bridge] Doc.guid after apply: ${projectsDoc.doc.guid}`);
    } catch (error) {
      console.log('[ios-bridge] ERROR applying update:', error);
      throw error;
    }

    // Log the state after applying update
    const projectsMap = projectsDoc.doc.getMap('projects');
    console.log(`[ios-bridge] After update, projects map has ${projectsMap.size} entries`);

    if (projectsMap.size > 0) {
      for (const [key] of projectsMap) {
        const projectData = projectsMap.get(key);
        console.log(`[ios-bridge]   Project key: ${key}, type: ${typeof projectData}`);
      }
    } else {
      console.log(`[ios-bridge]   WARNING: Projects map is empty!`);

      // Check all maps in the document
      const allMaps = projectsDoc.doc.share;
      console.log(`[ios-bridge]   Document has ${allMaps.size} top-level maps:`);
      for (const [mapName] of allMaps) {
        const item = allMaps.get(mapName);
        if (item instanceof Y.Map) {
          console.log(`[ios-bridge]     - ${mapName} (YMap, size: ${item.size})`);
        } else {
          console.log(`[ios-bridge]     - ${mapName} (type: ${item?.constructor.name})`);
        }
      }
    }
  },

  getProjectsState(sdId: string): string {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }

    const stateBytes = projectsDoc.encodeStateAsUpdate();
    return uint8ArrayToBase64(stateBytes);
  },

  extractProjects(sdId: string): ProjectsInfo {
    console.log(`[ios-bridge] extractProjects called for SD: ${sdId}`);
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      throw new Error(`ProjectsDoc for SD ${sdId} is not open`);
    }

    console.log(`[ios-bridge] ProjectsDoc found for SD: ${sdId}`);
    const allProjects = projectsDoc.extractAllProjects();
    console.log(`[ios-bridge] extractAllProjects returned ${allProjects.length} projects`);

    // Extract full project data with nested configs
    const projects = allProjects.map((project) => {
      const states = projectsDoc.extractStates(project.id);
      const types = projectsDoc.extractTypes(project.id);
      const boards = projectsDoc.extractBoards(project.id);

      return {
        id: project.id,
        name: project.name,
        slugPrefix: project.slugPrefix,
        sdId: project.sdId,
        defaultFolderId: project.defaultFolderId,
        deleted: project.deleted,
        created: project.created,
        modified: project.modified,
        states: states.map((s) => ({
          id: s.id,
          name: s.name,
          color: s.color,
          isTerminal: s.isTerminal,
          order: s.order,
        })),
        types: types.map((t) => ({
          id: t.id,
          name: t.name,
          icon: t.icon,
          order: t.order,
        })),
        boards: boards.map((b) => ({
          id: b.id,
          name: b.name,
          columns: b.columns.map((c) => ({
            id: c.id,
            name: c.name,
            stateId: c.stateId,
            filter: c.filter,
            color: c.color,
            order: c.order,
          })),
        })),
      };
    });

    return { projects };
  },

  closeProjectsDoc(sdId: string): void {
    const projectsDoc = openProjectsDocs.get(sdId);
    if (!projectsDoc) {
      return; // Already closed
    }

    projectsDoc.destroy();
    openProjectsDocs.delete(sdId);
  },

  // ==================== Task Metadata Operations ====================

  extractTaskMetadata(noteId: string): TaskInfo {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    // Extract basic note metadata first
    const noteMetadata = bridge.extractNoteMetadata(noteId);

    // Get task-specific metadata from CRDT
    const metadata = doc.getMap('metadata');
    const isTask = (metadata.get('isTask') as boolean | undefined) ?? false;
    const projectId = (metadata.get('projectId') as string | null | undefined) ?? null;
    const stateId = (metadata.get('stateId') as string | null | undefined) ?? null;
    const typeId = (metadata.get('typeId') as string | null | undefined) ?? null;
    const priority = (metadata.get('priority') as number | null | undefined) ?? null;
    const color = (metadata.get('color') as string | null | undefined) ?? null;
    const parentTaskId = (metadata.get('parentTaskId') as string | null | undefined) ?? null;

    console.log(`[ios-bridge] extractTaskMetadata(${noteId.substring(0, 8)}...):`, {
      isTask,
      projectId: projectId?.substring(0, 8),
      stateId,
      typeId,
      priority,
      color,
      parentTaskId: parentTaskId?.substring(0, 8),
    });

    // Compute slug information
    // Note: Slug computation requires project info, which iOS will provide via computeTaskSlug()
    const slug = {
      prefix: '',
      number: 0,
      short: '',
      full: '',
    };

    // Extract relationship counts from CRDT
    // These are managed by the task system and stored in the CRDT
    const relationships = doc.getMap('relationships');

    // Relationships are stored as Y.Arrays, not plain arrays
    const blockersArray = relationships?.get('blockers') as Y.Array<string> | undefined;
    const blockers = blockersArray?.toArray() ?? [];
    const discoveredFromArray = relationships?.get('discoveredFrom') as Y.Array<string> | undefined;
    const discoveredFrom = discoveredFromArray?.toArray() ?? [];

    // Note: childCount is computed from parentTaskId in SQL, not stored in CRDT
    // iOS will need to compute this from the database

    console.log(`[ios-bridge] Task relationships:`, {
      hasRelationshipsMap: !!relationships,
      blockers: blockers.length,
      discoveredFrom: discoveredFrom.length,
    });

    return {
      ...noteMetadata,
      isTask,
      projectId,
      stateId,
      typeId,
      priority,
      color,
      parentTaskId,
      slug,
      childCount: 0, // Computed from SQL on iOS side
      blockerCount: blockers.length,
      discoveredFromCount: discoveredFrom.length,
    };
  },

  /**
   * Compute task slug components from task ID and project slug prefix
   *
   * @param taskId - The task's UUID (36-char or 26-char Base32)
   * @param projectSlugPrefix - The project's slug prefix (e.g., "TSK")
   * @returns Formatted slug with short and full forms (matches desktop)
   */
  computeTaskSlug(
    taskId: string,
    projectSlugPrefix: string
  ): {
    short: string;
    full: string;
  } {
    // Use minimum prefix length (3) - desktop may calculate unique length dynamically
    // but for iOS read-only display, MIN_UNIQUE_PREFIX_LENGTH is sufficient
    const formatted = formatTaskSlug(projectSlugPrefix, taskId, MIN_UNIQUE_PREFIX_LENGTH);

    return {
      short: formatted.short, // e.g., "TSK-abc"
      full: formatted.full, // e.g., "TSK-abc:defghijk..."
    };
  },

  // ==================== File Name Utilities ====================

  parseUpdateFilename(filename: string): UpdateFileMetadata | null {
    return parseUpdateFilename(filename);
  },

  generateUpdateFilename(
    type: UpdateType,
    instanceId: string,
    documentId: string,
    timestamp?: number,
    sequence?: number
  ): string {
    return generateUpdateFilename(type, instanceId, documentId, timestamp, sequence);
  },

  parseSnapshotFilename(filename: string): SnapshotFileMetadata | null {
    return parseSnapshotFilename(filename);
  },

  parsePackFilename(filename: string): PackFileMetadata | null {
    return parsePackFilename(filename);
  },

  /**
   * Create a log file from an update and return as base64.
   * Used to save editor changes to disk.
   *
   * @param updateBase64 - The Yjs update as base64 string
   * @param timestamp - Timestamp for the record
   * @param sequence - Sequence number for the record (default 1)
   * @returns Base64-encoded log file ready to write to disk
   */
  createLogFileFromUpdate(updateBase64: string, timestamp: number, sequence: number = 1): string {
    const updateBytes = base64ToUint8Array(updateBase64);
    const logData = createLogFile([{ timestamp, sequence, data: updateBytes }]);
    return uint8ArrayToBase64(logData);
  },

  /**
   * Create just a log record (without header) from an update.
   * Used to append to an existing log file.
   *
   * @param updateBase64 - The Yjs update as base64 string
   * @param timestamp - Timestamp for the record
   * @param sequence - Sequence number for the record (default 1)
   * @returns Base64-encoded log record (no header) ready to append
   */
  createLogRecordFromUpdate(updateBase64: string, timestamp: number, sequence: number = 1): string {
    const updateBytes = base64ToUint8Array(updateBase64);
    const recordData = writeLogRecord(timestamp, sequence, updateBytes);
    return uint8ArrayToBase64(recordData);
  },

  /**
   * Get the size of the log file header in bytes.
   * Used to determine append offset in existing files.
   *
   * @returns Header size (5 bytes)
   */
  getLogHeaderSize(): number {
    return LOG_HEADER_SIZE;
  },

  /**
   * Generate a log filename for a note update.
   *
   * Format: {profileId}.{instanceId}.{timestamp}.crdtlog
   * This matches the desktop format for cross-platform sync compatibility.
   * See ADR/Storage_Implementation_Tenets.md for the specification.
   *
   * @param profileId - The profile ID (26-char Crockford base32)
   * @param instanceId - The instance ID (26-char Crockford base32)
   * @param timestamp - Timestamp in milliseconds
   * @returns Filename like "profileId.instanceId.timestamp.crdtlog"
   */
  generateLogFilename(profileId: string, instanceId: string, timestamp: number): string {
    return `${profileId}.${instanceId}.${timestamp}.crdtlog`;
  },

  // ==================== ID Generation ====================

  generateNoteId(): string {
    return generateCompactId();
  },

  // ==================== Memory Management ====================

  clearDocumentCache(): void {
    // Close all open notes
    for (const doc of openNotes.values()) {
      doc.destroy();
    }
    openNotes.clear();

    // Close all open folder trees
    for (const folderTree of openFolderTrees.values()) {
      folderTree.destroy();
    }
    openFolderTrees.clear();

    // Close all open projects docs
    for (const projectsDoc of openProjectsDocs.values()) {
      projectsDoc.destroy();
    }
    openProjectsDocs.clear();
  },

  getOpenDocumentCount(): number {
    return openNotes.size + openFolderTrees.size + openProjectsDocs.size;
  },

  // ==================== Activity Sync Helpers ====================

  processActivityFile(
    filename: string,
    content: string,
    ownProfileId: string,
    ownInstanceId: string
  ): Array<{
    noteId: string;
    profileId: string;
    sequence: number;
    instanceId: string;
  }> {
    // Parse filename to get instanceId
    const parsed = sharedParseActivityFilename(filename);
    if (!parsed) {
      return [];
    }

    // Skip our own files
    if (parsed.profileId === ownProfileId || parsed.instanceId === ownInstanceId) {
      return [];
    }

    const otherInstanceId = parsed.instanceId;

    // Split content into lines, handling incomplete last line
    const allLines = content.split('\n');
    const hasTrailingNewline = content.endsWith('\n');
    const lines = hasTrailingNewline
      ? allLines.filter((l) => l.length > 0)
      : allLines.slice(0, -1).filter((l) => l.length > 0);

    if (lines.length === 0) {
      return [];
    }

    // CRITICAL: Track watermarks by FILENAME, not instanceId.
    // Activity log rollover creates multiple files for the same instance
    // (e.g., profile.instance.log + profile.instance.timestamp.log).
    // Using instanceId as key causes false compaction detection between files.
    let lastSeenCount = activityWatermarks.get(filename) ?? 0;

    // Gap detection: file was compacted/truncated - process from beginning
    // After compaction the file has fewer lines but they're all valid entries.
    // Reset watermark so all lines get processed (CRDT sync is idempotent).
    if (lines.length < lastSeenCount && lastSeenCount > 0) {
      console.log(
        `[ActivitySync] File compaction detected for ${filename} (${lines.length} < ${lastSeenCount}), processing from beginning`
      );
      lastSeenCount = 0;
    }

    // Process only new lines
    const newLines = lines.slice(lastSeenCount);
    const results: Array<{
      noteId: string;
      profileId: string;
      sequence: number;
      instanceId: string;
    }> = [];

    for (const line of newLines) {
      const parts = line.split('|');
      if (parts.length < 2) continue;

      // Parse activity log line
      // Phase 4 format: itemType|itemId|sequence (3 parts, itemType = 'note'|'task'|'folder'|'project'|'media-note'|'media-task')
      // Legacy format: noteId|profileId|sequence (3 parts, no itemType)
      // Legacy format: noteId|profileId_sequence (2 parts)

      let noteId: string;
      let sequence: number;
      let profileId: string;
      let itemType: string | null = null;

      if (parts.length >= 3) {
        const firstPart = parts[0];
        // Check if first part is an item type (Phase 4 format)
        if (
          firstPart === 'note' ||
          firstPart === 'task' ||
          firstPart === 'folder' ||
          firstPart === 'project' ||
          firstPart === 'media-note' ||
          firstPart === 'media-task'
        ) {
          // Phase 4 format: itemType|itemId|sequence
          itemType = firstPart;
          noteId = parts[1] ?? '';
          sequence = parseInt(parts[2] ?? '0');
          // For Phase 4 format, profileId is embedded in the sequence (profileId|seq)
          // But actually, in Phase 4, the sequence is just a number, not profileId|seq
          // The profileId comes from the activity log filename, not the line content
          profileId = otherInstanceId; // Use instanceId from filename
        } else {
          // Legacy format: noteId|profileId|sequence
          noteId = firstPart ?? '';
          profileId = parts[1] ?? '';
          sequence = parseInt(parts[2] ?? '0');
        }
      } else {
        // Legacy 2-part format: noteId|profileId_sequence
        noteId = parts[0] ?? '';
        if (!noteId) continue;
        const profileSeq = parts[1] ?? '';
        const seqParts = profileSeq.split('_');
        sequence = parseInt(seqParts[seqParts.length - 1] ?? '0');
        profileId = seqParts.slice(0, -1).join('_');
      }

      if (!noteId) continue;

      // For now, only process notes and tasks (skip folder/project sync via activity log)
      // Folders and projects use different sync mechanisms
      if (itemType && itemType !== 'note' && itemType !== 'task') {
        continue;
      }

      results.push({
        noteId,
        profileId,
        sequence,
        instanceId: otherInstanceId,
      });
    }

    // Update watermark and persist to DB (keyed by filename)
    if (lines.length > lastSeenCount) {
      activityWatermarks.set(filename, lines.length);
      _swiftSaveActivityWatermark(filename, lines.length);
    }

    return results;
  },

  resetActivityWatermarks(): void {
    activityWatermarks.clear();
    // Note: DB clearing is handled by Swift when switching SDs
    // via DatabaseManager.deleteActivityWatermarks()
  },

  initActivityWatermarks(): void {
    // Load watermarks from DB via Swift callback
    try {
      const json = _swiftLoadActivityWatermarks();
      const data = JSON.parse(json) as Array<{ instanceId: string; lineCount: number }>;
      activityWatermarks.clear();
      for (const entry of data) {
        activityWatermarks.set(entry.instanceId, entry.lineCount);
      }
      if (data.length > 0) {
        console.log(`[ios-bridge] Loaded ${data.length} activity watermarks from DB`);
      }
    } catch (error) {
      console.log(`[ios-bridge] Failed to load activity watermarks: ${String(error)}`);
    }
  },

  getActivityWatermark(filenameOrInstanceId: string): number {
    return activityWatermarks.get(filenameOrInstanceId) ?? 0;
  },

  compactActivityLog(
    content: string,
    maxEntries?: number
  ): { compacted: string; lineCount: number } | null {
    return compactActivityLogContent(content, maxEntries);
  },

  parseActivityFilename(filename: string): { profileId: string | null; instanceId: string } | null {
    const parsed = sharedParseActivityFilename(filename);
    if (!parsed) return null;
    return {
      profileId: parsed.profileId,
      instanceId: parsed.instanceId,
    };
  },

  // ==================== Shared Utility Functions ====================

  /**
   * Extract tags from text content.
   * Tags are words prefixed with # (e.g., #project, #work)
   *
   * @param text - The text content to extract tags from
   * @returns Array of tag strings (without the # prefix)
   */
  extractTags(text: string): string[] {
    return _extractTags(text);
  },

  /**
   * Build a folder path from a folder ID and folder list.
   * Returns the path as a string with folders separated by " / "
   *
   * @param folderId - The ID of the folder
   * @param folders - Array of folder info objects
   * @returns Folder path string (e.g., "Work / Projects / 2024")
   */
  buildFolderPath(folderId: string, folders: FolderInfo[]): string {
    return _buildFolderPath(folderId, folders);
  },

  /**
   * Get the full folder path for a note, including the storage directory name.
   * Returns null if there's no path to display.
   *
   * @param folderId - The folder ID for the note (or null for root)
   * @param sdName - The storage directory name (or undefined)
   * @param folders - Array of folder info objects
   * @returns Full path string or null (e.g., "My Notes / Work / Projects")
   */
  getFolderPathForNote(
    folderId: string | null,
    sdName: string | undefined,
    folders: FolderInfo[]
  ): string | null {
    return _getFolderPathForNote(folderId, sdName, folders);
  },

  /**
   * Get the folder ID for the Recently Deleted virtual folder.
   * In single SD mode, returns "recently-deleted".
   * In multi-SD mode, returns "recently-deleted:{sdId}".
   *
   * @param sdId - Optional Storage Directory ID for multi-SD mode
   * @returns The folder ID for the Recently Deleted folder
   */
  getRecentlyDeletedFolderId(sdId: string | undefined): string {
    console.log('[ios-bridge] getRecentlyDeletedFolderId called with sdId:', sdId);
    const result = _getRecentlyDeletedFolderId(sdId);
    console.log('[ios-bridge] getRecentlyDeletedFolderId returning:', result);
    return result;
  },

  /**
   * Check if a folder ID represents a Recently Deleted virtual folder.
   *
   * @param folderId - The folder ID to check
   * @returns True if this is a Recently Deleted folder ID
   */
  isRecentlyDeletedFolder(folderId: string): boolean {
    return _isRecentlyDeletedFolder(folderId);
  },

  /**
   * Soft delete a note by marking it as deleted in the CRDT.
   * This sets the deleted flag to true and updates the modified timestamp.
   *
   * @param noteId - The ID of the note to delete
   * @returns Base64-encoded CRDT update to save to disk
   * @throws Error if note is not loaded
   */
  markNoteDeleted(noteId: string): string {
    const noteDoc = this._openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not loaded`);
    }
    // Capture state vector before mutation for delta encoding
    const sv = Y.encodeStateVector(noteDoc);

    const note = new NoteDoc(noteId, noteDoc);
    note.markDeleted();

    // Return only the delta (not full state)
    const update = Y.encodeStateAsUpdate(noteDoc, sv);
    return uint8ArrayToBase64(update);
  },

  /**
   * Restore a deleted note by clearing the deleted flag in the CRDT.
   * This sets the deleted flag to false and updates the modified timestamp.
   *
   * @param noteId - The ID of the note to restore
   * @returns Base64-encoded CRDT update to save to disk
   * @throws Error if note is not loaded
   */
  markNoteRestored(noteId: string): string {
    const noteDoc = this._openNotes.get(noteId);
    if (!noteDoc) {
      throw new Error(`Note ${noteId} is not loaded`);
    }

    // Capture state vector before mutation for delta encoding
    const sv = Y.encodeStateVector(noteDoc);

    const note = new NoteDoc(noteId, noteDoc);
    note.markRestored();

    // Return only the delta (not full state)
    const update = Y.encodeStateAsUpdate(noteDoc, sv);
    return uint8ArrayToBase64(update);
  },

  // ==================== Snapshot Caching Operations ====================
  // These match desktop's implementation in note-storage-manager.ts

  /**
   * Load a note from cached state and initialize vector clock.
   * Call this before applying incremental log files.
   *
   * @param noteId - The note ID
   * @param cachedStateBase64 - Base64-encoded Y.Doc state from DB cache
   * @param vectorClockJson - JSON string of vector clock from DB cache
   * @returns true if cache was successfully applied
   */
  loadNoteFromCache(noteId: string, cachedStateBase64: string, vectorClockJson: string): boolean {
    try {
      // Create the note if not already open
      if (!openNotes.has(noteId)) {
        const noteDoc = new NoteDoc(noteId);
        openNotes.set(noteId, noteDoc.doc);
      }

      const doc = openNotes.get(noteId)!;

      // Apply cached state
      const stateBytes = base64ToUint8Array(cachedStateBase64);
      Y.applyUpdate(doc, stateBytes);

      // Debug: check comments after loading cache
      const commentsMap = doc.getMap('comments');
      console.log(
        '[ios-bridge] loadNoteFromCache: loaded note',
        noteId,
        'with',
        commentsMap.size,
        'comments in cache'
      );

      // Initialize vector clock from JSON (desktop format: {instanceId: {sequence, offset, file}})
      const vectorClock = JSON.parse(vectorClockJson) as VectorClock;
      noteVectorClocks.set(noteId, vectorClock);

      return true;
    } catch (error) {
      console.log(`[ios-bridge] Failed to load note from cache: ${String(error)}`);
      return false;
    }
  },

  /**
   * Apply a log file and track it in the vector clock.
   * Matches desktop's applyLogRecords behavior in note-storage-manager.ts
   *
   * @param noteId - The note ID
   * @param logFileBase64 - Base64-encoded log file data
   * @param filename - The log filename (used for vector clock tracking)
   * @returns Number of updates applied (0 if skipped as already applied)
   */
  applyLogFileWithTracking(noteId: string, logFileBase64: string, filename: string): number {
    const doc = openNotes.get(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    // Parse filename to get instanceId
    const parsedFilename = parseLogFilenameHelper(filename);
    if (!parsedFilename) {
      // Invalid filename format, apply anyway but don't track
      const fileBytes = base64ToUint8Array(logFileBase64);
      const parsed = parseLogFile(fileBytes);
      for (const record of parsed.records) {
        Y.applyUpdate(doc, record.data);
      }
      return parsed.records.length;
    }

    const { instanceId } = parsedFilename;

    // Get or create vector clock for this note
    let clock = noteVectorClocks.get(noteId);
    if (!clock) {
      clock = {};
      noteVectorClocks.set(noteId, clock);
    }

    const existingEntry = clock[instanceId];

    // Determine what to skip based on vector clock (matches desktop logic)
    let startSequence = 0;

    if (existingEntry && existingEntry.file === filename) {
      // Same file - start after last read sequence
      startSequence = existingEntry.sequence;
    } else if (existingEntry) {
      // Different file - check if this file is newer
      if (filename <= existingEntry.file) {
        // This file is older or same, skip entirely
        return 0;
      }
      // Newer file, read from beginning
      startSequence = 0;
    }

    // Parse and apply the log file
    const fileBytes = base64ToUint8Array(logFileBase64);
    const parsed = parseLogFile(fileBytes);

    let applied = 0;
    let maxSequence = startSequence;
    let lastOffset = LOG_HEADER_SIZE; // Start after header

    for (const record of parsed.records) {
      // Skip records we've already seen (by sequence)
      if (record.sequence <= startSequence) {
        continue;
      }

      // Apply update to doc
      Y.applyUpdate(doc, record.data);
      applied++;

      // Track the highest sequence seen
      if (record.sequence > maxSequence) {
        maxSequence = record.sequence;
      }
      // Note: We don't have exact byte offset from parseLogFile, estimate it
      // This is fine since iOS always reads the whole file, offset is mainly for desktop's streaming
      lastOffset = fileBytes.length;
    }

    // Update vector clock if we read any new records (matches desktop)
    if (maxSequence > startSequence) {
      clock[instanceId] = {
        sequence: maxSequence,
        offset: lastOffset,
        file: filename,
      };
    }

    return applied;
  },

  /**
   * Get the current vector clock for a note as JSON.
   * Format matches desktop: {instanceId: {sequence, offset, file}}
   *
   * @param noteId - The note ID
   * @returns JSON string of vector clock, or "{}" if not tracking
   */
  getVectorClock(noteId: string): string {
    const clock = noteVectorClocks.get(noteId);
    if (!clock) {
      return '{}';
    }
    return JSON.stringify(clock);
  },

  /**
   * Check if a log file should be applied based on vector clock.
   * Returns whether to apply and what sequence to start from.
   * Matches desktop's logic in note-storage-manager.ts applyLogRecords()
   *
   * @param vectorClockJson - JSON string of vector clock
   * @param filename - The log filename to check
   * @param instanceId - The instance ID from the filename
   * @returns { shouldApply: boolean, startSequence: number }
   */
  shouldApplyLogFile(
    vectorClockJson: string,
    filename: string,
    instanceId: string
  ): { shouldApply: boolean; startSequence: number } {
    try {
      const vectorClock = JSON.parse(vectorClockJson) as VectorClock;
      const existingEntry = vectorClock[instanceId];

      if (!existingEntry) {
        // No record from this instance, apply all
        return { shouldApply: true, startSequence: 0 };
      }

      if (existingEntry.file === filename) {
        // Same file - might have new records after our sequence
        return { shouldApply: true, startSequence: existingEntry.sequence };
      }

      // Different file - compare filenames (contain timestamps)
      if (filename <= existingEntry.file) {
        // This file is older or same as one we've processed, skip entirely
        return { shouldApply: false, startSequence: 0 };
      }

      // Newer file, apply from beginning
      return { shouldApply: true, startSequence: 0 };
    } catch {
      // Invalid JSON, consider file new
      return { shouldApply: true, startSequence: 0 };
    }
  },

  /**
   * Parse a log filename to extract components.
   * Supports both formats:
   * - New dot format: {profileId}.{instanceId}.{timestamp}.crdtlog
   * - Old underscore format: {profileId}_{instanceId}_{timestamp}.crdtlog
   *
   * @param filename - The log filename
   * @returns Parsed components or null if invalid
   */
  parseLogFilename(
    filename: string
  ): { profileId: string | null; instanceId: string; timestamp: number } | null {
    return parseLogFilenameHelper(filename);
  },

  // ==================== Filesystem Snapshot Operations ====================
  // For cross-device sync via iCloud/Google Drive

  /**
   * Create a snapshot binary for writing to the filesystem.
   * The note must be open. Returns filename and base64-encoded binary data.
   *
   * @param noteId - The note ID (must be open)
   * @param profileId - The profile ID for the filename
   * @param instanceId - The instance ID for the filename
   * @returns { filename, data } or null if note is not open
   */
  createSnapshotForFilesystem(
    noteId: string,
    profileId: string,
    instanceId: string
  ): { filename: string; data: string } | null {
    const doc = openNotes.get(noteId);
    if (!doc) {
      console.log(`[ios-bridge] createSnapshotForFilesystem: note ${noteId} not open`);
      return null;
    }

    // Get the document state as Uint8Array
    const documentState = Y.encodeStateAsUpdate(doc);

    // Get the vector clock for this note
    const vectorClock = noteVectorClocks.get(noteId) || {};

    // Convert our VectorClock format to BinaryVectorClockEntry[]
    const vectorClockEntries: BinaryVectorClockEntry[] = Object.entries(vectorClock).map(
      ([instId, entry]) => ({
        instanceId: instId,
        sequence: entry.sequence,
        offset: entry.offset,
        filename: entry.file,
      })
    );

    // Create the snapshot binary (marked as complete)
    const snapshotBinary = createSnapshotFile(vectorClockEntries, documentState, true);

    // Generate filename: {profileId}.{instanceId}.{timestamp}.snapshot.zst
    // Swift SnapshotManager compresses this data with zstd before writing to disk
    const timestamp = Date.now();
    const filename = `${profileId}.${instanceId}.${timestamp}.snapshot.zst`;

    // Convert to base64
    const data = uint8ArrayToBase64(snapshotBinary);

    console.log(
      `[ios-bridge] createSnapshotForFilesystem: created snapshot for ${noteId}, ` +
        `size=${snapshotBinary.length} bytes, vectorClock entries=${vectorClockEntries.length}`
    );

    return { filename, data };
  },

  /**
   * Parse a snapshot binary from the filesystem.
   * Returns the vector clock as JSON and document state as base64.
   *
   * @param base64Data - Base64-encoded snapshot binary
   * @returns { vectorClock, documentState, complete } or null if invalid
   */
  parseSnapshotFromFilesystem(
    base64Data: string
  ): { vectorClock: string; documentState: string; complete: boolean } | null {
    try {
      const data = base64ToUint8Array(base64Data);
      const parsed = parseSnapshotFile(data);

      // Convert BinaryVectorClockEntry[] to our VectorClock format
      const vectorClock: VectorClock = {};
      for (const entry of parsed.vectorClock) {
        vectorClock[entry.instanceId] = {
          sequence: entry.sequence,
          offset: entry.offset,
          file: entry.filename,
        };
      }

      return {
        vectorClock: JSON.stringify(vectorClock),
        documentState: uint8ArrayToBase64(parsed.documentState),
        complete: parsed.complete,
      };
    } catch (error) {
      console.log(`[ios-bridge] parseSnapshotFromFilesystem: failed to parse: ${String(error)}`);
      return null;
    }
  },

  /**
   * Parse snapshot filenames and return metadata.
   * Filters out non-snapshot files and parses valid ones.
   *
   * @param files - Array of filenames to parse
   * @returns Array of parsed snapshot metadata
   */
  listSnapshotFiles(files: string[]): Array<{
    filename: string;
    profileId: string | null;
    instanceId: string;
    timestamp: number;
  }> {
    const results: Array<{
      filename: string;
      profileId: string | null;
      instanceId: string;
      timestamp: number;
    }> = [];

    for (const filename of files) {
      // Try new format: {profileId}.{instanceId}.{timestamp}.snapshot.zst
      if (filename.endsWith('.snapshot.zst')) {
        const match = filename.match(/^(.+)\.(.+)\.(\d+)\.snapshot\.zst$/);
        if (match && match[1] && match[2] && match[3]) {
          results.push({
            filename,
            profileId: match[1],
            instanceId: match[2],
            timestamp: parseInt(match[3], 10),
          });
          continue;
        }
      }

      // Try old format: {instanceId}_{timestamp}.snapshot
      if (filename.endsWith('.snapshot')) {
        const match = filename.match(/^(.+)_(\d+)\.snapshot$/);
        if (match && match[1] && match[2]) {
          results.push({
            filename,
            profileId: null,
            instanceId: match[1],
            timestamp: parseInt(match[2], 10),
          });
        }
      }
    }

    // Sort by timestamp descending (newest first)
    results.sort((a, b) => b.timestamp - a.timestamp);
    return results;
  },

  /**
   * Generate a snapshot filename with the correct format.
   *
   * @param profileId - The profile ID
   * @param instanceId - The instance ID
   * @param timestamp - The timestamp in milliseconds
   * @returns Formatted filename
   */
  generateSnapshotFilename(profileId: string, instanceId: string, timestamp: number): string {
    return `${profileId}.${instanceId}.${timestamp}.snapshot.zst`;
  },

  /**
   * Select which snapshots to retain based on deterministic exponential decay algorithm.
   * Returns filenames to KEEP (iOS handles deletion of non-retained files).
   *
   * Retention policy:
   * - Most recent snapshot from each (profileId, instanceId) pair
   * - One snapshot per week for past N weeks (default 4)
   * - One snapshot per month for past N months (default 12)
   * - One snapshot per year for older snapshots
   *
   * @param files - Array of snapshot filenames
   * @param nowMs - Current timestamp in milliseconds
   * @param policy - Optional custom retention policy
   * @returns Array of filenames to KEEP
   */
  selectSnapshotsForRetention(
    files: string[],
    nowMs: number,
    policy?: { weeklyForWeeks: number; monthlyForMonths: number }
  ): string[] {
    // Parse filenames into SnapshotFileInfo objects
    const snapshots: SnapshotFileInfo[] = [];

    for (const filename of files) {
      // Try new format: {profileId}.{instanceId}.{timestamp}.snapshot.zst
      if (filename.endsWith('.snapshot.zst')) {
        const match = filename.match(/^(.+)\.(.+)\.(\d+)\.snapshot\.zst$/);
        if (match && match[1] && match[2] && match[3]) {
          snapshots.push({
            filename,
            path: filename, // Not used for selection, just required by interface
            profileId: match[1],
            instanceId: match[2],
            timestamp: parseInt(match[3], 10),
            size: 0, // Not used for selection
          });
          continue;
        }
      }

      // Try old format: {instanceId}_{timestamp}.snapshot
      if (filename.endsWith('.snapshot')) {
        const match = filename.match(/^(.+)_(\d+)\.snapshot$/);
        if (match && match[1] && match[2]) {
          snapshots.push({
            filename,
            path: filename,
            profileId: null,
            instanceId: match[1],
            timestamp: parseInt(match[2], 10),
            size: 0,
          });
        }
      }
    }

    // Use shared algorithm to determine retention
    const retentionPolicy: SnapshotRetentionPolicy | undefined = policy
      ? { weeklyForWeeks: policy.weeklyForWeeks, monthlyForMonths: policy.monthlyForMonths }
      : undefined;

    const retainedSet = sharedSelectSnapshotsForRetention(snapshots, nowMs, retentionPolicy);

    // Return array of filenames to keep
    return Array.from(retainedSet);
  },

  // ==================== Comment Operations ====================

  /**
   * Get all comment threads for a note
   */
  getCommentThreads(noteId: string): SerializedCommentThread[] {
    console.log('[ios-bridge] getCommentThreads called for note:', noteId);
    const ydoc = openNotes.get(noteId);
    if (!ydoc) {
      console.log('[ios-bridge] getCommentThreads: note not open');
      throw new Error(`Note ${noteId} is not open`);
    }
    const noteDoc = new NoteDoc(noteId, ydoc);

    // Debug: check comments map size directly
    const commentsMap = ydoc.getMap('comments');
    console.log('[ios-bridge] getCommentThreads: comments Y.Map size:', commentsMap.size);

    const threads = noteDoc.getCommentThreads();
    console.log('[ios-bridge] getCommentThreads: found', threads.length, 'threads');
    if (threads.length > 0) {
      console.log(
        '[ios-bridge] getCommentThreads: first thread id:',
        threads[0].id,
        'noteId:',
        threads[0].noteId
      );
    }
    return threads.map(serializeCommentThread);
  },

  /**
   * Get all replies for a comment thread
   */
  getCommentReplies(noteId: string, threadId: string): SerializedCommentReply[] {
    const ydoc = openNotes.get(noteId);
    if (!ydoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const noteDoc = new NoteDoc(noteId, ydoc);
    const replies = noteDoc.getReplies(threadId);
    return replies.map(serializeCommentReply);
  },

  /**
   * Get all reactions for a comment thread
   */
  getCommentReactions(noteId: string, threadId: string): SerializedCommentReaction[] {
    const ydoc = openNotes.get(noteId);
    if (!ydoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    const noteDoc = new NoteDoc(noteId, ydoc);
    const reactions = noteDoc.getReactions(threadId);
    return reactions.map(serializeCommentReaction);
  },

  /**
   * Add a new comment thread
   */
  addCommentThread(
    noteId: string,
    thread: Omit<SerializedCommentThread, 'id'>
  ): { threadId: string; updateBase64: string } {
    console.log('[ios-bridge] addCommentThread: noteId=', noteId);
    const ydoc = openNotes.get(noteId);
    if (!ydoc) {
      console.log('[ios-bridge] addCommentThread: note not open');
      throw new Error(`Note ${noteId} is not open`);
    }
    console.log('[ios-bridge] addCommentThread: note is open, deserializing thread');
    // Capture state vector before mutation for delta encoding
    const sv = Y.encodeStateVector(ydoc);

    const noteDoc = new NoteDoc(noteId, ydoc);
    const deserialized = deserializeCommentThread(thread);
    console.log('[ios-bridge] addCommentThread: adding thread to NoteDoc');
    const threadId = noteDoc.addCommentThread(deserialized);
    console.log('[ios-bridge] addCommentThread: created threadId=', threadId);

    // Get only the delta (not full state)
    const update = Y.encodeStateAsUpdate(ydoc, sv);
    const updateBase64 = uint8ArrayToBase64(update);

    return { threadId, updateBase64 };
  },

  /**
   * Update a comment thread (content, resolved status)
   */
  updateCommentThread(
    noteId: string,
    threadId: string,
    updates: Partial<
      Pick<SerializedCommentThread, 'content' | 'resolved' | 'resolvedBy' | 'resolvedAt'>
    >
  ): string {
    const ydoc = openNotes.get(noteId);
    if (!ydoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    // Capture state vector before mutation for delta encoding
    const sv = Y.encodeStateVector(ydoc);

    const noteDoc = new NoteDoc(noteId, ydoc);
    noteDoc.updateCommentThread(threadId, updates);

    const update = Y.encodeStateAsUpdate(ydoc, sv);
    return uint8ArrayToBase64(update);
  },

  /**
   * Delete a comment thread
   */
  deleteCommentThread(noteId: string, threadId: string): string {
    const ydoc = openNotes.get(noteId);
    if (!ydoc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    // Capture state vector before mutation for delta encoding
    const sv = Y.encodeStateVector(ydoc);

    const noteDoc = new NoteDoc(noteId, ydoc);
    noteDoc.deleteCommentThread(threadId);

    const update = Y.encodeStateAsUpdate(ydoc, sv);
    return uint8ArrayToBase64(update);
  },

  /**
   * Add a reply to a comment thread
   */
  addCommentReply(
    noteId: string,
    threadId: string,
    reply: Omit<SerializedCommentReply, 'id' | 'threadId'>
  ): { replyId: string; updateBase64: string } {
    const ydoc = openNotes.get(noteId);
    if (!ydoc) {
      throw new Error(`Note ${noteId} is not open`);
    }
    // Capture state vector before mutation for delta encoding
    const sv = Y.encodeStateVector(ydoc);

    const noteDoc = new NoteDoc(noteId, ydoc);
    const replyId = noteDoc.addReply(threadId, {
      threadId,
      ...reply,
    });

    const update = Y.encodeStateAsUpdate(ydoc, sv);
    const updateBase64 = uint8ArrayToBase64(update);

    return { replyId, updateBase64 };
  },

  /**
   * Update a comment reply
   */
  updateCommentReply(noteId: string, threadId: string, replyId: string, content: string): string {
    const ydoc = openNotes.get(noteId);
    if (!ydoc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    // Capture state vector before mutation for delta encoding
    const sv = Y.encodeStateVector(ydoc);

    const noteDoc = new NoteDoc(noteId, ydoc);
    noteDoc.updateReply(threadId, replyId, { content });

    const update = Y.encodeStateAsUpdate(ydoc, sv);
    return uint8ArrayToBase64(update);
  },

  /**
   * Delete a comment reply
   */
  deleteCommentReply(noteId: string, threadId: string, replyId: string): string {
    const ydoc = openNotes.get(noteId);
    if (!ydoc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    // Capture state vector before mutation for delta encoding
    const sv = Y.encodeStateVector(ydoc);

    const noteDoc = new NoteDoc(noteId, ydoc);
    noteDoc.deleteReply(threadId, replyId);

    const update = Y.encodeStateAsUpdate(ydoc, sv);
    return uint8ArrayToBase64(update);
  },

  /**
   * Add a reaction to a comment thread or reply
   */
  addCommentReaction(
    noteId: string,
    reaction: Omit<SerializedCommentReaction, 'id'>
  ): { reactionId: string; updateBase64: string } {
    const ydoc = openNotes.get(noteId);
    if (!ydoc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    // Capture state vector before mutation for delta encoding
    const sv = Y.encodeStateVector(ydoc);

    const noteDoc = new NoteDoc(noteId, ydoc);
    // For thread reactions, targetId is the threadId. For reply reactions, targetId is the replyId
    // and we need the thread containing it - for now we only support thread reactions
    const threadId = reaction.targetType === 'thread' ? reaction.targetId : reaction.targetId;
    const reactionId = noteDoc.addReaction(threadId, reaction);

    const update = Y.encodeStateAsUpdate(ydoc, sv);
    const updateBase64 = uint8ArrayToBase64(update);

    return { reactionId, updateBase64 };
  },

  /**
   * Remove a reaction
   */
  removeCommentReaction(noteId: string, threadId: string, reactionId: string): string {
    const ydoc = openNotes.get(noteId);
    if (!ydoc) {
      throw new Error(`Note ${noteId} is not open`);
    }

    // Capture state vector before mutation for delta encoding
    const sv = Y.encodeStateVector(ydoc);

    const noteDoc = new NoteDoc(noteId, ydoc);
    noteDoc.removeReaction(threadId, reactionId);

    const update = Y.encodeStateAsUpdate(ydoc, sv);
    return uint8ArrayToBase64(update);
  },

  /**
   * Generate a unique comment ID
   */
  generateCommentId(): string {
    return generateCompactId();
  },

  // --- zstd Decompression (Phase 13) ---
  // Note: Compression is handled natively in Swift using the zstd.swift package.
  // Decompression uses the pure-JS fzstd library (no WASM needed for JavaScriptCore).

  /**
   * Decompress zstd-compressed data.
   * @param base64Data - Compressed data as base64 string
   * @returns Decompressed data as base64 string
   */
  decompressZstd(base64Data: string): string {
    const data = base64ToUint8Array(base64Data);
    const decompressed = zstdDecompress(data);
    return uint8ArrayToBase64(decompressed);
  },

  /**
   * Check if data is zstd-compressed (starts with zstd magic number).
   * @param base64Data - Data as base64 string
   * @returns true if data appears to be zstd-compressed
   */
  isZstdCompressed(base64Data: string): boolean {
    const data = base64ToUint8Array(base64Data);
    if (data.length < 4) return false;
    // zstd magic: 0x28 0xB5 0x2F 0xFD
    return data[0] === 0x28 && data[1] === 0xb5 && data[2] === 0x2f && data[3] === 0xfd;
  },

  // MARK: - Polling Group

  pollingGroupAdd(inputJson: string): void {
    const parsed = JSON.parse(inputJson) as {
      itemId: string;
      itemType: string;
      sdId: string;
      expectedSequences?: Record<string, number>;
      reason: string;
    };
    const input: PollingGroupAddInput = {
      itemId: parsed.itemId,
      itemType: parsed.itemType as PollingItemType,
      sdId: parsed.sdId,
      expectedSequences: new Map(
        Object.entries(parsed.expectedSequences ?? {}).map(([k, v]) => [k, v])
      ),
      reason: parsed.reason as PollingGroupReason,
    };
    pollingGroup.add(input);
  },

  pollingGroupRemove(itemId: string, itemType: string, sdId: string): void {
    pollingGroup.remove(itemId, itemType as PollingItemType, sdId);
  },

  pollingGroupGetNextBatch(maxCount: number): string {
    const batch = pollingGroup.getNextBatch(maxCount);
    const serialized = batch.map((entry) => ({
      itemId: entry.itemId,
      itemType: entry.itemType,
      sdId: entry.sdId,
      expectedSequences: Object.fromEntries(entry.expectedSequences),
      caughtUpSequences: entry.caughtUpSequences ? Array.from(entry.caughtUpSequences) : [],
      addedAt: entry.addedAt,
      lastPolledAt: entry.lastPolledAt,
      reason: entry.reason,
      priority: entry.priority,
      hasBeenPolled: entry.hasBeenPolled,
    }));
    return JSON.stringify(serialized);
  },

  pollingGroupMarkPolled(itemId: string, itemType: string, sdId: string, wasHit: boolean): void {
    pollingGroup.markPolled(itemId, itemType as PollingItemType, sdId, wasHit);
  },

  pollingGroupCheckExitCriteria(itemId: string, itemType: string, sdId: string): boolean {
    const shouldExit = pollingGroup.checkExitCriteria(itemId, itemType as PollingItemType, sdId);
    if (shouldExit) {
      pollingGroup.remove(itemId, itemType as PollingItemType, sdId);
    }
    return shouldExit;
  },

  pollingGroupSetOpenItems(sdId: string, itemType: string, itemIdsJson: string): void {
    const itemIds = JSON.parse(itemIdsJson) as string[];
    pollingGroup.setOpenItems(sdId, itemType as PollingItemType, new Set(itemIds));
  },

  pollingGroupSetItemsInLists(sdId: string, itemType: string, itemIdsJson: string): void {
    const itemIds = JSON.parse(itemIdsJson) as string[];
    pollingGroup.setItemsInLists(sdId, itemType as PollingItemType, new Set(itemIds));
  },

  pollingGroupGetStatus(): string {
    return JSON.stringify(pollingGroup.getStatus());
  },

  pollingGroupClear(): void {
    pollingGroup.clear();
  },

  pollingGroupRunFullRepoll(itemsJson: string): void {
    const items = JSON.parse(itemsJson) as Array<{
      itemId: string;
      itemType: string;
      sdId: string;
    }>;
    for (const item of items) {
      pollingGroup.add({
        itemId: item.itemId,
        itemType: item.itemType as PollingItemType,
        sdId: item.sdId,
        expectedSequences: new Map(),
        reason: 'full-repoll',
      });
    }
  },

  // Internal state (exposed for debugging)
  _openNotes: openNotes,
  _openFolderTrees: openFolderTrees,
  _openProjectsDocs: openProjectsDocs,
  _activityWatermarks: activityWatermarks,
  _noteVectorClocks: noteVectorClocks,
};

// Expose to global scope
// For JavaScriptCore and other environments, use globalThis
globalThis.NoteCoveBridge = bridge;

// Export for testing
export default bridge;
