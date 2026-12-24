/**
 * Database abstraction types
 * Platform-specific implementations (Node.js with better-sqlite3, iOS with GRDB)
 * must implement these interfaces
 */

import type {
  NoteCache,
  FolderCache,
  Tag,
  User,
  AppState,
  SearchResult,
  UnifiedSearchResult,
  SchemaVersionRecord,
  StorageDirCache,
  NoteSyncState,
  FolderSyncState,
  ActivityLogState,
  SequenceState,
  CachedProfilePresence,
  ImageCache,
  AttachmentCache,
  CommentThreadCache,
  CommentReplyCache,
  CommentReactionCache,
  BacklinkItem,
} from './schema.js';
import type { EntityId } from '../types.js';
import type { HeadingInfo } from '../utils/heading-extractor.js';

/**
 * Tag filter parameters for database queries.
 */
export interface TagFilter {
  /** Tag IDs that must ALL be present (AND logic) */
  includeTagIds?: string[];
  /** Tag IDs that must NOT be present */
  excludeTagIds?: string[];
}

/**
 * Constants for special virtual folders
 */

/**
 * Folder ID for the "Recently Deleted" virtual folder (single SD mode)
 */
export const RECENTLY_DELETED_FOLDER_ID = 'recently-deleted';

/**
 * Prefix for "Recently Deleted" folder IDs in multi-SD mode
 * Format: "recently-deleted:{sdId}"
 */
export const RECENTLY_DELETED_FOLDER_PREFIX = 'recently-deleted:';

/**
 * Get the folder ID for the Recently Deleted virtual folder.
 * In single SD mode, returns "recently-deleted".
 * In multi-SD mode, returns "recently-deleted:{sdId}".
 *
 * @param sdId - Optional Storage Directory ID for multi-SD mode
 * @returns The folder ID for the Recently Deleted folder
 */
export function getRecentlyDeletedFolderId(sdId?: string): string {
  return sdId ? `${RECENTLY_DELETED_FOLDER_PREFIX}${sdId}` : RECENTLY_DELETED_FOLDER_ID;
}

/**
 * Check if a folder ID represents a Recently Deleted virtual folder.
 *
 * @param folderId - The folder ID to check
 * @returns True if this is a Recently Deleted folder ID
 */
export function isRecentlyDeletedFolder(folderId: string | null): boolean {
  if (!folderId) return false;
  return (
    folderId === RECENTLY_DELETED_FOLDER_ID || folderId.startsWith(RECENTLY_DELETED_FOLDER_PREFIX)
  );
}

/**
 * Database adapter interface
 * Abstracts SQLite operations for platform independence
 */
export interface DatabaseAdapter {
  /**
   * Initialize database and create schema
   */
  initialize(): Promise<void>;

  /**
   * Close database connection
   */
  close(): Promise<void>;

  /**
   * Run a query that doesn't return data (INSERT, UPDATE, DELETE)
   */
  exec(sql: string, params?: unknown[]): Promise<void>;

  /**
   * Run a query that returns the number of changes (INSERT, UPDATE, DELETE)
   */
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;

  /**
   * Run a query that returns a single row
   */
  get<T>(sql: string, params?: unknown[]): Promise<T | null>;

  /**
   * Run a query that returns multiple rows
   */
  all<T>(sql: string, params?: unknown[]): Promise<T[]>;

  /**
   * Begin a transaction
   */
  beginTransaction(): Promise<void>;

  /**
   * Commit a transaction
   */
  commit(): Promise<void>;

  /**
   * Rollback a transaction
   */
  rollback(): Promise<void>;
}

/**
 * Note cache operations
 */
export interface NoteCacheOperations {
  /**
   * Insert or update a note in the cache
   */
  upsertNote(note: NoteCache): Promise<void>;

  /**
   * Get a note from the cache
   */
  getNote(noteId: EntityId): Promise<NoteCache | null>;

  /**
   * Get cached headings for a note (parsed from headings_json column)
   */
  getHeadingsForNote(noteId: EntityId): Promise<HeadingInfo[]>;

  /**
   * Batch fetch multiple notes by ID in a single query.
   * Returns only notes that exist (non-existent IDs are silently skipped).
   */
  getNotes(noteIds: EntityId[]): Promise<NoteCache[]>;

