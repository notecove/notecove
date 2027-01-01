/**
 * SQLite Database Implementation
 *
 * Implements the Database interface using better-sqlite3 adapter.
 * Provides all CRUD operations for notes, folders, tags, app state, and users.
 *
 * This class delegates to specialized repository classes for better organization.
 */

import type {
  Database,
  DatabaseAdapter,
  NoteCache,
  FolderCache,
  Tag,
  TagFilter,
  User,
  AppState,
  SearchResult,
  UnifiedSearchResult,
  SchemaVersionRecord,
  StorageDirCache,
  NoteSyncState,
  FolderSyncState,
  CachedProfilePresence,
  ImageCache,
  AttachmentCache,
  AttachmentBrowseQuery,
  AttachmentBrowseResult,
  CommentThreadCache,
  CommentReplyCache,
  CommentReactionCache,
  BacklinkItem,
} from '@notecove/shared';
import type { EntityId } from '@notecove/shared';
import { pageWidthStateKey } from '@notecove/shared';

import { NoteRepository } from './note-repository';
import { FolderRepository } from './folder-repository';
import { TagRepository } from './tag-repository';
import { LinkRepository } from './link-repository';
import { AppStateRepository } from './app-state-repository';
import { UserRepository } from './user-repository';
import { StorageDirRepository } from './storage-dir-repository';
import { SchemaRepository } from './schema-repository';
import { SyncStateRepository } from './sync-state-repository';
import { ProfilePresenceRepository } from './profile-presence-repository';
import { ImageRepository } from './image-repository';
import { AttachmentRepository } from './attachment-repository';
import { CommentRepository } from './comment-repository';
import { ProjectRepository } from './project-repository';
import { TaskRepository } from './task-repository';
import { BoardRepository } from './board-repository';
import { TaskBoardPositionRepository } from './task-board-position-repository';
import { ProjectsSyncStateRepository } from './projects-sync-state-repository';
import { TaskSyncStateRepository } from './task-sync-state-repository';
import { TaskLinkRepository } from './task-link-repository';
import { FolderLinkRepository } from './folder-link-repository';
import { SmartFolderSyncStateRepository } from './smart-folder-sync-state-repository';
import { SmartFolderRepository } from './smart-folder-repository';
import { ReferenceRepository } from './reference-repository';
import { ReferenceSyncStateRepository } from './reference-sync-state-repository';
import { ChatChannelRepository } from './chat-channel-repository';
import { ChatMessageRepository } from './chat-message-repository';
import { ChatMessageReplyRepository } from './chat-message-reply-repository';
import { ChatMessageReactionRepository } from './chat-message-reaction-repository';
import { ChatChannelSyncStateRepository } from './chat-channel-sync-state-repository';
import { ChatMessageDeliveryCacheRepository } from './chat-message-delivery-cache-repository';
import { ChatChannelReadStateRepository } from './chat-channel-read-state-repository';
import { ChatThreadReadStateRepository } from './chat-thread-read-state-repository';
import { PomodoroRepository } from './pomodoro-repository';
import { PeerPendingUpdatesRepository } from './peer-pending-updates-repository';
import { PendingSdDeletionsRepository } from './pending-sd-deletions-repository';
import { NotificationRuleRepository } from './notification-rule-repository';

export class SqliteDatabase implements Database {
  private readonly noteRepo: NoteRepository;
  private readonly folderRepo: FolderRepository;
  private readonly tagRepo: TagRepository;
  private readonly linkRepo: LinkRepository;
  private readonly appStateRepo: AppStateRepository;
  private readonly userRepo: UserRepository;
  private readonly storageDirRepo: StorageDirRepository;
  private readonly schemaRepo: SchemaRepository;
  private readonly syncStateRepo: SyncStateRepository;
  private readonly profilePresenceRepo: ProfilePresenceRepository;
  private readonly imageRepo: ImageRepository;
  private readonly attachmentRepo: AttachmentRepository;
  private readonly commentRepo: CommentRepository;
  private readonly projectRepo: ProjectRepository;
  private readonly taskRepo: TaskRepository;
  private readonly boardRepo: BoardRepository;
  private readonly taskBoardPositionRepo: TaskBoardPositionRepository;
  private readonly projectsSyncStateRepo: ProjectsSyncStateRepository;
  private readonly taskSyncStateRepo: TaskSyncStateRepository;
  private readonly taskLinkRepo: TaskLinkRepository;
  private readonly folderLinkRepo: FolderLinkRepository;
  private readonly smartFolderSyncStateRepo: SmartFolderSyncStateRepository;
  private readonly smartFolderRepo: SmartFolderRepository;
  private readonly referenceRepo: ReferenceRepository;
  private readonly referenceSyncStateRepo: ReferenceSyncStateRepository;
  private readonly chatChannelRepo: ChatChannelRepository;
  private readonly chatMessageRepo: ChatMessageRepository;
  private readonly chatMessageReplyRepo: ChatMessageReplyRepository;
  private readonly chatMessageReactionRepo: ChatMessageReactionRepository;
  private readonly chatChannelSyncStateRepo: ChatChannelSyncStateRepository;
  private readonly chatMessageDeliveryCacheRepo: ChatMessageDeliveryCacheRepository;
  private readonly chatChannelReadStateRepo: ChatChannelReadStateRepository;
  private readonly chatThreadReadStateRepo: ChatThreadReadStateRepository;
  private readonly pomodoroRepo: PomodoroRepository;
  private readonly peerPendingUpdatesRepo: PeerPendingUpdatesRepository;
  private readonly pendingSdDeletionsRepo: PendingSdDeletionsRepository;
  private readonly notificationRuleRepo: NotificationRuleRepository;

