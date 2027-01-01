/**
 * Handler Test Utilities
 *
 * Shared mock factories and test helpers for IPC handler tests.
 *
 * NOTE: jest.mock() calls must remain in individual test files due to Jest hoisting.
 * This file provides mock interfaces, factory functions, and reset helpers.
 */

import * as Y from 'yjs';
import type { CRDTManager } from '../../../crdt';
import type { Database, AppendLogManager } from '@notecove/shared';
import type { ConfigManager } from '../../../config/manager';
import type { DiagnosticsManager } from '../../../diagnostics-manager';

// =============================================================================
// Mock Interface Types
// =============================================================================

export interface MockFolderTreeDoc {
  getActiveFolders: jest.Mock;
  getVisibleFolders: jest.Mock;
  getFolder: jest.Mock;
  getRootFolders: jest.Mock;
  getChildFolders: jest.Mock;
  getSiblings: jest.Mock;
  getDescendants: jest.Mock;
  createFolder: jest.Mock;
  updateFolder: jest.Mock;
  deleteFolder: jest.Mock;
  reorderFolder: jest.Mock;
}

export interface MockNoteDoc {
  getMetadata: jest.Mock;
  getText: jest.Mock;
  getCommentThreads?: jest.Mock;
  getCommentThread?: jest.Mock;
  addCommentThread?: jest.Mock;
  updateCommentThread?: jest.Mock;
  deleteCommentThread?: jest.Mock;
  addReply?: jest.Mock;
  updateReply?: jest.Mock;
  deleteReply?: jest.Mock;
  getReplies?: jest.Mock;
  getReactions?: jest.Mock;
  addReaction?: jest.Mock;
  removeReaction?: jest.Mock;
  setMetadata?: jest.Mock;
  initializeNote?: jest.Mock;
  markDeleted?: jest.Mock;
  markRestored?: jest.Mock;
  updateMetadata?: jest.Mock;
  hasMetadata?: jest.Mock;
  doc?: any;
  content?: any;
}

export interface MockChannelDoc {
  initialize?: jest.Mock;
  updateMetadata?: jest.Mock;
  addMessage?: jest.Mock;
  getMessage?: jest.Mock;
  getMessages?: jest.Mock;
  addReply?: jest.Mock;
  getReplies?: jest.Mock;
  addReaction?: jest.Mock;
  removeReaction?: jest.Mock;
  getReactions?: jest.Mock;
  editMessage?: jest.Mock;
  deleteMessage?: jest.Mock;
  purgeChannel?: jest.Mock;
  deleteChannel?: jest.Mock;
  restoreChannel?: jest.Mock;
  getMetadata?: jest.Mock;
  doc?: Y.Doc;
}

export interface MockCRDTManager {
  loadNote: jest.Mock;
  unloadNote: jest.Mock;
  syncFromOtherInstances: jest.Mock;
  loadChannel: jest.Mock;
  unloadChannel: jest.Mock;
  getChannelDoc: jest.Mock;
  reloadChannel: jest.Mock;
  reloadNote: jest.Mock;
  applyUpdate: jest.Mock;
  waitForPendingUpdates: jest.Mock;
  loadFolderTree: jest.Mock;
  flushFolderTreeWrite: jest.Mock;
  removeFolderTree: jest.Mock;
  removeProjectsDoc: jest.Mock;
  removeSmartFolderDoc: jest.Mock;
  setActivityLogger: jest.Mock;
  recordMoveActivity: jest.Mock;
  deleteDocument: jest.Mock;
  loadDocument: jest.Mock;
  createDocument: jest.Mock;
  getNoteDoc: jest.Mock;
  getDocument: jest.Mock;
  getVectorClock: jest.Mock;
  loadProjectsDoc: jest.Mock;
  syncProjectsToCache: jest.Mock;
  persistProjectsToDisk: jest.Mock;
  loadSmartFolderDoc: jest.Mock;
  getSmartFolderDoc: jest.Mock;
  reloadSmartFolders: jest.Mock;
  syncSmartFoldersToCache: jest.Mock;
}