  /**
   * Get all notes in a folder
   */
  getNotesByFolder(
    folderId: EntityId | null,
    tagFilter?: TagFilter,
    sdId?: string
  ): Promise<NoteCache[]>;

  /**
   * Get all notes in an SD
   */
  getNotesBySd(sdId: string, tagFilter?: TagFilter): Promise<NoteCache[]>;

  /**
   * Get all non-deleted notes
   */
  getActiveNotes(): Promise<NoteCache[]>;

  /**
   * Get all deleted notes (for "Recently Deleted")
   */
  getDeletedNotes(sdId?: string, tagFilter?: TagFilter): Promise<NoteCache[]>;

  /**
   * Delete a note from the cache
   */
  deleteNote(noteId: EntityId): Promise<void>;

  /**
   * Delete a task from the cache (tasks are stored as notes)
   */
  deleteTask(taskId: EntityId): Promise<void>;

  /**
   * Auto-cleanup: Find notes from Recently Deleted that are older than the threshold
   * @param thresholdDays Number of days after which deleted notes should be permanently deleted (default: 30)
   * @returns Array of note IDs that should be permanently deleted
   */
  autoCleanupDeletedNotes(thresholdDays?: number): Promise<EntityId[]>;

  /**
   * Get count of non-deleted notes in a specific folder
   * @param sdId Storage directory ID
   * @param folderId Folder ID, or null for root "All Notes"
   * @returns Count of notes
   */
  getNoteCountForFolder(sdId: string, folderId: string | null): Promise<number>;

  /**
   * Get count of all non-deleted notes in a storage directory (for "All Notes")
   * @param sdId Storage directory ID
   * @returns Count of notes
   */
  getAllNotesCount(sdId: string): Promise<number>;

  /**
   * Get count of deleted notes in a storage directory (for "Recently Deleted")
   * @param sdId Storage directory ID
   * @returns Count of deleted notes
   */
  getDeletedNoteCount(sdId: string): Promise<number>;

  /**
   * Store aggregated OCR/extracted text for a note and update the FTS index.
   * Called by the OCR queue after all PDF attachments for a note have been processed.
   */
  updateAttachmentText(noteId: EntityId, attachmentText: string): Promise<void>;

  /**
   * Full-text search notes
   */
  searchNotes(query: string, limit?: number): Promise<SearchResult[]>;
  searchUnified(
    query: string,
    limit?: number,
    tagFilter?: TagFilter
  ): Promise<UnifiedSearchResult[]>;

  /**
   * Get recently modified notes and tasks across all SDs, sorted by modified DESC.
   */
  getRecentlyModified(limit?: number): Promise<UnifiedSearchResult[]>;
}

/**
 * Folder cache operations
 */
export interface FolderCacheOperations {
  /**
   * Insert or update a folder in the cache
   */
  upsertFolder(folder: FolderCache): Promise<void>;

  /**
   * Get a folder from the cache
   */
  getFolder(folderId: EntityId): Promise<FolderCache | null>;

  /**
   * Get all folders in an SD
   */
  getFoldersBySd(sdId: string): Promise<FolderCache[]>;

  /**
   * Get root folders (parentId is null)
   */
  getRootFolders(sdId: string): Promise<FolderCache[]>;

  /**
   * Get child folders of a parent
   */
  getChildFolders(parentId: EntityId): Promise<FolderCache[]>;

  /**
   * Get all visible folders for an SD — non-deleted and not orphaned (no deleted ancestors).
   * Equivalent to FolderTreeDoc.getVisibleFolders() but reads from DB.
   */
  getVisibleFoldersBySd(sdId: string): Promise<FolderCache[]>;

  /**
   * Get all non-deleted descendants of a folder (children, grandchildren, etc.).
   * Does not include the folder itself.
   */
  getDescendants(folderId: EntityId): Promise<FolderCache[]>;

  /**
   * Delete a folder from the cache
   */
  deleteFolder(folderId: EntityId): Promise<void>;
}

/**
 * Tag operations
 */
export interface TagOperations {
  /**
   * Create a tag (or get existing by name)
   */
  createTag(name: string): Promise<Tag>;

