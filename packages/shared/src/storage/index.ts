/**
 * Storage layer - File system abstraction and SD management
 */

export * from './types.js';
export { SyncDirectoryStructure } from './sd-structure.js';
// UpdateManager removed - replaced by AppendLogManager
export { ActivityLogger, type ItemType, type DroppedActivityRecord } from './activity-logger.js';
export {
  ActivitySync,
  DEFAULT_FAST_PATH_MAX_DELAY_MS,
  parseActivityFilename,
  parseActivityLine,
  type ActivitySyncCallbacks,
  type ActivityItemType,
  type ParsedActivityFilename,
  type ParsedActivityLine,
  verifyActivityLogsOnStartup,
  type StartupVerificationProvider,
  type StaleItem,
} from './activity-sync.js';
export {
  InMemoryActivitySyncPersistence,
  type ActivitySyncPersistence,
  type ActivitySyncWatermark,
  type PendingItemSyncRow,
  type PendingRowUpsert,
} from './activity-sync-persistence.js';
export { DeletionLogger, type ItemType as DeletionItemType } from './deletion-logger.js';
export { DeletionSync, type DeletionSyncCallbacks } from './deletion-sync.js';
export { SdUuidManager, type SdIdFile, type SdUuidInitResult } from './sd-uuid.js';
export { backupAndDeleteSd, SdBackupDeleteError } from './sd-backup-and-delete.js';
export { resolveBackupFolderName } from './sd-backup-folder-name.js';
export {
  ImageStorage,
  getMimeTypeFromExtension as getMimeTypeFromExtensionLegacy,
  isSupportedMimeType as isSupportedMimeTypeLegacy,
  getExtensionFromMimeType as getExtensionFromMimeTypeLegacy,
  isValidImageId,
  hashImageContent,
  type SaveImageResult,
  type ImageInfo,
  type ParsedImageFilename,
  type DiscoveredImage,
  type AttachmentMetadata,
  type AttachmentInfo,
  type ItemType as AttachmentItemType,
} from './image-storage.js';
export {
  MediaStorage,
  getMimeTypeFromExtension,
  isSupportedMimeType,
  getExtensionFromMimeType,
  isOrdinalAttachmentId,
  type MediaItemType,
  type MediaMetadata,
  type SaveMediaResult,
  type MediaInfo,
  type DiscoveredMedia,
} from './media-storage.js';

// New append-only log format (Phase 1-5)
export * from './binary-format.js';
export { LogWriter, type LogWriterOptions, type AppendResult } from './log-writer.js';
export {
  LogReader,
  type LogFileInfo,
  type LogRecordWithOffset,
  type LogReadOptions,
} from './log-reader.js';
export { SnapshotWriter } from './snapshot-writer.js';
export { SnapshotReader, type SnapshotFileInfo, type SnapshotContent } from './snapshot-reader.js';
export {
  selectSnapshotsForRetention,
  cleanupSnapshotsWithDecay,
  previewSnapshotCleanup,
  getWeekBoundary,
  getMonthBoundary,
  getYearBoundary,
  type SnapshotRetentionPolicy,
} from './snapshot-cleanup.js';
export {
  type VectorClock as StorageVectorClock,
  type SaveUpdateResult,
  type LogCompressionOptions,
  type CRDTLogPaths,
} from './storage-types.js';
export {
  NoteStorageManager,
  type VectorClock as NoteVectorClock,
  type NoteLogPaths,
  type LoadNoteResult,
  type NoteSyncStateDb,
} from './note-storage-manager.js';
export { TaskStorageManager, type TaskSyncStateDb } from './task-storage-manager.js';
export {
  FolderStorageManager,
  type FolderPaths,
  type LoadFolderTreeResult,
  type FolderSyncStateDb,
} from './folder-storage-manager.js';

export {
  ProjectsStorage,
  type ProjectsPaths,
  type LoadProjectsResult,
  type ProjectsSyncStateDb,
} from './projects-storage.js';
export {
  SmartFolderStorage,
  type SmartFolderPaths,
  type LoadSmartFoldersResult,
  type SmartFolderSyncStateDb,
} from './smart-folder-storage.js';
export {
  CrashRecovery,
  type RecoverDocumentResult,
  type LogValidationResult,
} from './crash-recovery.js';
export { LogSync, type LogSyncCallbacks, type SyncResult } from './log-sync.js';
export {
  AppendLogManager,
  type LoadResult,
  type AppendLogManagerDb,
} from './append-log-manager.js';
export { ReferenceStorageManager, type ReferenceSyncStateDb } from './reference-storage-manager.js';
export { ChannelStorageManager, type ChatChannelSyncStateDb } from './channel-storage-manager.js';
export { StorageMigration, type StorageMigrationResult } from './migration.js';
export { DocumentSnapshot } from './document-snapshot.js';
export {
  isFullStateSnapshot,
  assertNotFullStateSnapshot,
  FullStateSnapshotError,
} from './snapshot-detection.js';
export {
  PollingGroup,
  DEFAULT_POLLING_GROUP_SETTINGS,
  storedToRuntimeSettings,
  mergePollingSettings,
  type PollingGroupEntry,
  type PollingGroupEntrySerialized,
  type PollingGroupSettings,
  type PollingGroupSettingsOverride,
  type PollingGroupStoredSettings,
  type PollingGroupAddInput,
  type PollingGroupStatus,
  type PollingGroupReason,
  type PollingPriority,
  type PollingItemType,
} from './polling-group.js';