export interface MockDatabase {
  upsertFolder: jest.Mock;
  upsertNote: jest.Mock;
  getNote: jest.Mock;
  getNotes: jest.Mock;
  getTask: jest.Mock;
  getTaskRepository: jest.Mock;
  getNotesBySd: jest.Mock;
  getNotesByFolder: jest.Mock;
  getDeletedNotes: jest.Mock;
  getActiveNotes: jest.Mock;
  getNoteCountForFolder: jest.Mock;
  getAllNotesCount: jest.Mock;
  getDeletedNoteCount: jest.Mock;
  getAllTags: jest.Mock;
  getBacklinks: jest.Mock;
  getBacklinksEnriched: jest.Mock;
  getStorageDir: jest.Mock;
  getFolder: jest.Mock;
  getFoldersBySd: jest.Mock;
  getChildFolders: jest.Mock;
  getVisibleFoldersBySd: jest.Mock;
  getDescendants: jest.Mock;
  deleteFolder: jest.Mock;
  getTagsForNote: jest.Mock;
  getTagsForNotes: jest.Mock;
  getLinksFromNote: jest.Mock;
  getLinksToNote: jest.Mock;
  addTaskLink: jest.Mock;
  removeTaskLink: jest.Mock;
  getTaskLinksFromNote: jest.Mock;
  getNotesLinkingToTask: jest.Mock;
  removeAllTaskLinksFromNote: jest.Mock;
  addFolderLink: jest.Mock;
  removeFolderLink: jest.Mock;
  getFolderLinksFromNote: jest.Mock;
  getNotesLinkingToFolder: jest.Mock;
  removeAllFolderLinksFromNote: jest.Mock;
  getState: jest.Mock;
  setState: jest.Mock;
  createStorageDir: jest.Mock;
  getAllStorageDirs: jest.Mock;
  getActiveStorageDir: jest.Mock;
  setActiveStorageDir: jest.Mock;
  searchNotes: jest.Mock;
  deleteNote: jest.Mock;
  deleteStorageDir: jest.Mock;
  getNoteSyncState: jest.Mock;
  renameStorageDir?: jest.Mock;
  updateNote?: jest.Mock;
  autoCleanupDeletedNotes?: jest.Mock;
  upsertImage?: jest.Mock;
  getImage?: jest.Mock;
  deleteImage?: jest.Mock;
  getImagesByNote?: jest.Mock;
  imageExists?: jest.Mock;
  getImagesBySd?: jest.Mock;
  getImageStorageSize?: jest.Mock;
  getImageCount?: jest.Mock;
  getCommentThread?: jest.Mock;
  upsertCommentThread?: jest.Mock;
  deleteCommentThread?: jest.Mock;
  getCommentThreadsForNote?: jest.Mock;
  upsertCommentReply?: jest.Mock;
  deleteCommentReply?: jest.Mock;
  deleteRepliesForThread?: jest.Mock;
  upsertCommentReaction?: jest.Mock;
  deleteCommentReaction?: jest.Mock;
  deleteReactionsForTarget?: jest.Mock;
  getRepliesForThread?: jest.Mock;
  getReactionsForTarget?: jest.Mock;
  getReactionsForMessageAndReplies?: jest.Mock;
  getHeadingsForNote?: jest.Mock;
  getProfilePresenceCache?: jest.Mock;
  upsertAttachment?: jest.Mock;
  getAttachmentsByItemId?: jest.Mock;
  getAttachment?: jest.Mock;
  getDeletedAttachments?: jest.Mock;
  deleteAttachment?: jest.Mock;
  markAttachmentDeleted?: jest.Mock;
  unmarkAttachmentDeleted?: jest.Mock;
  setExtractedText?: jest.Mock;
  updateAttachmentText?: jest.Mock;
  setAttachmentDois?: jest.Mock;
  deleteNoteSyncState: jest.Mock;
  getTaskSyncStateRepository: jest.Mock;
  getProjectsUsingFolderAsDefault: jest.Mock;
  getProjectRepository: jest.Mock;
  getBoardRepository: jest.Mock;
  getSmartFolderRepository: jest.Mock;
  getPeerPendingUpdatesRepository: jest.Mock;
  getPendingSdDeletionsRepository: jest.Mock;
  getNotificationRuleRepository: jest.Mock;
  getChatChannelRepository: jest.Mock;
  getChatMessageRepository: jest.Mock;
  getChatMessageReplyRepository: jest.Mock;
  getChatMessageReactionRepository: jest.Mock;
  getChatChannelSyncStateRepository: jest.Mock;
  getChatMessageDeliveryCacheRepository: jest.Mock;
  getChatChannelReadStateRepository: jest.Mock;
  getChatThreadReadStateRepository: jest.Mock;
  saveSession?: jest.Mock;
  getSessions?: jest.Mock;
  getTotalWordCount?: jest.Mock;
  getAdapter: jest.Mock;
  adapter: {
    exec: jest.Mock;
    get: jest.Mock;
    all: jest.Mock;
    run: jest.Mock;
    initialize: jest.Mock;
    close: jest.Mock;
    beginTransaction: jest.Mock;
    commit: jest.Mock;
    rollback: jest.Mock;
  };
}

export interface MockConfigManager {
  get: jest.Mock;
  set: jest.Mock;
  getDatabasePath: jest.Mock;
  setDatabasePath: jest.Mock;
  getFeatureFlags: jest.Mock;
  getFeatureFlag: jest.Mock;
  setFeatureFlag: jest.Mock;
  setFeatureFlags: jest.Mock;
  getFileSizeSettings: jest.Mock;
  setFileSizeSettings: jest.Mock;
}

export interface MockAppendLogManager {
  getNoteVectorClock: jest.Mock;
  writeNoteSnapshot: jest.Mock;
  loadNote: jest.Mock;
  loadTask: jest.Mock;
  getSDPath: jest.Mock;
  getInstanceId: jest.Mock;
  readDiskState: jest.Mock;
}

export interface MockDiagnosticsManager {
  detectDuplicateNotes: jest.Mock;
  detectOrphanedCRDTFiles: jest.Mock;
  detectMissingCRDTFiles: jest.Mock;
  detectStaleMigrationLocks: jest.Mock;
  detectOrphanedActivityLogs: jest.Mock;
  removeStaleMigrationLock: jest.Mock;
  cleanupOrphanedActivityLog: jest.Mock;
  importOrphanedCRDT: jest.Mock;
  deleteMissingCRDTEntry: jest.Mock;
  deleteDuplicateNote: jest.Mock;
}

// =============================================================================
// Mock Factory Functions
// =============================================================================

/**
 * Create a mock FolderTreeDoc
 */
export function createMockFolderTree(): MockFolderTreeDoc {
  return {
    getActiveFolders: jest.fn(),
    getVisibleFolders: jest.fn(),
    getFolder: jest.fn(),
    getRootFolders: jest.fn(),
    getChildFolders: jest.fn(),
    getSiblings: jest.fn(),
    getDescendants: jest.fn().mockReturnValue([]),
    createFolder: jest.fn(),
    updateFolder: jest.fn(),
    deleteFolder: jest.fn(),
    reorderFolder: jest.fn(),
  };
}