  /**
   * Get a tag by ID
   */
  getTag(tagId: EntityId): Promise<Tag | null>;

  /**
   * Get a tag by name (case-insensitive)
   */
  getTagByName(name: string): Promise<Tag | null>;

  /**
   * Get all tags with note counts
   */
  getAllTags(): Promise<Array<Tag & { count: number }>>;

  /**
   * Get tags for a note
   */
  getTagsForNote(noteId: EntityId): Promise<Tag[]>;

  /**
   * Get tags for multiple notes in bulk
   */
  getTagsForNotes(noteIds: EntityId[]): Promise<Record<string, Tag[]>>;

  /**
   * Add a tag to a note
   */
  addTagToNote(noteId: EntityId, tagId: EntityId): Promise<void>;

  /**
   * Remove a tag from a note
   */
  removeTagFromNote(noteId: EntityId, tagId: EntityId): Promise<void>;

  /**
   * Get notes with a specific tag
   */
  getNotesWithTag(tagId: EntityId): Promise<NoteCache[]>;

  /**
   * Delete a tag
   */
  deleteTag(tagId: EntityId): Promise<void>;
}

/**
 * Inter-note link operations
 */
export interface LinkOperations {
  /**
   * Add a link from one note to another
   * @returns true if link was added, false if target note doesn't exist yet
   */
  addLink(sourceNoteId: EntityId, targetNoteId: EntityId): Promise<boolean>;

  /**
   * Remove a link from one note to another
   */
  removeLink(sourceNoteId: EntityId, targetNoteId: EntityId): Promise<void>;

  /**
   * Get all links from a note (outgoing links)
   */
  getLinksFromNote(sourceNoteId: EntityId): Promise<EntityId[]>;

  /**
   * Get all links to a note (incoming links/backlinks)
   */
  getLinksToNote(targetNoteId: EntityId): Promise<EntityId[]>;

  /**
   * Get all notes that link to a specific note (with full note details)
   */
  getBacklinks(targetNoteId: EntityId): Promise<NoteCache[]>;

  /**
   * Get all notes that link to a specific note, enriched with task metadata
   */
  getBacklinksEnriched(targetNoteId: EntityId): Promise<BacklinkItem[]>;
}

/**
 * Note-to-task link operations
 */
export interface TaskLinkOperations {
  /**
   * Add a link from a note to a task
   * @returns true if link was added, false if target task doesn't exist
   */
  addTaskLink(sourceNoteId: EntityId, targetTaskId: EntityId): Promise<boolean>;

  /**
   * Remove a link from a note to a task
   */
  removeTaskLink(sourceNoteId: EntityId, targetTaskId: EntityId): Promise<void>;

  /**
   * Get all task IDs linked from a note (outgoing task links)
   */
  getTaskLinksFromNote(sourceNoteId: EntityId): Promise<EntityId[]>;

  /**
   * Get all note IDs that link to a task (incoming references)
   */
  getNotesLinkingToTask(targetTaskId: EntityId): Promise<EntityId[]>;

  /**
   * Remove all task links from a note
   */
  removeAllTaskLinksFromNote(noteId: EntityId): Promise<void>;

  /**
   * Add a link from a note to a folder
   * @returns true if link was added, false if target folder doesn't exist
   */
  addFolderLink(sourceNoteId: EntityId, targetFolderId: EntityId): Promise<boolean>;

  /**
   * Remove a link from a note to a folder
   */
  removeFolderLink(sourceNoteId: EntityId, targetFolderId: EntityId): Promise<void>;

  /**
   * Get all folder IDs linked from a note (outgoing folder links)
   */
  getFolderLinksFromNote(sourceNoteId: EntityId): Promise<EntityId[]>;

  /**
   * Get all note IDs that link to a folder (incoming references)
   */
  getNotesLinkingToFolder(targetFolderId: EntityId): Promise<EntityId[]>;

  /**
   * Remove all folder links from a note
   */
  removeAllFolderLinksFromNote(noteId: EntityId): Promise<void>;
}

/**
 * App state operations
 */
export interface AppStateOperations {
  /**
   * Get app state value
   */
  getState(key: string): Promise<string | null>;