  constructor(private readonly adapter: DatabaseAdapter) {
    this.noteRepo = new NoteRepository(adapter);
    this.folderRepo = new FolderRepository(adapter);
    this.tagRepo = new TagRepository(adapter);
    this.linkRepo = new LinkRepository(adapter);
    this.appStateRepo = new AppStateRepository(adapter);
    this.userRepo = new UserRepository(adapter);
    this.storageDirRepo = new StorageDirRepository(adapter);
    this.schemaRepo = new SchemaRepository(adapter);
    this.syncStateRepo = new SyncStateRepository(adapter);
    this.profilePresenceRepo = new ProfilePresenceRepository(adapter);
    this.imageRepo = new ImageRepository(adapter);
    this.attachmentRepo = new AttachmentRepository(adapter);
    this.commentRepo = new CommentRepository(adapter);
    this.projectRepo = new ProjectRepository(adapter);
    this.taskRepo = new TaskRepository(adapter);
    this.boardRepo = new BoardRepository(adapter);
    this.taskBoardPositionRepo = new TaskBoardPositionRepository(adapter);
    this.projectsSyncStateRepo = new ProjectsSyncStateRepository(adapter);
    this.taskSyncStateRepo = new TaskSyncStateRepository(adapter);
    this.taskLinkRepo = new TaskLinkRepository(adapter);
    this.folderLinkRepo = new FolderLinkRepository(adapter);
    this.smartFolderSyncStateRepo = new SmartFolderSyncStateRepository(adapter);
    this.smartFolderRepo = new SmartFolderRepository(adapter);
    this.referenceRepo = new ReferenceRepository(adapter);
    this.referenceSyncStateRepo = new ReferenceSyncStateRepository(adapter);
    this.chatChannelRepo = new ChatChannelRepository(adapter);
    this.chatMessageRepo = new ChatMessageRepository(adapter);
    this.chatMessageReplyRepo = new ChatMessageReplyRepository(adapter);
    this.chatMessageReactionRepo = new ChatMessageReactionRepository(adapter);
    this.chatChannelSyncStateRepo = new ChatChannelSyncStateRepository(adapter);
    this.chatMessageDeliveryCacheRepo = new ChatMessageDeliveryCacheRepository(adapter);
    this.chatChannelReadStateRepo = new ChatChannelReadStateRepository(adapter);
    this.chatThreadReadStateRepo = new ChatThreadReadStateRepository(adapter);
    this.pomodoroRepo = new PomodoroRepository(adapter);
    this.peerPendingUpdatesRepo = new PeerPendingUpdatesRepository(adapter);
    this.pendingSdDeletionsRepo = new PendingSdDeletionsRepository(adapter);
    this.notificationRuleRepo = new NotificationRuleRepository(adapter);
  }

  getAdapter(): DatabaseAdapter {
    return this.adapter;
  }

  async initialize(): Promise<void> {
    await this.adapter.initialize();
    await this.schemaRepo.createSchema();
    await this.schemaRepo.ensureSchemaVersion();
  }

  async close(): Promise<void> {
    await this.adapter.close();
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    await this.adapter.beginTransaction();
    try {
      const result = await fn();
      await this.adapter.commit();
      return result;
    } catch (error) {
      await this.adapter.rollback();
      throw error;
    }
  }

  // ============================================================================
  // Note Cache Operations - Delegated to NoteRepository
  // ============================================================================

  async upsertNote(note: NoteCache): Promise<void> {
    return this.noteRepo.upsertNote(note);
  }

  async getNote(noteId: EntityId): Promise<NoteCache | null> {
    return this.noteRepo.getNote(noteId);
  }

  async getHeadingsForNote(noteId: EntityId): Promise<import('@notecove/shared').HeadingInfo[]> {
    return this.noteRepo.getHeadingsForNote(noteId);
  }

  async getNotes(noteIds: EntityId[]): Promise<NoteCache[]> {
    return this.noteRepo.getNotes(noteIds);
  }

  async getNotesByFolder(
    folderId: EntityId | null,
    tagFilter?: TagFilter,
    sdId?: string
  ): Promise<NoteCache[]> {
    return this.noteRepo.getNotesByFolder(folderId, tagFilter, sdId);
  }