/**
 * Create a mock NoteDoc
 */
export function createMockNoteDoc(overrides?: Partial<MockNoteDoc>): MockNoteDoc {
  // Create a mock XmlFragment for content
  const mockContent = {
    length: 0,
    get: jest.fn(),
    toArray: jest.fn().mockReturnValue([]),
  } as any;

  return {
    getMetadata: jest.fn().mockReturnValue(null),
    getText: jest.fn().mockReturnValue({ toJSON: () => 'Content' }),
    getCommentThreads: jest.fn().mockReturnValue([]),
    getCommentThread: jest.fn().mockReturnValue(null),
    addCommentThread: jest.fn().mockReturnValue('mock-thread-id'),
    updateCommentThread: jest.fn(),
    deleteCommentThread: jest.fn(),
    addReply: jest.fn().mockReturnValue('mock-reply-id'),
    updateReply: jest.fn(),
    deleteReply: jest.fn().mockReturnValue([]),
    getReplies: jest.fn().mockReturnValue([]),
    getReactions: jest.fn().mockReturnValue([]),
    addReaction: jest.fn().mockReturnValue('mock-reaction-id'),
    removeReaction: jest.fn(),
    setMetadata: jest.fn(),
    markDeleted: jest.fn(),
    markRestored: jest.fn(),
    updateMetadata: jest.fn(),
    initializeNote: jest.fn(),
    hasMetadata: jest.fn().mockReturnValue(true), // Default to true (metadata exists)
    // A real (empty) Y.Doc, not a plain mock, so the stale-doc guard (gh#92;
    // resolveLiveDocForEdit) can run real Yjs snapshot comparisons against
    // it. Paired with readDiskState's empty-disk default, this always
    // resolves as "fresh" and no-ops for tests that don't care about
    // staleness.
    doc: new Y.Doc(),
    content: mockContent,
    ...overrides,
  };
}

/**
 * Create a mock ChannelDoc
 */
export function createMockChannelDoc(overrides?: Partial<MockChannelDoc>): MockChannelDoc {
  return {
    initialize: jest.fn(),
    updateMetadata: jest.fn(),
    addMessage: jest.fn().mockReturnValue('mock-message-id'),
    getMessage: jest.fn().mockReturnValue(null),
    getMessages: jest.fn().mockReturnValue([]),
    addReply: jest.fn().mockReturnValue('mock-reply-id'),
    getReplies: jest.fn().mockReturnValue([]),
    addReaction: jest.fn().mockReturnValue('mock-reaction-id'),
    removeReaction: jest.fn(),
    getReactions: jest.fn().mockReturnValue([]),
    editMessage: jest.fn(),
    deleteMessage: jest.fn(),
    purgeChannel: jest.fn(),
    deleteChannel: jest.fn(),
    restoreChannel: jest.fn(),
    getMetadata: jest.fn().mockReturnValue({ participants: [] }),
    // A real (empty) Y.Doc, not a plain mock, so the stale-doc guard
    // (gh#92; resolveLiveDocForEdit) can run real Yjs snapshot comparisons
    // against it. Paired with readDiskState's empty-disk default, this
    // always resolves as "fresh" and no-ops for tests that don't care
    // about staleness.
    doc: new Y.Doc(),
    ...overrides,
  };
}

/**
 * Create a mock CRDTManager
 */
