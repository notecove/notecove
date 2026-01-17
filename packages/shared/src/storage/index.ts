/**
 * Storage layer - File system abstraction and SD management
 */

export * from './types';
export { SyncDirectoryStructure } from './sd-structure';
// UpdateManager removed - replaced by AppendLogManager
export { ActivityLogger, type ItemType } from './activity-logger';
export {
  ActivitySync,
  DEFAULT_FAST_PATH_MAX_DELAY_MS,
  parseActivityFilename,
  type ActivitySyncCallbacks,
  type ActivityItemType,
  type SyncMetricsCallbacks,
  type ParsedActivityFilename,
} from './activity-sync';
export { DeletionLogger, type ItemType as DeletionItemType } from './deletion-logger';
export { DeletionSync, type DeletionSyncCallbacks } from './deletion-sync';
export { SdUuidManager, type SdIdFile, type SdUuidInitResult } from './sd-uuid';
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
} from './image-storage';
export {
  MediaStorage,
  getMimeTypeFromExtension,
  isSupportedMimeType,
  getExtensionFromMimeType,
  isValidLegacyMediaId,
  type MediaItemType,
  type MediaMetadata,
  type SaveMediaResult,
  type MediaInfo,
  type DiscoveredMedia,
} from './media-storage';

// New append-only log format (Phase 1-5)
export * from './binary-format';
export { LogWriter, type LogWriterOptions, type AppendResult } from './log-writer';
export { LogReader, type LogFileInfo, type LogRecordWithOffset } from './log-reader';
export { SnapshotWriter } from './snapshot-writer';
export { SnapshotReader, type SnapshotFileInfo, type SnapshotContent } from './snapshot-reader';
export {
  NoteStorageManager,
  type VectorClock as NoteVectorClock,
  type NoteLogPaths,
  type LoadNoteResult,
  type SaveUpdateResult,
  type NoteSyncStateDb,
} from './note-storage-manager';
export {
  FolderStorageManager,
  type FolderPaths,
  type LoadFolderTreeResult,
  type FolderSyncStateDb,
} from './folder-storage-manager';
export {
  ProjectStorage,
  type ProjectLogPaths,
  type LoadProjectResult,
  type ProjectSyncStateDb,
} from './project-storage';
export {
  ProjectsStorage,
  type ProjectsPaths,
  type LoadProjectsResult,
  type ProjectsSyncStateDb,
} from './projects-storage';
export {
  CrashRecovery,
  type RecoverDocumentResult,
  type LogValidationResult,
} from './crash-recovery';
export { LogSync, type LogSyncCallbacks, type SyncResult } from './log-sync';
export { AppendLogManager, type LoadResult, type AppendLogManagerDb } from './append-log-manager';
export { StorageMigration, type StorageMigrationResult } from './migration';
export { DocumentSnapshot } from './document-snapshot';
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
} from './polling-group';