  async getNotesBySd(sdId: string, tagFilter?: TagFilter): Promise<NoteCache[]> {
    return this.noteRepo.getNotesBySd(sdId, tagFilter);
  }

  async getActiveNotes(): Promise<NoteCache[]> {
    return this.noteRepo.getActiveNotes();
  }

  async getDeletedNotes(sdId?: string, tagFilter?: TagFilter): Promise<NoteCache[]> {
    return this.noteRepo.getDeletedNotes(sdId, tagFilter);
  }

  async deleteNote(noteId: EntityId): Promise<void> {
    await this.noteRepo.deleteNote(noteId);
    // Drop the local-only per-note page width choice (wide page mode)
    await this.appStateRepo.deleteState(pageWidthStateKey(noteId));
  }

  async deleteTask(taskId: EntityId): Promise<void> {
    return this.taskRepo.deleteTask(taskId);
  }

  async autoCleanupDeletedNotes(thresholdDays = 30): Promise<EntityId[]> {
    return this.noteRepo.autoCleanupDeletedNotes(thresholdDays);
  }

  async updateAttachmentText(noteId: EntityId, attachmentText: string): Promise<void> {
    return this.noteRepo.updateAttachmentText(noteId, attachmentText);
  }

  async getNoteCountForFolder(sdId: string, folderId: string | null): Promise<number> {
    return this.noteRepo.getNoteCountForFolder(sdId, folderId);
  }

  async getAllNotesCount(sdId: string): Promise<number> {
    return this.noteRepo.getAllNotesCount(sdId);
  }

  async getDeletedNoteCount(sdId: string): Promise<number> {
    return this.noteRepo.getDeletedNoteCount(sdId);
  }

  async searchNotes(query: string, limit = 50): Promise<SearchResult[]> {
    return this.noteRepo.searchNotes(query, limit);
  }

  /**
   * Search both notes and tasks, returning unified results sorted by rank.
   * Notes that are tasks are excluded from note results to avoid duplicates.
   */
  async searchUnified(
    query: string,
    limit = 50,
    tagFilter?: TagFilter
  ): Promise<UnifiedSearchResult[]> {
    // Search notes (excluding tasks)
    const noteResults = await this.noteRepo.searchNotesExcludingTasks(query, limit, tagFilter);

    // Search tasks with snippet info
    const taskResults = await this.taskRepo.searchTasksWithSnippet(query, limit, tagFilter);

    // Combine and sort by rank (lower is better in FTS5)
    const combined: UnifiedSearchResult[] = [
      ...noteResults.map((r): UnifiedSearchResult => ({
        type: 'note',
        noteId: r.noteId,
        title: r.title,
        snippet: r.snippet,
        rank: r.rank,

        folderId: r.folderId,

        created: r.created,

        modified: r.modified,

        sdId: r.sdId,
      })),
      ...taskResults,
    ];

    // Sort by rank (lower is better) and take top results
    combined.sort((a, b) => a.rank - b.rank);
    return combined.slice(0, limit);
  }

  /**
   * Get recently modified notes and tasks across all SDs, sorted by modified DESC.
   * Used by the quick search dialog's empty state.
   */
  async getRecentlyModified(limit = 20): Promise<UnifiedSearchResult[]> {
    const noteResults = await this.noteRepo.getRecentlyModifiedExcludingTasks(limit);
    const taskResults = await this.taskRepo.getRecentlyModifiedTasks(limit);

    const combined: UnifiedSearchResult[] = [
      ...noteResults.map((n): UnifiedSearchResult => ({
        type: 'note',
        noteId: n.id,
        title: n.title,
        snippet: '',
        rank: 0,
        folderId: n.folderId,
        created: n.created,
        modified: n.modified,
        sdId: n.sdId,
      })),
      ...taskResults,
    ];

    combined.sort((a, b) => b.modified - a.modified);
    return combined.slice(0, limit);
  }

  async reindexNotes(onProgress?: (current: number, total: number) => void): Promise<void> {
    return this.noteRepo.reindexNotes(onProgress);
  }

  // ============================================================================
  // Folder Cache Operations - Delegated to FolderRepository
  // ============================================================================

  async upsertFolder(folder: FolderCache): Promise<void> {
    return this.folderRepo.upsertFolder(folder);
  }

  async getFolder(folderId: EntityId): Promise<FolderCache | null> {
    return this.folderRepo.getFolder(folderId);
  }

  async getFoldersBySd(sdId: string): Promise<FolderCache[]> {
    return this.folderRepo.getFoldersBySd(sdId);
  }

  async getRootFolders(sdId: string): Promise<FolderCache[]> {
    return this.folderRepo.getRootFolders(sdId);
  }

  async getChildFolders(parentId: EntityId): Promise<FolderCache[]> {
    return this.folderRepo.getChildFolders(parentId);
  }

  async getVisibleFoldersBySd(sdId: string): Promise<FolderCache[]> {
    return this.folderRepo.getVisibleFoldersBySd(sdId);
  }