export function createMockCRDTManager(mockFolderTree?: MockFolderTreeDoc): MockCRDTManager {
  const folderTree = mockFolderTree ?? createMockFolderTree();

  // Create a mock Y.Doc with necessary methods
  const createMockYDoc = () => {
    const mockXmlFragment = {
      length: 0,
      get: jest.fn(),
      insert: jest.fn(),
      toArray: jest.fn().mockReturnValue([]),
    };

    return {
      getText: () => ({ toJSON: () => 'Content' }),
      getXmlFragment: jest.fn().mockReturnValue(mockXmlFragment),
      transact: jest.fn((fn: () => void) => fn()),
    };
  };

  return {
    loadNote: jest.fn().mockImplementation(() => Promise.resolve(new Y.Doc())),
    unloadNote: jest.fn(),
    syncFromOtherInstances: jest.fn().mockResolvedValue(undefined),
    loadChannel: jest.fn().mockImplementation(() => Promise.resolve(new Y.Doc())),
    unloadChannel: jest.fn().mockResolvedValue(undefined),
    getChannelDoc: jest.fn().mockReturnValue(undefined),
    reloadChannel: jest.fn().mockResolvedValue(undefined),
    reloadNote: jest.fn().mockResolvedValue(undefined),
    applyUpdate: jest.fn(),
    waitForPendingUpdates: jest.fn().mockResolvedValue(undefined),
    loadFolderTree: jest.fn().mockResolvedValue(folderTree),
    flushFolderTreeWrite: jest.fn().mockResolvedValue(undefined),
    removeFolderTree: jest.fn(),
    removeProjectsDoc: jest.fn(),
    removeSmartFolderDoc: jest.fn(),
    setActivityLogger: jest.fn(),
    recordMoveActivity: jest.fn().mockResolvedValue(undefined),
    deleteDocument: jest.fn().mockResolvedValue(undefined),
    loadDocument: jest.fn().mockResolvedValue({}),
    createDocument: jest.fn().mockResolvedValue('new-note-id'),
    getNoteDoc: jest.fn().mockReturnValue(createMockNoteDoc()),
    getDocument: jest.fn().mockReturnValue(createMockYDoc()),
    getVectorClock: jest.fn().mockReturnValue({}),
    loadProjectsDoc: jest.fn().mockResolvedValue({
      doc: new Y.Doc(),
      createProject: jest.fn().mockReturnValue({
        id: 'new-project-id',
        sdId: 'test-sd-id',
        name: 'New Project',
        slugPrefix: 'NP',
        deleted: false,
        purged: false,
        created: Date.now(),
        modified: Date.now(),
        order: 0,
      }),
      extractAllProjects: jest.fn().mockReturnValue([]),
      reorderProjects: jest.fn(),
      addState: jest.fn(),
      updateState: jest.fn(),
      removeState: jest.fn(),
      extractStates: jest.fn().mockReturnValue([]),
      addType: jest.fn(),
      updateType: jest.fn(),
      removeType: jest.fn(),
      extractTypes: jest.fn().mockReturnValue([]),
      addBoard: jest.fn(),
      updateBoard: jest.fn(),
      removeBoard: jest.fn(),
      extractBoards: jest.fn().mockReturnValue([]),
      setFieldVisibility: jest.fn(),
      extractFieldVisibility: jest.fn().mockReturnValue({
        slug: true,
        typeBadge: true,
        tags: true,
        folderPath: true,
        priority: true,
        modifiedTime: true,
        relationships: true,
        discussion: true,
      }),
    }),
    syncProjectsToCache: jest.fn().mockResolvedValue(undefined),
    persistProjectsToDisk: jest.fn().mockResolvedValue(undefined),
    loadSmartFolderDoc: jest.fn().mockResolvedValue({
      createFolder: jest.fn(),
      updateFolder: jest.fn(),
      deleteFolder: jest.fn(),
      getFolder: jest.fn(),
      getAllFolders: jest.fn().mockReturnValue([]),
      updateItemPosition: jest.fn(),
      getItemPositions: jest.fn().mockReturnValue({}),
      destroy: jest.fn(),
      doc: {},
    }),
    getSmartFolderDoc: jest.fn().mockReturnValue(undefined),
    reloadSmartFolders: jest.fn().mockResolvedValue(undefined),
    syncSmartFoldersToCache: jest.fn().mockResolvedValue(undefined),
  };
}

/**
 * Create a mock Database
 */
