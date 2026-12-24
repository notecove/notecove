/**
 * iOS Bridge
 *
 * Main entry point for the iOS bridge module.
 * Composes all operations into a single bridge object exposed to Swift via JavaScriptCore.
 */

// Re-export types for consumers
export type {
  FolderInfo,
  NoteInfo,
  TaskInfo,
  ProjectsInfo,
  SmartFolderInfo,
  ImageReference,
  VectorClock,
  SerializedCommentThread,
  SerializedCommentReply,
  SerializedCommentReaction,
} from './types.js';

// Import operations
import * as noteOperations from './note-operations.js';
import * as folderOperations from './folder-operations.js';
import * as projectOperations from './project-operations.js';
import * as taskOperations from './task-operations.js';
import * as commentOperations from './comment-operations.js';
import * as activityOperations from './activity-operations.js';
import * as snapshotOperations from './snapshot-operations.js';
import * as utilityOperations from './utility-operations.js';
import * as zstdOperations from './zstd-operations.js';
import * as pollingOperations from './polling-operations.js';
import * as logFormatOperations from './log-format-operations.js';
import * as smartFolderOperations from './smart-folder-operations.js';
import * as markdownBridgeOperations from './markdown-bridge-operations.js';
import * as plaintextBridgeOperations from './plaintext-bridge-operations.js';

// Import state for internal access
import {
  openNotes,
  openFolderTrees,
  openProjectsDocs,
  openSmartFolderDocs,
  noteVectorClocks,
  activityWatermarks,
} from './state.js';

/**
 * The main bridge object exposed to Swift via JavaScriptCore.
 */