  async getDescendants(folderId: EntityId): Promise<FolderCache[]> {
    return this.folderRepo.getDescendants(folderId);
  }

  async deleteFolder(folderId: EntityId): Promise<void> {
    return this.folderRepo.deleteFolder(folderId);
  }

  // ============================================================================
  // Tag Operations - Delegated to TagRepository
  // ============================================================================

  async createTag(name: string): Promise<Tag> {
    return this.tagRepo.createTag(name);
  }

  async getTag(tagId: EntityId): Promise<Tag | null> {
    return this.tagRepo.getTag(tagId);
  }

  async getTagByName(name: string): Promise<Tag | null> {
    return this.tagRepo.getTagByName(name);
  }

  async getAllTags(): Promise<(Tag & { count: number })[]> {
    return this.tagRepo.getAllTags();
  }

  async getTagsForNote(noteId: EntityId): Promise<Tag[]> {
    return this.tagRepo.getTagsForNote(noteId);
  }

  async getTagsForNotes(noteIds: EntityId[]): Promise<Record<string, Tag[]>> {
    return this.tagRepo.getTagsForNotes(noteIds);
  }

  async addTagToNote(noteId: EntityId, tagId: EntityId): Promise<void> {
    return this.tagRepo.addTagToNote(noteId, tagId);
  }

  async removeTagFromNote(noteId: EntityId, tagId: EntityId): Promise<void> {
    return this.tagRepo.removeTagFromNote(noteId, tagId);
  }

  async getNotesWithTag(tagId: EntityId): Promise<NoteCache[]> {
    return this.tagRepo.getNotesWithTag(tagId);
  }

  async deleteTag(tagId: EntityId): Promise<void> {
    return this.tagRepo.deleteTag(tagId);
  }

  // ============================================================================
  // Inter-Note Link Operations - Delegated to LinkRepository
  // ============================================================================

  async addLink(sourceNoteId: EntityId, targetNoteId: EntityId): Promise<boolean> {
    return this.linkRepo.addLink(sourceNoteId, targetNoteId);
  }

  async removeLink(sourceNoteId: EntityId, targetNoteId: EntityId): Promise<void> {
    return this.linkRepo.removeLink(sourceNoteId, targetNoteId);
  }

  async getLinksFromNote(sourceNoteId: EntityId): Promise<EntityId[]> {
    return this.linkRepo.getLinksFromNote(sourceNoteId);
  }

  async getLinksToNote(targetNoteId: EntityId): Promise<EntityId[]> {
    return this.linkRepo.getLinksToNote(targetNoteId);
  }

  async getBacklinks(targetNoteId: EntityId): Promise<NoteCache[]> {
    return this.linkRepo.getBacklinks(targetNoteId);
  }

  async getBacklinksEnriched(targetNoteId: EntityId): Promise<BacklinkItem[]> {
    return this.linkRepo.getBacklinksEnriched(targetNoteId);
  }

  async removeAllLinksFromNote(noteId: EntityId): Promise<void> {
    return this.linkRepo.removeAllLinksFromNote(noteId);
  }

  async removeAllLinksToNote(noteId: EntityId): Promise<void> {
    return this.linkRepo.removeAllLinksToNote(noteId);
  }

  // ============================================================================
  // Note-Task Link Operations - Delegated to TaskLinkRepository
  // ============================================================================

  async addTaskLink(sourceNoteId: EntityId, targetTaskId: EntityId): Promise<boolean> {
    return this.taskLinkRepo.addTaskLink(sourceNoteId, targetTaskId);
  }

  async removeTaskLink(sourceNoteId: EntityId, targetTaskId: EntityId): Promise<void> {
    return this.taskLinkRepo.removeTaskLink(sourceNoteId, targetTaskId);
  }

  async getTaskLinksFromNote(sourceNoteId: EntityId): Promise<EntityId[]> {
    return this.taskLinkRepo.getTaskLinksFromNote(sourceNoteId);
  }

  async getNotesLinkingToTask(targetTaskId: EntityId): Promise<EntityId[]> {
    return this.taskLinkRepo.getNotesLinkingToTask(targetTaskId);
  }

  async removeAllTaskLinksFromNote(noteId: EntityId): Promise<void> {
    return this.taskLinkRepo.removeAllTaskLinksFromNote(noteId);
  }

  // ============================================================================
  // Note-Folder Link Operations - Delegated to FolderLinkRepository
  // ============================================================================

  async addFolderLink(sourceNoteId: EntityId, targetFolderId: EntityId): Promise<boolean> {
    return this.folderLinkRepo.addFolderLink(sourceNoteId, targetFolderId);
  }

  async removeFolderLink(sourceNoteId: EntityId, targetFolderId: EntityId): Promise<void> {
    return this.folderLinkRepo.removeFolderLink(sourceNoteId, targetFolderId);
  }