export function createMockDatabase(): MockDatabase {
  const deliveredMessageIds = new Set<string>();
  const readStates = new Map<
    string,
    { lastReadCreated: number; lastReadMessageId: string | null }
  >();
  const threadReadStates = new Map<
    string,
    { lastReadCreated: number; lastReadReplyId: string | null }
  >();
  const chatChannelRepoMock = {
    getChannel: jest.fn().mockResolvedValue(null),
    getChannelsForSD: jest.fn().mockResolvedValue([]),
    getDeletedChannels: jest.fn().mockResolvedValue([]),
    upsertChannel: jest.fn().mockResolvedValue(undefined),
    deleteChannel: jest.fn().mockResolvedValue(undefined),
    deleteReactionsForChannel: jest.fn().mockResolvedValue(undefined),
    upsertMessage: jest.fn().mockResolvedValue(undefined),
    getMessage: jest.fn().mockResolvedValue(null),
    getMessagesForChannel: jest.fn().mockResolvedValue([]),
    getLatestMessageForChannel: jest.fn().mockResolvedValue(null),
    getLatestMessageTimestamps: jest.fn().mockResolvedValue(new Map()),
    upsertReply: jest.fn().mockResolvedValue(undefined),
    getRepliesForMessage: jest.fn().mockResolvedValue([]),
    upsertReaction: jest.fn().mockResolvedValue(undefined),
    deleteReaction: jest.fn().mockResolvedValue(undefined),
    getReactionsForTarget: jest.fn().mockResolvedValue([]),
    getReactionsForMessageAndReplies: jest.fn().mockResolvedValue([]),
    getThreadRootMessagesForProfile: jest.fn().mockResolvedValue([]),
  };
  const adapter = {
    exec: jest.fn().mockResolvedValue(undefined),
    get: jest.fn().mockResolvedValue(null),
    all: jest.fn().mockResolvedValue([]),
    run: jest.fn().mockResolvedValue({ changes: 0 }),
    initialize: jest.fn().mockResolvedValue(undefined),
    close: jest.fn().mockResolvedValue(undefined),
    beginTransaction: jest.fn().mockResolvedValue(undefined),
    commit: jest.fn().mockResolvedValue(undefined),
    rollback: jest.fn().mockResolvedValue(undefined),
  };

  return {
    upsertFolder: jest.fn().mockResolvedValue(undefined),
    upsertNote: jest.fn().mockResolvedValue(undefined),
    getNote: jest.fn(),
    getNotes: jest.fn().mockResolvedValue([]),
    getTask: jest.fn().mockResolvedValue(null),
    getTaskRepository: jest.fn().mockReturnValue({
      getTask: jest.fn().mockResolvedValue(null),
      getTasks: jest.fn().mockResolvedValue([]),
      getDeletedTasks: jest.fn().mockResolvedValue([]),
      moveTaskToProject: jest.fn().mockResolvedValue({ task: null, affectedChildIds: [] }),
      getBlockedByTasks: jest.fn().mockResolvedValue([]),
    }),
    getNotesBySd: jest.fn().mockResolvedValue([]),
    getNotesByFolder: jest.fn().mockResolvedValue([]),
    getDeletedNotes: jest.fn().mockResolvedValue([]),
    getActiveNotes: jest.fn().mockResolvedValue([]),
    getNoteCountForFolder: jest.fn().mockResolvedValue(0),
    getAllNotesCount: jest.fn().mockResolvedValue(0),
    getDeletedNoteCount: jest.fn().mockResolvedValue(0),
    getAllTags: jest.fn().mockResolvedValue([]),
    getBacklinks: jest.fn().mockResolvedValue([]),
    getBacklinksEnriched: jest.fn().mockResolvedValue([]),
    getStorageDir: jest.fn(),
    getFolder: jest.fn(),
    getFoldersBySd: jest.fn().mockResolvedValue([]),
    getChildFolders: jest.fn().mockResolvedValue([]),
    getVisibleFoldersBySd: jest.fn().mockResolvedValue([]),
    getDescendants: jest.fn().mockResolvedValue([]),
    deleteFolder: jest.fn().mockResolvedValue(undefined),
    getTagsForNote: jest.fn().mockResolvedValue([]),
    getTagsForNotes: jest.fn().mockResolvedValue({}),
    getLinksFromNote: jest.fn().mockResolvedValue([]),
    getLinksToNote: jest.fn().mockResolvedValue([]),
    addTaskLink: jest.fn().mockResolvedValue(true),
    removeTaskLink: jest.fn().mockResolvedValue(undefined),
    getTaskLinksFromNote: jest.fn().mockResolvedValue([]),
    getNotesLinkingToTask: jest.fn().mockResolvedValue([]),
    removeAllTaskLinksFromNote: jest.fn().mockResolvedValue(undefined),
    addFolderLink: jest.fn().mockResolvedValue(true),
    removeFolderLink: jest.fn().mockResolvedValue(undefined),
    getFolderLinksFromNote: jest.fn().mockResolvedValue([]),
    getNotesLinkingToFolder: jest.fn().mockResolvedValue([]),
    removeAllFolderLinksFromNote: jest.fn().mockResolvedValue(undefined),
    getState: jest.fn(),
    setState: jest.fn().mockResolvedValue(undefined),
    createStorageDir: jest.fn(),
    getAllStorageDirs: jest.fn().mockResolvedValue([]),
    getActiveStorageDir: jest.fn(),
    setActiveStorageDir: jest.fn(),
    searchNotes: jest.fn().mockResolvedValue([]),
    deleteNote: jest.fn().mockResolvedValue(undefined),
    deleteStorageDir: jest.fn().mockResolvedValue(undefined),
    getNoteSyncState: jest.fn().mockResolvedValue(null),
    renameStorageDir: jest.fn().mockResolvedValue(undefined),
    updateNote: jest.fn().mockResolvedValue(undefined),
    autoCleanupDeletedNotes: jest.fn().mockResolvedValue([]),
    upsertImage: jest.fn().mockResolvedValue(undefined),
    getImage: jest.fn(),
    deleteImage: jest.fn().mockResolvedValue(undefined),
    getImagesByNote: jest.fn().mockResolvedValue([]),
    imageExists: jest.fn().mockResolvedValue(false),
    getImagesBySd: jest.fn().mockResolvedValue([]),
    getImageStorageSize: jest.fn().mockResolvedValue(0),
    getImageCount: jest.fn().mockResolvedValue(0),
    getCommentThread: jest.fn(),
    upsertCommentThread: jest.fn().mockResolvedValue(undefined),
    deleteCommentThread: jest.fn().mockResolvedValue(undefined),
    getCommentThreadsForNote: jest.fn().mockResolvedValue([]),
    upsertCommentReply: jest.fn().mockResolvedValue(undefined),
    deleteCommentReply: jest.fn().mockResolvedValue(undefined),
    deleteRepliesForThread: jest.fn().mockResolvedValue(undefined),
    upsertCommentReaction: jest.fn().mockResolvedValue(undefined),
    deleteCommentReaction: jest.fn().mockResolvedValue(undefined),
    deleteReactionsForTarget: jest.fn().mockResolvedValue(undefined),
    getRepliesForThread: jest.fn().mockResolvedValue([]),
    getReactionsForTarget: jest.fn().mockResolvedValue([]),
    getReactionsForMessageAndReplies: jest.fn().mockResolvedValue([]),
    getHeadingsForNote: jest.fn().mockResolvedValue([]),
    getProfilePresenceCache: jest.fn().mockResolvedValue([]),
    upsertAttachment: jest.fn().mockResolvedValue(undefined),
    getAttachmentsByItemId: jest.fn().mockResolvedValue([]),
    getAttachment: jest.fn().mockResolvedValue(null),
    getDeletedAttachments: jest.fn().mockResolvedValue([]),
    deleteAttachment: jest.fn().mockResolvedValue(undefined),
    markAttachmentDeleted: jest.fn().mockResolvedValue(undefined),
    unmarkAttachmentDeleted: jest.fn().mockResolvedValue(undefined),
    setExtractedText: jest.fn().mockResolvedValue(undefined),
    updateAttachmentText: jest.fn().mockResolvedValue(undefined),
    setAttachmentDois: jest.fn().mockResolvedValue(undefined),
    deleteNoteSyncState: jest.fn().mockResolvedValue(undefined),
    getTaskSyncStateRepository: jest.fn().mockReturnValue({
      deleteTaskSyncState: jest.fn().mockResolvedValue(undefined),
    }),
    getChatChannelSyncStateRepository: jest.fn().mockReturnValue({
      deleteChatChannelSyncState: jest.fn().mockResolvedValue(undefined),
    }),
    getProjectsUsingFolderAsDefault: jest.fn().mockResolvedValue([]),
    getProjectRepository: jest.fn().mockReturnValue({
      getProject: jest.fn().mockResolvedValue({ id: 'test-project-id', sdId: 'test-sd-id' }),
      listProjects: jest.fn().mockResolvedValue([]),
      getStates: jest.fn().mockResolvedValue([]),
      getTypes: jest.fn().mockResolvedValue([]),
      syncStatesFromCrdt: jest.fn().mockResolvedValue(undefined),
      syncTypesFromCrdt: jest.fn().mockResolvedValue(undefined),
      isSlugPrefixAvailable: jest.fn().mockResolvedValue(true),
    }),
    getBoardRepository: jest.fn().mockReturnValue({
      getBoards: jest.fn().mockResolvedValue([]),
      getBoard: jest.fn().mockResolvedValue(null),
      syncBoardsFromCrdt: jest.fn().mockResolvedValue(undefined),
    }),
    getSmartFolderRepository: jest.fn().mockReturnValue({
      getSmartFolder: jest.fn().mockResolvedValue(null),
      getSmartFoldersBySd: jest.fn().mockResolvedValue([]),
      upsertSmartFolder: jest.fn().mockResolvedValue(undefined),
      deleteSmartFolder: jest.fn().mockResolvedValue(undefined),
      executeQuery: jest.fn().mockResolvedValue([]),
      getQueryCount: jest.fn().mockResolvedValue(0),
      upsertItemPosition: jest.fn().mockResolvedValue(undefined),
      deleteItemPosition: jest.fn().mockResolvedValue(undefined),
      deleteAllItemPositions: jest.fn().mockResolvedValue(undefined),
      getItemPositions: jest.fn().mockResolvedValue([]),
      syncFromCRDT: jest.fn().mockResolvedValue(undefined),
    }),
    getPeerPendingUpdatesRepository: jest.fn().mockReturnValue({
      getByItem: jest.fn().mockResolvedValue([]),
      insert: jest.fn().mockResolvedValue(undefined),
      deleteUpToSequence: jest.fn().mockResolvedValue(undefined),
    }),
    getPendingSdDeletionsRepository: jest.fn().mockReturnValue({
      record: jest.fn().mockResolvedValue(undefined),
      findBySdId: jest.fn().mockResolvedValue(null),
      listAll: jest.fn().mockResolvedValue([]),
      remove: jest.fn().mockResolvedValue(undefined),
    }),
    getNotificationRuleRepository: jest.fn().mockReturnValue({
      create: jest.fn().mockResolvedValue(undefined),
      listByProject: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue(undefined),
      setEnabled: jest.fn().mockResolvedValue(undefined),
      remove: jest.fn().mockResolvedValue(undefined),
    }),
    getAdapter: jest.fn().mockReturnValue(adapter),
    adapter,
    saveSession: jest.fn().mockResolvedValue(undefined),
    getSessions: jest.fn().mockResolvedValue([]),
    // A single combined mock object backs all 4 split repository getters
    // (getChatChannelRepository/getChatMessageRepository/
    // getChatMessageReplyRepository/getChatMessageReactionRepository):
    // production code now calls the entity-specific getter for each method,
    // but these handler tests only care that calls reach a configured mock,
    // not that the 4 repo classes are independently doubled.
    getChatChannelRepository: jest.fn().mockReturnValue(chatChannelRepoMock),
    getChatMessageRepository: jest.fn().mockReturnValue(chatChannelRepoMock),
    getChatMessageReplyRepository: jest.fn().mockReturnValue(chatChannelRepoMock),
    getChatMessageReactionRepository: jest.fn().mockReturnValue(chatChannelRepoMock),
    getChatChannelReadStateRepository: jest.fn().mockReturnValue({
      // Stateful, mirroring the delivery-cache mock below: markRead then
      // getReadState must observe the mark within the same test (gh#131
      // unread indicators).
      getReadState: jest.fn((channelId: string) =>
        Promise.resolve(
          readStates.get(channelId) ?? { lastReadCreated: 0, lastReadMessageId: null }
        )
      ),
      getAllReadStates: jest.fn(() => Promise.resolve(new Map(readStates))),
      markRead: jest.fn(
        (channelId: string, lastReadCreated: number, lastReadMessageId: string | null) => {
          readStates.set(channelId, { lastReadCreated, lastReadMessageId });
          return Promise.resolve(undefined);
        }
      ),
    }),
    getChatThreadReadStateRepository: jest.fn().mockReturnValue({
      // Stateful, mirroring the channel read-state mock above: markRead
      // then getReadState must observe the mark within the same test
      // (gh#131 Threads nav item).
      getReadState: jest.fn((messageId: string) =>
        Promise.resolve(
          threadReadStates.get(messageId) ?? { lastReadCreated: 0, lastReadReplyId: null }
        )
      ),
      markRead: jest.fn(
        (messageId: string, lastReadCreated: number, lastReadReplyId: string | null) => {
          threadReadStates.set(messageId, { lastReadCreated, lastReadReplyId });
          return Promise.resolve(undefined);
        }
      ),
    }),
    getChatMessageDeliveryCacheRepository: jest.fn().mockReturnValue({
      // Stateful (not a dumb stub): resolveMessageDeliveryStatus marks a
      // message delivered and then, in the same request, immediately
      // re-checks isDelivered - a mock that doesn't remember the mark would
      // make that gating path untestable.
      isDelivered: jest.fn((messageId: string) =>
        Promise.resolve(deliveredMessageIds.has(messageId))
      ),
      markDelivered: jest.fn((messageId: string) => {
        deliveredMessageIds.add(messageId);
        return Promise.resolve(undefined);
      }),
    }),
  };
}