  /**
   * Set app state value
   */
  setState(key: string, value: string): Promise<void>;

  /**
   * Delete app state value
   */
  deleteState(key: string): Promise<void>;

  /**
   * Get all app state
   */
  getAllState(): Promise<AppState[]>;
}

/**
 * User operations
 */
export interface UserOperations {
  /**
   * Upsert a user
   */
  upsertUser(user: User): Promise<void>;

  /**
   * Get a user by ID
   */
  getUser(userId: EntityId): Promise<User | null>;

  /**
   * Get all users
   */
  getAllUsers(): Promise<User[]>;
}

/**
 * Storage Directory operations
 */
export interface StorageDirOperations {
  /**
   * Create a new storage directory
   */
  createStorageDir(id: string, name: string, path: string): Promise<StorageDirCache>;

  /**
   * Get a storage directory by ID
   */
  getStorageDir(id: string): Promise<StorageDirCache | null>;

  /**
   * Get a storage directory by EntityId
   */
  getStorageDirByUuid(uuid: string): Promise<StorageDirCache | null>;

  /**
   * Record whether a storage directory is encrypted, and its content key id
   */
  setStorageDirEncryption(id: string, encrypted: boolean, keyId: string | null): Promise<void>;

  /**
   * Get all storage directories
   */
  getAllStorageDirs(): Promise<StorageDirCache[]>;

  /**
   * Get the active storage directory
   */
  getActiveStorageDir(): Promise<StorageDirCache | null>;

  /**
   * Set the active storage directory (only one can be active)
   */
  setActiveStorageDir(id: string): Promise<void>;

  /**
   * Delete a storage directory
   */
  deleteStorageDir(id: string): Promise<void>;

  /**
   * Update the path of a storage directory
   */
  updateStorageDirPath(id: string, newPath: string): Promise<void>;

  /**
   * Rename a storage directory
   * @param id Storage directory ID
   * @param newName New name (1-255 chars, will be trimmed)
   * @throws Error if name is empty, too long, or already exists
   */
  updateStorageDirName(id: string, newName: string): Promise<void>;
}

/**
 * Schema version operations
 */
export interface SchemaVersionOperations {
  /**
   * Get current schema version
   */
  getCurrentVersion(): Promise<number | null>;

  /**
   * Get all version records (migration history)
   */
  getVersionHistory(): Promise<SchemaVersionRecord[]>;

  /**
   * Record a schema version
   */
  recordVersion(version: number, description: string): Promise<void>;
}

/**
 * Note sync state operations (new append-only log format)
 */
export interface NoteSyncStateOperations {
  /**
   * Get sync state for a note
   */
  getNoteSyncState(noteId: string, sdId: string): Promise<NoteSyncState | null>;

  /**
   * Insert or update sync state for a note
   */
  upsertNoteSyncState(state: NoteSyncState): Promise<void>;

  /**
   * Delete sync state for a note
   */
  deleteNoteSyncState(noteId: string, sdId: string): Promise<void>;

  /**
   * Get all sync states for an SD
   */
  getNoteSyncStatesBySd(sdId: string): Promise<NoteSyncState[]>;

  /**
   * Delete all sync states for an SD
   */
  deleteNoteSyncStatesBySd(sdId: string): Promise<void>;
}

/**
 * Folder sync state operations
 */
export interface FolderSyncStateOperations {
  /**
   * Get sync state for folders in an SD
   */
  getFolderSyncState(sdId: string): Promise<FolderSyncState | null>;

  /**
   * Insert or update folder sync state
   */
  upsertFolderSyncState(state: FolderSyncState): Promise<void>;

  /**
   * Delete folder sync state
   */
  deleteFolderSyncState(sdId: string): Promise<void>;
}

/**
 * Activity log state operations
 */
export interface ActivityLogStateOperations {
  /**
   * Get activity log state for an instance
   */
  getActivityLogState(sdId: string, instanceId: string): Promise<ActivityLogState | null>;

  /**
   * Insert or update activity log state
   */
  upsertActivityLogState(state: ActivityLogState): Promise<void>;

  /**
   * Get all activity log states for an SD
   */
  getActivityLogStatesBySd(sdId: string): Promise<ActivityLogState[]>;