  async getFolderLinksFromNote(sourceNoteId: EntityId): Promise<EntityId[]> {
    return this.folderLinkRepo.getFolderLinksFromNote(sourceNoteId);
  }

  async getNotesLinkingToFolder(targetFolderId: EntityId): Promise<EntityId[]> {
    return this.folderLinkRepo.getNotesLinkingToFolder(targetFolderId);
  }

  async removeAllFolderLinksFromNote(noteId: EntityId): Promise<void> {
    return this.folderLinkRepo.removeAllFolderLinksFromNote(noteId);
  }

  // ============================================================================
  // App State Operations - Delegated to AppStateRepository
  // ============================================================================

  async getState(key: string): Promise<string | null> {
    return this.appStateRepo.getState(key);
  }

  async setState(key: string, value: string): Promise<void> {
    return this.appStateRepo.setState(key, value);
  }

  async deleteState(key: string): Promise<void> {
    return this.appStateRepo.deleteState(key);
  }

  async getAllState(): Promise<AppState[]> {
    return this.appStateRepo.getAllState();
  }

  // ============================================================================
  // User Operations - Delegated to UserRepository
  // ============================================================================

  async upsertUser(user: User): Promise<void> {
    return this.userRepo.upsertUser(user);
  }

  async getUser(userId: EntityId): Promise<User | null> {
    return this.userRepo.getUser(userId);
  }

  async getAllUsers(): Promise<User[]> {
    return this.userRepo.getAllUsers();
  }

  // ============================================================================
  // Storage Directory Operations - Delegated to StorageDirRepository
  // ============================================================================

  async createStorageDir(id: string, name: string, sdPath: string): Promise<StorageDirCache> {
    return this.storageDirRepo.createStorageDir(id, name, sdPath);
  }

  async getStorageDir(id: string): Promise<StorageDirCache | null> {
    return this.storageDirRepo.getStorageDir(id);
  }

  async getStorageDirByUuid(uuid: string): Promise<StorageDirCache | null> {
    return this.storageDirRepo.getStorageDirByUuid(uuid);
  }

  async setStorageDirEncryption(
    id: string,
    encrypted: boolean,
    keyId: string | null
  ): Promise<void> {
    await this.storageDirRepo.setStorageDirEncryption(id, encrypted, keyId);
  }

  async getAllStorageDirs(): Promise<StorageDirCache[]> {
    return this.storageDirRepo.getAllStorageDirs();
  }

  async getActiveStorageDir(): Promise<StorageDirCache | null> {
    return this.storageDirRepo.getActiveStorageDir();
  }

  async setActiveStorageDir(id: string): Promise<void> {
    return this.storageDirRepo.setActiveStorageDir(id);
  }

  async deleteStorageDir(id: string): Promise<void> {
    return this.storageDirRepo.deleteStorageDir(id);
  }

  async cleanupOrphanedData(): Promise<{
    notesDeleted: number;
    foldersDeleted: number;
    tagAssociationsDeleted: number;
    unusedTagsDeleted: number;
    projectsDeleted: number;
    smartFoldersDeleted: number;
  }> {
    return this.storageDirRepo.cleanupOrphanedData();
  }

  async updateStorageDirPath(id: string, newPath: string): Promise<void> {
    return this.storageDirRepo.updateStorageDirPath(id, newPath);
  }

  async updateStorageDirName(id: string, newName: string): Promise<void> {
    return this.storageDirRepo.updateStorageDirName(id, newName);
  }

  // ============================================================================
  // Schema Version Operations - Delegated to SchemaRepository
  // ============================================================================

  async getCurrentVersion(): Promise<number | null> {
    return this.schemaRepo.getCurrentVersion();
  }

  async getVersionHistory(): Promise<SchemaVersionRecord[]> {
    return this.schemaRepo.getVersionHistory();
  }

  async recordVersion(version: number, description: string): Promise<void> {
    return this.schemaRepo.recordVersion(version, description);
  }

  // ============================================================================
  // Note Sync State Operations - Delegated to SyncStateRepository
  // ============================================================================

  async getNoteSyncState(noteId: string, sdId: string): Promise<NoteSyncState | null> {
    return this.syncStateRepo.getNoteSyncState(noteId, sdId);
  }

  async upsertNoteSyncState(state: NoteSyncState): Promise<void> {
    return this.syncStateRepo.upsertNoteSyncState(state);
  }

  async deleteNoteSyncState(noteId: string, sdId: string): Promise<void> {
    return this.syncStateRepo.deleteNoteSyncState(noteId, sdId);
  }

  async getNoteSyncStatesBySd(sdId: string): Promise<NoteSyncState[]> {
    return this.syncStateRepo.getNoteSyncStatesBySd(sdId);
  }

  async deleteNoteSyncStatesBySd(sdId: string): Promise<void> {
    return this.syncStateRepo.deleteNoteSyncStatesBySd(sdId);
  }

  // ============================================================================
  // Folder Sync State Operations - Delegated to SyncStateRepository
  // ============================================================================