/**
 * Create a mock ConfigManager
 */
export function createMockConfigManager(): MockConfigManager {
  return {
    get: jest.fn().mockResolvedValue(undefined),
    set: jest.fn().mockResolvedValue(undefined),
    getDatabasePath: jest.fn().mockResolvedValue('/test/path/notecove.db'),
    setDatabasePath: jest.fn().mockResolvedValue(undefined),
    getFeatureFlags: jest.fn().mockResolvedValue({}),
    getFeatureFlag: jest.fn().mockResolvedValue(false),
    setFeatureFlag: jest.fn().mockResolvedValue(undefined),
    setFeatureFlags: jest.fn().mockResolvedValue(undefined),
    getFileSizeSettings: jest.fn().mockResolvedValue({ warnMB: 50, maxMB: 500 }),
    setFileSizeSettings: jest.fn().mockResolvedValue(undefined),
  };
}

/**
 * Create a mock AppendLogManager
 */
export function createMockAppendLogManager(): MockAppendLogManager {
  return {
    getNoteVectorClock: jest.fn(),
    writeNoteSnapshot: jest.fn(),
    loadNote: jest.fn(),
    loadTask: jest.fn(),
    getSDPath: jest.fn().mockReturnValue('/mock/sd/path'),
    getInstanceId: jest.fn().mockReturnValue('mock-instance-id'),
    // Defaults to an empty disk doc, so the stale-doc guard (gh#92;
    // resolveLiveDocForEdit) always finds the live doc "fresh" (nothing on
    // disk that the live doc lacks) and no-ops, matching pre-guard handler
    // test expectations. Tests that specifically exercise staleness override
    // this.
    readDiskState: jest.fn().mockImplementation(() => Promise.resolve(new Y.Doc())),
  };
}