const bridge = {
  // ==================== Markdown Bridge Operations ====================
  replaceNoteContentWithMarkdown: markdownBridgeOperations.replaceNoteContentWithMarkdown,
  appendMarkdownToNote: markdownBridgeOperations.appendMarkdownToNote,
  getNoteContentAsMarkdown: markdownBridgeOperations.getNoteContentAsMarkdown,

  // ==================== Plain-text Bridge Operations ====================
  replaceNoteContentWithText: plaintextBridgeOperations.replaceNoteContentWithText,
  appendTextToNote: plaintextBridgeOperations.appendTextToNote,

  // ==================== Note Operations ====================
  createNote: noteOperations.createNote,
  initializeNote: noteOperations.initializeNote,
  applyUpdate: noteOperations.applyUpdate,
  applyLogFile: noteOperations.applyLogFile,
  applyLogFileWithTracking: noteOperations.applyLogFileWithTracking,
  applyMultipleLogFiles: noteOperations.applyMultipleLogFiles,
  getDocumentState: noteOperations.getDocumentState,
  getNoteStateVector: noteOperations.getNoteStateVector,
  getMissingNoteUpdates: noteOperations.getMissingNoteUpdates,
  extractTitle: noteOperations.extractTitle,
  extractContent: noteOperations.extractContent,
  extractContentAsHTML: noteOperations.extractContentAsHTML,
  insertParagraph: noteOperations.insertParagraph,
  extractNoteMetadata: noteOperations.extractNoteMetadata,
  extractHeadings: noteOperations.extractHeadings,
  extractImageReferences: noteOperations.extractImageReferences,
  closeNote: noteOperations.closeNote,
  isNoteOpen: noteOperations.isNoteOpen,
  getVectorClock: noteOperations.getVectorClock,
  moveNoteToFolder: noteOperations.moveNoteToFolder,
  setPinned: noteOperations.setPinned,
  markNoteDeleted: noteOperations.markNoteDeleted,
  markNoteRestored: noteOperations.markNoteRestored,
  loadNoteFromCache: noteOperations.loadNoteFromCache,
  shouldApplyLogFile: noteOperations.shouldApplyLogFile,

  // ==================== Folder Operations ====================
  createFolderTree: folderOperations.createFolderTree,
  loadFolderTree: folderOperations.loadFolderTree,
  applyFolderTreeUpdate: folderOperations.applyFolderTreeUpdate,
  applyFolderTreeLogFile: folderOperations.applyFolderTreeLogFile,
  getFolderTreeState: folderOperations.getFolderTreeState,
  closeFolderTree: folderOperations.closeFolderTree,
  extractFolders: folderOperations.extractFolders,
  createFolder: folderOperations.createFolder,
  renameFolder: folderOperations.renameFolder,
  deleteFolder: folderOperations.deleteFolder,
  moveFolder: folderOperations.moveFolder,
  reorderFolder: folderOperations.reorderFolder,
  generateFolderId: folderOperations.generateFolderId,
  getFolderVectorClock: folderOperations.getFolderVectorClock,

  // ==================== Project Operations ====================
  createProjectsDoc: projectOperations.createProjectsDoc,
  createProjectsDocWithGuid: projectOperations.createProjectsDocWithGuid,
  loadProjectsDoc: projectOperations.loadProjectsDoc,
  applyProjectsLogFile: projectOperations.applyProjectsLogFile,
  applyProjectsUpdate: projectOperations.applyProjectsUpdate,
  getProjectsState: projectOperations.getProjectsState,
  extractProjects: projectOperations.extractProjects,
  createProject: projectOperations.createProject,
  updateProject: projectOperations.updateProject,
  addProjectState: projectOperations.addProjectState,
  updateProjectState: projectOperations.updateProjectState,
  removeProjectState: projectOperations.removeProjectState,
  addProjectType: projectOperations.addProjectType,
  updateProjectType: projectOperations.updateProjectType,
  removeProjectType: projectOperations.removeProjectType,
  deleteProject: projectOperations.deleteProject,
  restoreProject: projectOperations.restoreProject,
  purgeProject: projectOperations.purgeProject,
  closeProjectsDoc: projectOperations.closeProjectsDoc,
  getProjectsVectorClock: projectOperations.getProjectsVectorClock,
  // Board CRUD
  addBoard: projectOperations.addBoard,
  updateBoard: projectOperations.updateBoard,
  removeBoard: projectOperations.removeBoard,
  // Column CRUD
  addBoardColumn: projectOperations.addBoardColumn,
  updateBoardColumn: projectOperations.updateBoardColumn,
  removeBoardColumn: projectOperations.removeBoardColumn,
  reorderBoardColumns: projectOperations.reorderBoardColumns,

  // ==================== Task Operations ====================
  initializeTask: taskOperations.initializeTask,
  extractTaskInfo: taskOperations.extractTaskInfo,
  computeTaskSlug: taskOperations.computeTaskSlug,
  updateTaskTitle: taskOperations.updateTaskTitle,
  updateTaskState: taskOperations.updateTaskState,
  updateTaskPriority: taskOperations.updateTaskPriority,
  updateTaskType: taskOperations.updateTaskType,
  updateTaskTypes: taskOperations.updateTaskTypes,
  setTaskParent: taskOperations.setTaskParent,
  addBlockingTask: taskOperations.addBlockingTask,
  removeBlockingTask: taskOperations.removeBlockingTask,
  addDiscoveredFromTask: taskOperations.addDiscoveredFromTask,
  removeDiscoveredFromTask: taskOperations.removeDiscoveredFromTask,
  getTaskRelationships: taskOperations.getTaskRelationships,
  // Task Board Position Operations
  updateTaskBoardPosition: taskOperations.updateTaskBoardPosition,
  removeTaskBoardPosition: taskOperations.removeTaskBoardPosition,
  extractTaskBoardPositions: taskOperations.extractTaskBoardPositions,
  // Task Move Operations
  moveTaskToProject: taskOperations.moveTaskToProject,

  // ==================== Comment Operations ====================
  getCommentThreads: commentOperations.getCommentThreads,
  getCommentReplies: commentOperations.getCommentReplies,
  getCommentReactions: commentOperations.getCommentReactions,
  addCommentThread: commentOperations.addCommentThread,
  updateCommentThread: commentOperations.updateCommentThread,
  deleteCommentThread: commentOperations.deleteCommentThread,
  addCommentReply: commentOperations.addCommentReply,
  updateCommentReply: commentOperations.updateCommentReply,
  deleteCommentReply: commentOperations.deleteCommentReply,
  addCommentReaction: commentOperations.addCommentReaction,
  removeCommentReaction: commentOperations.removeCommentReaction,
  generateCommentId: commentOperations.generateCommentId,

  // ==================== Activity Sync Operations ====================
  processActivityFile: activityOperations.processActivityFile,
  resetActivityWatermarks: activityOperations.resetActivityWatermarks,
  getActivityWatermark: activityOperations.getActivityWatermark,
  compactActivityLog: activityOperations.compactActivityLog,
  parseActivityFilename: activityOperations.parseActivityFilename,

  // ==================== Snapshot Operations ====================
  createSnapshotForFilesystem: snapshotOperations.createSnapshotForFilesystem,
  parseSnapshotFromFilesystem: snapshotOperations.parseSnapshotFromFilesystem,
  listSnapshotFiles: snapshotOperations.listSnapshotFiles,
  generateSnapshotFilename: snapshotOperations.generateSnapshotFilename,
  selectSnapshotsForRetention: snapshotOperations.selectSnapshotsForRetention,
  parseLogFilename: snapshotOperations.parseLogFilename,

  // ==================== Utility Operations ====================
  getLogHeaderSize: utilityOperations.getLogHeaderSize,
  generateLogFilename: utilityOperations.generateLogFilename,
  generateNoteId: utilityOperations.generateNoteId,
  clearDocumentCache: utilityOperations.clearDocumentCache,
  getOpenDocumentCount: utilityOperations.getOpenDocumentCount,
  extractTags: utilityOperations.extractTags,
  buildFolderPath: utilityOperations.buildFolderPath,
  getFolderPathForNote: utilityOperations.getFolderPathForNote,
  getRecentlyDeletedFolderId: utilityOperations.getRecentlyDeletedFolderId,
  isRecentlyDeletedFolder: utilityOperations.isRecentlyDeletedFolder,

  // ==================== Log Format Operations ====================
  createLogFileFromUpdate: logFormatOperations.createLogFileFromUpdate,
  createLogRecordFromUpdate: logFormatOperations.createLogRecordFromUpdate,

  // ==================== Zstd Operations ====================
  decompressZstd: zstdOperations.decompressZstd,
  isZstdCompressed: zstdOperations.isZstdCompressed,

  // ==================== Smart Folder Operations ====================
  createSmartFoldersDoc: smartFolderOperations.createSmartFoldersDoc,
  loadSmartFoldersDoc: smartFolderOperations.loadSmartFoldersDoc,
  applySmartFoldersLogFile: smartFolderOperations.applySmartFoldersLogFile,
  applySmartFoldersUpdate: smartFolderOperations.applySmartFoldersUpdate,
  getSmartFoldersState: smartFolderOperations.getSmartFoldersState,
  extractSmartFolders: smartFolderOperations.extractSmartFolders,
  closeSmartFoldersDoc: smartFolderOperations.closeSmartFoldersDoc,
  getSmartFoldersVectorClock: smartFolderOperations.getSmartFoldersVectorClock,
  getSmartFoldersStateBase64: smartFolderOperations.getSmartFoldersStateBase64,
  createSmartFolder: smartFolderOperations.createSmartFolder,
  updateSmartFolder: smartFolderOperations.updateSmartFolder,
  deleteSmartFolder: smartFolderOperations.deleteSmartFolder,
  buildSmartFolderQueryForIOS: smartFolderOperations.buildSmartFolderQueryForIOS,

  // ==================== Polling Operations ====================
  pollingGroupAdd: pollingOperations.pollingGroupAdd,
  pollingGroupRemove: pollingOperations.pollingGroupRemove,
  pollingGroupGetNextBatch: pollingOperations.pollingGroupGetNextBatch,
  pollingGroupMarkPolled: pollingOperations.pollingGroupMarkPolled,
  pollingGroupCheckExitCriteria: pollingOperations.pollingGroupCheckExitCriteria,
  pollingGroupSetOpenItems: pollingOperations.pollingGroupSetOpenItems,
  pollingGroupSetItemsInLists: pollingOperations.pollingGroupSetItemsInLists,
  pollingGroupGetStatus: pollingOperations.pollingGroupGetStatus,
  pollingGroupClear: pollingOperations.pollingGroupClear,
  pollingGroupRunFullRepoll: pollingOperations.pollingGroupRunFullRepoll,

  // ==================== Internal State (for debugging) ====================
  _openNotes: openNotes,
  _openFolderTrees: openFolderTrees,
  _openProjectsDocs: openProjectsDocs,
  _openSmartFolderDocs: openSmartFolderDocs,
  _activityWatermarks: activityWatermarks,
  _noteVectorClocks: noteVectorClocks,
};

// Expose to global scope for JavaScriptCore
globalThis.NoteCoveBridge = bridge;

// Export for testing
export default bridge;