  /**
   * Delete activity log state
   */
  deleteActivityLogState(sdId: string, instanceId: string): Promise<void>;

  /**
   * Delete all activity log states for an SD
   */
  deleteActivityLogStatesBySd(sdId: string): Promise<void>;
}

/**
 * Sequence state operations
 */
export interface SequenceStateOperations {
  /**
   * Get sequence state for a document
   */
  getSequenceState(sdId: string, documentId: string): Promise<SequenceState | null>;

  /**
   * Insert or update sequence state
   */
  upsertSequenceState(state: SequenceState): Promise<void>;

  /**
   * Delete sequence state
   */
  deleteSequenceState(sdId: string, documentId: string): Promise<void>;

  /**
   * Get all sequence states for an SD
   */
  getSequenceStatesBySd(sdId: string): Promise<SequenceState[]>;

  /**
   * Delete all sequence states for an SD
   */
  deleteSequenceStatesBySd(sdId: string): Promise<void>;
}

/**
 * Image cache operations
 * @see plans/add-images/PLAN-PHASE-1.md
 */
export interface ImageCacheOperations {
  /**
   * Insert or update an image in the cache
   */
  upsertImage(image: ImageCache): Promise<void>;

  /**
   * Get an image from the cache by ID
   */
  getImage(imageId: EntityId): Promise<ImageCache | null>;

  /**
   * Get all images in a sync directory
   */
  getImagesBySd(sdId: string): Promise<ImageCache[]>;

  /**
   * Delete an image from the cache
   */
  deleteImage(imageId: EntityId): Promise<void>;

  /**
   * Check if an image exists in the cache
   */
  imageExists(imageId: EntityId): Promise<boolean>;

  /**
   * Get total size of all images in a sync directory
   */
  getImageStorageSize(sdId: string): Promise<number>;

  /**
   * Get count of images in a sync directory
   */
  getImageCount(sdId: string): Promise<number>;
}

/**
 * Query for the Attachments Browser (cross-SD listing/search)
 */
export interface AttachmentBrowseQuery {
  /** Free-text search over filename, PDF title/author, extracted text and owner title. Terms are ANDed and each matches as a prefix. */
  search?: string;
  /** Restrict to these attachment types (empty/undefined = all) */
  types?: AttachmentCache['type'][];
  /** Restrict to a single storage directory */
  sdId?: string;
  /** Sort field (default: created) */
  sortBy?: 'name' | 'created' | 'size' | 'type';
  /** Sort direction (default: desc) */
  sortDir?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

/**
 * A row in the Attachments Browser: the attachment plus display context
 */
export interface AttachmentBrowseItem extends AttachmentCache {
  /** Name of the storage directory the attachment lives in */
  sdName: string | null;
  /** Title of the owning note/task, or null when unknown (legacy / not yet synced) */
  ownerTitle: string | null;
  /** Whether the owner is a note or a task; null when the owner is unknown locally */
  ownerType: 'note' | 'task' | null;
}

export interface AttachmentBrowseResult {
  items: AttachmentBrowseItem[];
  /** Total number of rows matching the query, ignoring limit/offset */
  total: number;
}

/**
 * Attachment cache operations
 * Replaces ImageCacheOperations for all attachment types (images, PDFs, videos)
 * @see plans/task-attachments/PLAN.md
 */
export interface AttachmentCacheOperations {
  /**
   * Insert or update an attachment in the cache
   */
  upsertAttachment(attachment: AttachmentCache): Promise<void>;

  /**
   * Get an attachment by ID
   */
  getAttachment(attachmentId: string): Promise<AttachmentCache | null>;

  /**
   * Get all non-deleted attachments for a specific note or task
   */
  getAttachmentsByItemId(itemId: string, sdId: string): Promise<AttachmentCache[]>;

  /**
   * Get all attachments for a storage directory
   */
  getAttachmentsBySd(sdId: string): Promise<AttachmentCache[]>;

  /**
   * Get all non-deleted attachments for a storage directory
   */
  getActiveAttachmentsBySd(sdId: string): Promise<AttachmentCache[]>;

  /**
   * Get all deleted attachments (for garbage collection)
   */
  getDeletedAttachments(sdId?: string, olderThanDays?: number): Promise<AttachmentCache[]>;