  async getFolderSyncState(sdId: string): Promise<FolderSyncState | null> {
    return this.syncStateRepo.getFolderSyncState(sdId);
  }

  async upsertFolderSyncState(state: FolderSyncState): Promise<void> {
    return this.syncStateRepo.upsertFolderSyncState(state);
  }

  async deleteFolderSyncState(sdId: string): Promise<void> {
    return this.syncStateRepo.deleteFolderSyncState(sdId);
  }

  // ============================================================================
  // Profile Presence Cache Operations - Delegated to ProfilePresenceRepository
  // ============================================================================

  async getProfilePresenceCache(
    profileId: string,
    sdId: string
  ): Promise<CachedProfilePresence | null> {
    return this.profilePresenceRepo.getProfilePresenceCache(profileId, sdId);
  }

  async getProfilePresenceCacheByInstanceId(
    instanceId: string,
    sdId: string
  ): Promise<CachedProfilePresence | null> {
    return this.profilePresenceRepo.getProfilePresenceCacheByInstanceId(instanceId, sdId);
  }

  async getProfilePresenceCacheBySd(sdId: string): Promise<CachedProfilePresence[]> {
    return this.profilePresenceRepo.getProfilePresenceCacheBySd(sdId);
  }

  async upsertProfilePresenceCache(presence: CachedProfilePresence): Promise<void> {
    return this.profilePresenceRepo.upsertProfilePresenceCache(presence);
  }

  async deleteProfilePresenceCache(profileId: string, sdId: string): Promise<void> {
    return this.profilePresenceRepo.deleteProfilePresenceCache(profileId, sdId);
  }

  async deleteProfilePresenceCacheBySd(sdId: string): Promise<void> {
    return this.profilePresenceRepo.deleteProfilePresenceCacheBySd(sdId);
  }

  // ============================================================================
  // Image Cache Operations - Delegated to ImageRepository
  // ============================================================================

  async upsertImage(image: ImageCache): Promise<void> {
    return this.imageRepo.upsertImage(image);
  }

  async getImage(imageId: EntityId): Promise<ImageCache | null> {
    return this.imageRepo.getImage(imageId);
  }

  async getImagesBySd(sdId: string): Promise<ImageCache[]> {
    return this.imageRepo.getImagesBySd(sdId);
  }

  async deleteImage(imageId: EntityId): Promise<void> {
    return this.imageRepo.deleteImage(imageId);
  }

  async imageExists(imageId: EntityId): Promise<boolean> {
    return this.imageRepo.imageExists(imageId);
  }

  async getImageStorageSize(sdId: string): Promise<number> {
    return this.imageRepo.getImageStorageSize(sdId);
  }

  async getImageCount(sdId: string): Promise<number> {
    return this.imageRepo.getImageCount(sdId);
  }

  // ============================================================================
  // Attachment Cache Operations - Delegated to AttachmentRepository
  // ============================================================================

  async upsertAttachment(attachment: AttachmentCache): Promise<void> {
    return this.attachmentRepo.upsertAttachment(attachment);
  }

  async getAttachment(attachmentId: string): Promise<AttachmentCache | null> {
    return this.attachmentRepo.getAttachment(attachmentId);
  }

  async getAttachmentsBySd(sdId: string): Promise<AttachmentCache[]> {
    return this.attachmentRepo.getAttachmentsBySd(sdId);
  }

  async getActiveAttachmentsBySd(sdId: string): Promise<AttachmentCache[]> {
    return this.attachmentRepo.getActiveAttachmentsBySd(sdId);
  }

  async getAttachmentsByItemId(itemId: string, sdId: string): Promise<AttachmentCache[]> {
    return this.attachmentRepo.getAttachmentsByItemId(itemId, sdId);
  }

  async getDeletedAttachments(sdId?: string, olderThanDays?: number): Promise<AttachmentCache[]> {
    return this.attachmentRepo.getDeletedAttachments(sdId, olderThanDays);
  }

  async markAttachmentDeleted(attachmentId: string): Promise<void> {
    return this.attachmentRepo.markAttachmentDeleted(attachmentId);
  }

  async unmarkAttachmentDeleted(attachmentId: string): Promise<void> {
    return this.attachmentRepo.unmarkAttachmentDeleted(attachmentId);
  }

  async deleteAttachment(attachmentId: string): Promise<void> {
    return this.attachmentRepo.deleteAttachment(attachmentId);
  }

  async deleteMarkedAttachments(olderThanDays: number): Promise<string[]> {
    return this.attachmentRepo.deleteMarkedAttachments(olderThanDays);
  }

  async attachmentExists(attachmentId: string): Promise<boolean> {
    return this.attachmentRepo.attachmentExists(attachmentId);
  }

  async getAttachmentStorageSize(sdId: string): Promise<number> {
    return this.attachmentRepo.getAttachmentStorageSize(sdId);
  }

  async getAttachmentCount(sdId: string): Promise<number> {
    return this.attachmentRepo.getAttachmentCount(sdId);
  }

