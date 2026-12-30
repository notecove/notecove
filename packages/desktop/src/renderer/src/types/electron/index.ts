/**
 * Electron API Type Definitions - Index
 *
 * This directory contains domain-specific type definitions that have been
 * extracted from the main electron.d.ts file for better organization.
 *
 * Note: API interfaces (like NoteAPI, FolderAPI) are kept inline in electron.d.ts
 * because TypeScript has a limitation where callback parameter types are not properly
 * inferred when API interfaces are imported and used in `declare global { interface Window { ... } }`.
 *
 * What IS extracted here:
 * - Data types (TaskCache, ProjectCache, NoteListItem, etc.)
 * - These work because they're used as return types and parameter types
 */

// Task types
export type { TaskCache, TaskFilter, TaskAPI } from './task-types';

// Project types
export type {
  ProjectCache,
  StateConfig,
  TypeConfig,
  KanbanBoardConfig,
  TaskFieldVisibilityConfig,
} from './project-types';

// Note types
export type {
  NoteListItem,
  BacklinkListItem,
  NoteInfo,
  NoteSearchResult,
  NoteSyncEvent,
  HistorySession,
  HistoryStats,
  LinkAutocompleteResult,
  FolderAutocompleteResult,
  NoteHeading,
} from './note-types';

// Folder types
export type { FolderListItem, SDListItem, FolderChildInfo, SDFolderGroup } from './folder-types';

// Media types
export type {
  ImageMetadata,
  ThumbnailInfo,
  ImageCopyResult,
  ImageStorageStats,
  MediaSaveResult,
  MediaListItem,
  MediaFileMetadata,
  MediaRefResult,
  ImageAvailableEvent,
} from './media-types';

// Comment types
export type {
  CommentThread,
  CommentThreadInput,
  CommentReply,
  CommentReplyInput,
  CommentReaction,
  CommentReactionInput,
  MentionUser,
  UserProfile,
} from './comment-types';

// Chat channel types
export type {
  ChatChannelResponse,
  ChatMessageReplyResponse,
  ChatMessageReactionResponse,
  ChatMessagePendingLink,
  ChatMessageResponse,
  ChatAuthorInput,
  ChatThreadSummaryResponse,
} from './chat-channel-types';

// Diagnostics types
export type {
  DuplicateNoteEntry,
  OrphanedCRDTFile,
  MissingCRDTFile,
  StaleMigrationLock,
  OrphanedActivityLog,
} from './diagnostics-types';

// CLI types
export type {
  ShellType,
  ShellInfo,
  CLIStatus,
  CLIInstallResult,
  CLIUninstallResult,
  CLIConfig,
  CLIAuthorization,
  CLIAuthRequest,
} from './cli-types';

// Export/import types
export type {
  NoteForExport,
  TaskForExport,
  ImportScanResult,
  ImportOptions,
  ImportResult,
  ImportProgress,
} from './export-import-types';

// Inspector types
export type {
  StorageFileType,
  StorageChild,
  StorageContents,
  FileInfoResult,
  ParseField,
  CRDTLogRecord,
  CRDTLogParseResult,
  VectorClockEntry,
  SnapshotParseResult,
  FileParseResult,
} from './inspector-types';

// oEmbed types
export type {
  OEmbedData,
  OEmbedUnfurlResult,
  OEmbedUnfurlOptions,
  OEmbedCacheStats,
  CachedFavicon,
  CachedThumbnail,
  CachedFetchEntry,
} from './oembed-types';

// Smart folder types
export type {
  SmartFolderCacheData,
  SmartFolderData,
  FilterConfig,
  SortConfig,
} from './smart-folder-types';

// Reference types
export type {
  ReferenceCacheData,
  ReferenceTypeValue,
  CreateReferenceCacheInput,
  UpdateReferenceCacheInput,
} from './reference-types';

// Window types
export type {
  AppInfo,
  EditorState,
  PanelLayout,
  SavedWindowState,
  VisibleNoteEntry,
  VisibleTaskEntry,
  TestingWindowOptions,
  TestingNote,
  FileWatcherEvent,
  ActivitySyncCompleteEvent,
  ActivityWatcherDebugEvent,
  FeatureFlag,
  FeatureFlagInfo,
  FeatureFlagSetResult,
  FontFamily,
  ProfileMode,
  TagInfo,
} from './window-types';