/**
 * Create a mock DiagnosticsManager
 */
export function createMockDiagnosticsManager(): MockDiagnosticsManager {
  return {
    detectDuplicateNotes: jest.fn().mockResolvedValue([]),
    detectOrphanedCRDTFiles: jest.fn().mockResolvedValue([]),
    detectMissingCRDTFiles: jest.fn().mockResolvedValue([]),
    detectStaleMigrationLocks: jest.fn().mockResolvedValue([]),
    detectOrphanedActivityLogs: jest.fn().mockResolvedValue([]),
    removeStaleMigrationLock: jest.fn().mockResolvedValue({ success: true }),
    cleanupOrphanedActivityLog: jest.fn().mockResolvedValue({ success: true }),
    importOrphanedCRDT: jest.fn().mockResolvedValue({ success: true }),
    deleteMissingCRDTEntry: jest.fn().mockResolvedValue({ success: true }),
    deleteDuplicateNote: jest.fn().mockResolvedValue({ success: true }),
  };
}

// =============================================================================
// All Mocks Factory
// =============================================================================

export interface AllMocks {
  folderTree: MockFolderTreeDoc;
  crdtManager: MockCRDTManager;
  database: MockDatabase;
  configManager: MockConfigManager;
  appendLogManager: MockAppendLogManager;
  diagnosticsManager: MockDiagnosticsManager;
  getDeletionLogger: jest.Mock;
  broadcastToAll: jest.Mock;
}

/**
 * Create all mocks at once for convenience
 */
export function createAllMocks(): AllMocks {
  const folderTree = createMockFolderTree();
  const crdtManager = createMockCRDTManager(folderTree);
  const database = createMockDatabase();
  const configManager = createMockConfigManager();
  const appendLogManager = createMockAppendLogManager();
  const diagnosticsManager = createMockDiagnosticsManager();

  // Create mock deletion logger that's returned for any SD
  const mockDeletionLogger = {
    recordDeletion: jest.fn().mockResolvedValue(undefined),
    recordDeletionWithVectorClock: jest.fn().mockResolvedValue(undefined),
  };

  const getDeletionLogger = jest.fn().mockReturnValue(mockDeletionLogger);
  const broadcastToAll = jest.fn();

  return {
    folderTree,
    crdtManager,
    database,
    configManager,
    appendLogManager,
    diagnosticsManager,
    getDeletionLogger,
    broadcastToAll,
  };
}

// =============================================================================
// Type Casting Helpers
// =============================================================================

/**
 * Cast mocks to their real types for handler instantiation
 */
export function castMocksToReal(mocks: AllMocks): {
  crdtManager: CRDTManager;
  database: Database;
  configManager: ConfigManager;
  appendLogManager: AppendLogManager;
  diagnosticsManager: DiagnosticsManager;
} {
  return {
    crdtManager: mocks.crdtManager as unknown as CRDTManager,
    database: mocks.database as unknown as Database,
    configManager: mocks.configManager as unknown as ConfigManager,
    appendLogManager: mocks.appendLogManager as unknown as AppendLogManager,
    diagnosticsManager: mocks.diagnosticsManager as unknown as DiagnosticsManager,
  };
}

/**
 * Build a HandlerDependencies object from castMocksToReal output.
 * Accepts optional overrides for callback fields (e.g. getDeletionLogger, onStorageDirDeleted).
 */