  async browseAttachments(query: AttachmentBrowseQuery): Promise<AttachmentBrowseResult> {
    return this.attachmentRepo.browseAttachments(query);
  }

  async markAttachmentsDeleted(attachmentIds: string[]): Promise<number> {
    return this.attachmentRepo.markAttachmentsDeleted(attachmentIds);
  }

  async unmarkAttachmentsDeleted(attachmentIds: string[]): Promise<number> {
    return this.attachmentRepo.unmarkAttachmentsDeleted(attachmentIds);
  }

  async setExtractedText(attachmentId: string, text: string): Promise<void> {
    return this.attachmentRepo.setExtractedText(attachmentId, text);
  }

  async setAttachmentDois(attachmentId: string, dois: string[] | null): Promise<void> {
    return this.attachmentRepo.setAttachmentDois(attachmentId, dois);
  }

  // ============================================================================
  // Comment Thread Operations - Delegated to CommentRepository
  // ============================================================================

  async upsertCommentThread(thread: CommentThreadCache): Promise<void> {
    return this.commentRepo.upsertCommentThread(thread);
  }

  async getCommentThread(threadId: EntityId): Promise<CommentThreadCache | null> {
    return this.commentRepo.getCommentThread(threadId);
  }

  async getCommentThreadsForNote(noteId: EntityId): Promise<CommentThreadCache[]> {
    return this.commentRepo.getCommentThreadsForNote(noteId);
  }

  async deleteCommentThread(threadId: EntityId): Promise<void> {
    return this.commentRepo.deleteCommentThread(threadId);
  }

  async deleteCommentThreadsForNote(noteId: EntityId): Promise<void> {
    return this.commentRepo.deleteCommentThreadsForNote(noteId);
  }

  // ============================================================================
  // Comment Reply Operations - Delegated to CommentRepository
  // ============================================================================

  async upsertCommentReply(reply: CommentReplyCache): Promise<void> {
    return this.commentRepo.upsertCommentReply(reply);
  }

  async getCommentReply(replyId: EntityId): Promise<CommentReplyCache | null> {
    return this.commentRepo.getCommentReply(replyId);
  }

  async getRepliesForThread(threadId: EntityId): Promise<CommentReplyCache[]> {
    return this.commentRepo.getRepliesForThread(threadId);
  }

  async deleteCommentReply(replyId: EntityId): Promise<void> {
    return this.commentRepo.deleteCommentReply(replyId);
  }

  async deleteRepliesForThread(threadId: EntityId): Promise<void> {
    return this.commentRepo.deleteRepliesForThread(threadId);
  }

  // ============================================================================
  // Comment Reaction Operations - Delegated to CommentRepository
  // ============================================================================

  async upsertCommentReaction(reaction: CommentReactionCache): Promise<void> {
    return this.commentRepo.upsertCommentReaction(reaction);
  }

  async getCommentReaction(reactionId: EntityId): Promise<CommentReactionCache | null> {
    return this.commentRepo.getCommentReaction(reactionId);
  }

  async getReactionsForTarget(
    targetType: 'thread' | 'reply',
    targetId: EntityId
  ): Promise<CommentReactionCache[]> {
    return this.commentRepo.getReactionsForTarget(targetType, targetId);
  }

  async deleteCommentReaction(reactionId: EntityId): Promise<void> {
    return this.commentRepo.deleteCommentReaction(reactionId);
  }

  async deleteReactionsForTarget(
    targetType: 'thread' | 'reply',
    targetId: EntityId
  ): Promise<void> {
    return this.commentRepo.deleteReactionsForTarget(targetType, targetId);
  }

  // ============================================================================
  // Project Operations - Delegated to ProjectRepository
  // ============================================================================

  /**
   * Get projects that use a folder as their default folder
   * Used to prevent deleting folders that are project defaults
   */
  async getProjectsUsingFolderAsDefault(
    folderId: EntityId
  ): Promise<{ id: EntityId; name: string; slugPrefix: string }[]> {
    return this.projectRepo.getProjectsUsingFolderAsDefault(folderId);
  }

  /**
   * Get the project repository for direct access
   * Useful for IPC handlers that need full repository access
   */
  getProjectRepository(): ProjectRepository {
    return this.projectRepo;
  }

  /**
   * Get the note repository for direct access
   * Useful for IPC handlers that need full repository access
   */
  getNoteRepository(): NoteRepository {
    return this.noteRepo;
  }

  /**
   * Get the task repository for direct access
   * Useful for IPC handlers that need full repository access
   */
  getTaskRepository(): TaskRepository {
    return this.taskRepo;
  }

  /**
   * Get the peer pending updates repository for direct access
   * Used by history handlers to include MPC-received updates in timeline reconstruction
   */
  getPeerPendingUpdatesRepository(): PeerPendingUpdatesRepository {
    return this.peerPendingUpdatesRepo;
  }