  /**
   * Mark an attachment for deletion (soft delete)
   */
  markAttachmentDeleted(attachmentId: string): Promise<void>;

  /**
   * Unmark an attachment (restore from soft deletion)
   */
  unmarkAttachmentDeleted(attachmentId: string): Promise<void>;

  /**
   * Mark multiple attachments for deletion (bulk operation)
   * @param attachmentIds Array of attachment IDs to mark
   * @returns Number of attachments marked
   */
  markAttachmentsDeleted(attachmentIds: string[]): Promise<number>;

  /**
   * Unmark multiple attachments (bulk restore operation)
   * @param attachmentIds Array of attachment IDs to unmark
   * @returns Number of attachments unmarked
   */
  unmarkAttachmentsDeleted(attachmentIds: string[]): Promise<number>;

  /**
   * Permanently delete an attachment from the cache
   */
  deleteAttachment(attachmentId: string): Promise<void>;

  /**
   * Permanently delete all attachments marked for deletion older than threshold
   * Returns array of deleted attachment IDs
   */
  deleteMarkedAttachments(olderThanDays: number): Promise<string[]>;

  /**
   * Check if an attachment exists in the cache
   */
  attachmentExists(attachmentId: string): Promise<boolean>;

  /**
   * Store extracted (OCR/text-layer) text for an attachment.
   */
  setExtractedText(attachmentId: string, text: string): Promise<void>;

  /**
   * Store detected DOIs for an attachment as a JSON array, or null to clear.
   */
  setAttachmentDois(attachmentId: string, dois: string[] | null): Promise<void>;

  /**
   * Get total size of all attachments in a sync directory
   */
  getAttachmentStorageSize(sdId: string): Promise<number>;

  /**
   * Get count of attachments in a sync directory
   */
  getAttachmentCount(sdId: string): Promise<number>;

  /**
   * Browse/search non-deleted attachments across all storage directories.
   * Excludes attachments whose owning note/task is deleted.
   */
  browseAttachments(query: AttachmentBrowseQuery): Promise<AttachmentBrowseResult>;
}

/**
 * Profile presence cache operations
 * @see plans/stale-sync-ux/PROFILE-PRESENCE.md
 */
export interface ProfilePresenceCacheOperations {
  /**
   * Get cached presence for a profile in an SD
   */
  getProfilePresenceCache(profileId: string, sdId: string): Promise<CachedProfilePresence | null>;

  /**
   * Get cached presence by instanceId in an SD
   * Used for mapping activity log entries to profile info
   */
  getProfilePresenceCacheByInstanceId(
    instanceId: string,
    sdId: string
  ): Promise<CachedProfilePresence | null>;

  /**
   * Get all cached presence entries for an SD
   */
  getProfilePresenceCacheBySd(sdId: string): Promise<CachedProfilePresence[]>;

  /**
   * Insert or update cached profile presence
   */
  upsertProfilePresenceCache(presence: CachedProfilePresence): Promise<void>;

  /**
   * Delete cached profile presence
   */
  deleteProfilePresenceCache(profileId: string, sdId: string): Promise<void>;

  /**
   * Delete all cached presence for an SD
   */
  deleteProfilePresenceCacheBySd(sdId: string): Promise<void>;
}

/**
 * Comment cache operations
 * @see plans/note-comments/PLAN.md
 */
export interface CommentCacheOperations {
  /**
   * Insert or update a comment thread in the cache
   */
  upsertCommentThread(thread: CommentThreadCache): Promise<void>;

  /**
   * Get a comment thread by ID
   */
  getCommentThread(threadId: EntityId): Promise<CommentThreadCache | null>;

  /**
   * Get all comment threads for a note
   */
  getCommentThreadsForNote(noteId: EntityId): Promise<CommentThreadCache[]>;

  /**
   * Delete a comment thread from the cache
   */
  deleteCommentThread(threadId: EntityId): Promise<void>;

  /**
   * Delete all comment threads for a note
   */
  deleteCommentThreadsForNote(noteId: EntityId): Promise<void>;

  /**
   * Insert or update a comment reply in the cache
   */
  upsertCommentReply(reply: CommentReplyCache): Promise<void>;