export function buildHandlerDeps(
  realMocks: ReturnType<typeof castMocksToReal>,
  overrides?: Record<string, unknown>
): import('../../handlers/types').HandlerDependencies {
  return {
    crdtManager: realMocks.crdtManager,
    database: realMocks.database,
    configManager: realMocks.configManager,
    storageManager: realMocks.appendLogManager,
    diagnosticsManager: realMocks.diagnosticsManager,
    logger: {
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      setLevel: jest.fn(),
      getLevel: jest.fn().mockReturnValue('info'),
    },
    profileId: 'test-profile-id',
    ...overrides,
  } as import('../../handlers/types').HandlerDependencies;
}

// =============================================================================
// Node FS Mock Helpers
// =============================================================================

/**
 * Interface for the in-memory node-fs-adapter mock's test-only methods.
 * Avoids `as unknown as { __clearFileStore?: () => void }` casts in test files.
 */
export interface MockNodeFs {
  __clearFileStore?: () => void;
  __getFileStore?: () => Map<string, Uint8Array>;
}

/**
 * Clear the in-memory file store of the mocked node-fs-adapter.
 * Call this in beforeEach/afterEach to reset filesystem state.
 */
export async function clearMockNodeFs(): Promise<void> {
  const nodeFs = (await import('../../../storage/node-fs-adapter')) as unknown as MockNodeFs;
  if (typeof nodeFs.__clearFileStore === 'function') {
    nodeFs.__clearFileStore();
  }
}

/**
 * Get the in-memory file store from the mocked node-fs-adapter.
 * Useful for asserting file contents written during tests.
 */
export async function getMockNodeFsStore(): Promise<Map<string, Uint8Array>> {
  const nodeFs = (await import('../../../storage/node-fs-adapter')) as unknown as MockNodeFs;
  if (typeof nodeFs.__getFileStore === 'function') {
    return nodeFs.__getFileStore();
  }
  return new Map();
}

// =============================================================================
// Test Event Helpers
// =============================================================================

/**
 * Create a mock IpcMainInvokeEvent
 */
export function createMockEvent(windowId = 1): any {
  return {
    sender: {
      id: windowId,
      send: jest.fn(),
      isDestroyed: jest.fn().mockReturnValue(false),
    },
    frameId: 1,
    processId: 1,
  };
}

// =============================================================================
// IPC Handler Registry for Testing
// =============================================================================

/**
 * Registry that captures handlers registered via ipcMain.handle()
 * This allows tests to invoke handlers by channel name instead of calling
 * private methods on the IPCHandlers class.
 */
const handlerRegistry = new Map<string, (...args: unknown[]) => unknown>();

/**
 * Get the handler registry (for direct access if needed)
 */
export function getHandlerRegistry(): Map<string, (...args: unknown[]) => unknown> {
  return handlerRegistry;
}

/**
 * Clear all registered handlers (call in afterEach)
 */
export function clearHandlerRegistry(): void {
  handlerRegistry.clear();
}

/**
 * Invoke a registered handler by channel name
 * @param channel The IPC channel name (e.g., 'sd:list', 'folder:create')
 * @param args Arguments to pass to the handler (first arg is always the event)
 * @returns The handler's return value
 * @throws Error if handler is not registered
 */
export async function invokeHandler<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  const handler = handlerRegistry.get(channel);
  if (!handler) {
    throw new Error(
      `Handler for channel "${channel}" not registered. ` +
        `Available channels: ${Array.from(handlerRegistry.keys()).join(', ')}`
    );
  }
  return (await handler(...args)) as T;
}

/**
 * Check if a handler is registered for a channel
 */
export function hasHandler(channel: string): boolean {
  return handlerRegistry.has(channel);
}

/**
 * Get all registered channel names
 */
export function getRegisteredChannels(): string[] {
  return Array.from(handlerRegistry.keys());
}

/**
 * Create a mock ipcMain that captures handler registrations.
 * Call this to get the mock object for jest.mock('electron', ...).
 *
 * Usage in test file:
 * ```
 * jest.mock('electron', () => ({
 *   ipcMain: createMockIpcMain(),
 *   BrowserWindow: { getAllWindows: jest.fn(() => []) },
 *   app: { getPath: jest.fn(() => '/mock/path') },
 * }));
 * ```
 */
export function createMockIpcMain(): {
  handle: jest.Mock;
  removeHandler: jest.Mock;
  on: jest.Mock;
  removeAllListeners: jest.Mock;
} {
  return {
    handle: jest.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      handlerRegistry.set(channel, handler);
    }),
    removeHandler: jest.fn((channel: string) => {
      handlerRegistry.delete(channel);
    }),
    on: jest.fn(),
    removeAllListeners: jest.fn(),
  };
}

// =============================================================================
// Reset Helpers
// =============================================================================

/**
 * EntityId counter for deterministic IDs in tests
 */
let uuidCounter = 0;

/**
 * Reset the EntityId counter (call in beforeEach)
 */
export function resetUuidCounter(): void {
  uuidCounter = 0;
}

/**
 * Get the current EntityId counter value
 */
export function getUuidCounter(): number {
  return uuidCounter;
}

/**
 * Increment and return a deterministic EntityId (full 36-char format)
 */
export function nextUuid(): string {
  uuidCounter++;
  return `${uuidCounter.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
}

/**
 * Increment and return a deterministic compact ID (22-char base64url format)
 * Uses a predictable pattern for testing
 */
export function nextCompactId(): string {
  uuidCounter++;
  // Pad with 'A' to get 22 chars, prefix with counter
  const base = uuidCounter.toString(36).toUpperCase();
  return base.padStart(22, 'A');
}