  /**
   * Get the pending SD deletions repository for direct access
   * Used by the conversion service and its IPC handlers/UI to track and act on
   * old SD copies left behind after an encrypt/decrypt conversion.
   */
  getPendingSdDeletionsRepository(): PendingSdDeletionsRepository {
    return this.pendingSdDeletionsRepo;
  }

  /**
   * Get the notification rule repository for direct access.
   * Local-only (never synced) per-profile event-notification rules.
   */
  getNotificationRuleRepository(): NotificationRuleRepository {
    return this.notificationRuleRepo;
  }

  /**
   * Get the board repository for direct access
   * Useful for IPC handlers that need full repository access
   */
  getBoardRepository(): BoardRepository {
    return this.boardRepo;
  }

  /**
   * Get the task board position repository for direct access
   * Useful for IPC handlers that need full repository access
   */
  getTaskBoardPositionRepository(): TaskBoardPositionRepository {
    return this.taskBoardPositionRepo;
  }

  /**
   * Get the projects sync state repository for direct access
   * Used by ProjectsStorage for CRDT cache management
   */
  getProjectsSyncStateRepository(): ProjectsSyncStateRepository {
    return this.projectsSyncStateRepo;
  }

  /**
   * Get the task sync state repository for direct access
   * Used by TaskStorageManager for CRDT cache management
   */
  getTaskSyncStateRepository(): TaskSyncStateRepository {
    return this.taskSyncStateRepo;
  }

  /**
   * Get the smart folder sync state repository for direct access
   * Used by SmartFolderStorage for CRDT cache management
   */
  getSmartFolderSyncStateRepository(): SmartFolderSyncStateRepository {
    return this.smartFolderSyncStateRepo;
  }

  /**
   * Get the smart folder repository for direct access
   * Used by IPC handlers for smart folder CRUD and query operations
   */
  getSmartFolderRepository(): SmartFolderRepository {
    return this.smartFolderRepo;
  }

  /**
   * Get the reference repository for direct access
   * Used by IPC handlers and ReferenceManager for bibliographic reference CRUD
   */
  getReferenceRepository(): ReferenceRepository {
    return this.referenceRepo;
  }

  /**
   * Get the reference sync state repository for CRDT snapshot management
   */
  getReferenceSyncStateRepository(): ReferenceSyncStateRepository {
    return this.referenceSyncStateRepo;
  }

  /**
   * Get the chat channel repository for direct access
   * Used by IPC handlers and chat channel sync for channel cache CRUD.
   * Message/reply/reaction cache CRUD live in their own sibling
   * repositories (see below) - split out from a single combined
   * repository per the gh#131 code review's God Class finding.
   */
  getChatChannelRepository(): ChatChannelRepository {
    return this.chatChannelRepo;
  }

  /**
   * Get the chat message repository for direct access
   * Used by IPC handlers and chat channel sync for message cache CRUD
   */
  getChatMessageRepository(): ChatMessageRepository {
    return this.chatMessageRepo;
  }

  /**
   * Get the chat message reply repository for direct access
   * Used by IPC handlers and chat channel sync for reply cache CRUD
   */
  getChatMessageReplyRepository(): ChatMessageReplyRepository {
    return this.chatMessageReplyRepo;
  }

  /**
   * Get the chat message reaction repository for direct access
   * Used by IPC handlers and chat channel sync for reaction cache CRUD
   */
  getChatMessageReactionRepository(): ChatMessageReactionRepository {
    return this.chatMessageReactionRepo;
  }

  /**
   * Get the chat channel sync state repository for CRDT snapshot management
   */
  getChatChannelSyncStateRepository(): ChatChannelSyncStateRepository {
    return this.chatChannelSyncStateRepo;
  }

  /**
   * Get the chat message delivery cache repository for direct access
   * Used by embedded-link delivery gating evaluation (gh#131 Phase 3)
   */
  getChatMessageDeliveryCacheRepository(): ChatMessageDeliveryCacheRepository {
    return this.chatMessageDeliveryCacheRepo;
  }

  /**
   * Get the chat channel read state repository for unread-indicator
   * tracking (gh#131 unread indicators)
   */
  getChatChannelReadStateRepository(): ChatChannelReadStateRepository {
    return this.chatChannelReadStateRepo;
  }

  /**
   * Get the chat thread read state repository for the Threads nav item's
   * unread-indicator tracking (gh#131 Threads nav item)
   */
  getChatThreadReadStateRepository(): ChatThreadReadStateRepository {
    return this.chatThreadReadStateRepo;
  }

  // ===========================================================================
  // PomodoroOperations
  // ===========================================================================

  async saveSession(session: import('@notecove/shared').PomodoroSession): Promise<void> {
    return this.pomodoroRepo.saveSession(session);
  }

  async getSessions(
    sdId: string,
    limit: number
  ): Promise<import('@notecove/shared').PomodoroSession[]> {
    return this.pomodoroRepo.getSessions(sdId, limit);
  }
}