  /**
   * Get a comment reply by ID
   */
  getCommentReply(replyId: EntityId): Promise<CommentReplyCache | null>;

  /**
   * Get all replies for a thread
   */
  getRepliesForThread(threadId: EntityId): Promise<CommentReplyCache[]>;

  /**
   * Delete a comment reply from the cache
   */
  deleteCommentReply(replyId: EntityId): Promise<void>;

  /**
   * Delete all replies for a thread
   */
  deleteRepliesForThread(threadId: EntityId): Promise<void>;

  /**
   * Insert or update a comment reaction in the cache
   */
  upsertCommentReaction(reaction: CommentReactionCache): Promise<void>;

  /**
   * Get a comment reaction by ID
   */
  getCommentReaction(reactionId: EntityId): Promise<CommentReactionCache | null>;

  /**
   * Get all reactions for a target (thread or reply)
   */
  getReactionsForTarget(
    targetType: 'thread' | 'reply',
    targetId: EntityId
  ): Promise<CommentReactionCache[]>;

  /**
   * Delete a comment reaction from the cache
   */
  deleteCommentReaction(reactionId: EntityId): Promise<void>;

  /**
   * Delete all reactions for a target
   */
  deleteReactionsForTarget(targetType: 'thread' | 'reply', targetId: EntityId): Promise<void>;
}

/**
 * Migration result
 */
export enum MigrationResult {
  /** Schema is up to date, no action needed */
  UpToDate = 'up-to-date',
  /** Cache tables rebuilt from CRDT */
  CacheRebuilt = 'cache-rebuilt',
  /** User data migrated to new version */
  Migrated = 'migrated',
  /** Database was incompatible, full rebuild required */
  FullRebuild = 'full-rebuild',
}

/**
 * A single Pomodoro session record
 */
export interface PomodoroSession {
  /** Unique session ID */
  id: string;
  /** Storage directory this session belongs to */
  sdId: string;
  /** Unix timestamp (ms) when session started */
  startTime: number;
  /** Unix timestamp (ms) when session ended */
  endTime: number;
  /** Net words added across all notes during this session */
  wordCount: number;
  /** Type of session */
  sessionType: 'work' | 'short_break' | 'long_break';
}

/**
 * Pomodoro session operations
 */
export interface PomodoroOperations {
  /**
   * Save a completed Pomodoro session
   */
  saveSession(session: PomodoroSession): Promise<void>;

  /**
   * Get recent Pomodoro sessions for a storage directory, most recent first
   */
  getSessions(sdId: string, limit: number): Promise<PomodoroSession[]>;
}

/**
 * Complete database interface
 */
export interface Database
  extends
    NoteCacheOperations,
    FolderCacheOperations,
    TagOperations,
    LinkOperations,
    TaskLinkOperations,
    AppStateOperations,
    UserOperations,
    StorageDirOperations,
    SchemaVersionOperations,
    NoteSyncStateOperations,
    FolderSyncStateOperations,
    ProfilePresenceCacheOperations,
    ImageCacheOperations,
    AttachmentCacheOperations,
    CommentCacheOperations,
    PomodoroOperations {
  /**
   * Get the underlying adapter
   */
  getAdapter(): DatabaseAdapter;

  /**
   * Initialize the database
   */
  initialize(): Promise<void>;

  /**
   * Close the database
   */
  close(): Promise<void>;

  /**
   * Run operations in a transaction
   */
  transaction<T>(fn: () => Promise<T>): Promise<T>;

  /**
   * Clean up orphaned data (notes, folders, tags from deleted SDs)
   */
  cleanupOrphanedData(): Promise<{
    notesDeleted: number;
    foldersDeleted: number;
    tagAssociationsDeleted: number;
    unusedTagsDeleted: number;
    projectsDeleted: number;
    smartFoldersDeleted: number;
  }>;

  /**
   * Reindex all notes in the FTS5 full-text search index.
   * This is useful after changes to the indexing logic (e.g., hashtag transformation).
   * @param onProgress Optional callback for progress updates (current, total)
   */
  reindexNotes(onProgress?: (current: number, total: number) => void): Promise<void>;
}
