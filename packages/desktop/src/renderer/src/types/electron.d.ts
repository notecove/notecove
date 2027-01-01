/**
 * Electron API Type Definitions for Renderer
 *
 * Note: Data types have been extracted into electron/ subdirectory for better organization.
 * See electron/index.ts for the list of extracted types.
 *
 * API interfaces are kept inline due to TypeScript limitations with callback inference.
 */

import type { NoteMetadata, SyncProgress, SyncStatus } from '../../../main/ipc/types';
import type { AttachmentBrowseQuery, AttachmentBrowseResult } from '@notecove/shared';
import type { NearbySyncState } from '../../../main/ipc/contract';
import type {
  PollingGroupStoredSettings,
  PollingGroupStatus,
  PomodoroSession,
  TrustedPeer,
} from '@notecove/shared';
import type { ActiveSyncEntry } from '../../../main/ipc/handlers/types';
import type { UnifiedSearchResult } from '@notecove/shared';
import type { CrossRefResult } from '../../../preload/types/bibtex-types';
import type { RemoteInstallRecord } from '../../../main/remote-install-registry';
import type {
  NotificationRule,
  NotificationRuleInput,
  NotificationRuleUpdate,
} from '../../../main/database/notification-rule-repository';
import type { RecentNotificationMatchDto } from '../../../main/ipc/handlers/notification-match-handlers';
import type { RevisionTag } from '@shared/crdt';
import type {
  DiffResult as HistoryDiffResult,
  ActivitySession as ChannelHistorySession,
} from '@notecove/shared/history';

// Re-export from refactored type files
export type {
  TaskCache,
  TaskFilter,
  TaskAPI,
  ProjectCache,
  StateConfig,
  TypeConfig,
  KanbanBoardConfig,
  TaskFieldVisibilityConfig,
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
  FolderListItem,
  SDListItem,
  FolderChildInfo,
  SDFolderGroup,
  ImageMetadata,
  ThumbnailInfo,
  ImageCopyResult,
  ImageStorageStats,
  MediaSaveResult,
  MediaListItem,
  MediaFileMetadata,
  MediaRefResult,
  ImageAvailableEvent,
  CommentThread,
  CommentThreadInput,
  CommentReply,
  CommentReplyInput,
  CommentReaction,
  CommentReactionInput,
  MentionUser,
  UserProfile,
  ChatChannelResponse,
  ChatMessageReplyResponse,
  ChatMessageReactionResponse,
  ChatMessagePendingLink,
  ChatMessageResponse,
  ChatAuthorInput,
  ChatThreadSummaryResponse,
  DuplicateNoteEntry,
  OrphanedCRDTFile,
  MissingCRDTFile,
  StaleMigrationLock,
  OrphanedActivityLog,
  ShellType,
  ShellInfo,
  CLIStatus,
  CLIInstallResult,
  CLIUninstallResult,
  CLIConfig,
  CLIAuthorization,
  CLIAuthRequest,
  NoteForExport,
  TaskForExport,
  ImportScanResult,
  ImportOptions,
  ImportResult,
  ImportProgress,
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
  OEmbedData,
  OEmbedUnfurlResult,
  OEmbedUnfurlOptions,
  OEmbedCacheStats,
  CachedFavicon,
  CachedThumbnail,
  CachedFetchEntry,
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
  SmartFolderCacheData,
  SmartFolderData,
  FilterConfig,
  SortConfig,
  ReferenceCacheData,
  ReferenceTypeValue,
  CreateReferenceCacheInput,
  UpdateReferenceCacheInput,
} from './electron/index';
export type { RevisionTag, HistoryDiffResult, ChannelHistorySession };

// Import types for use in Window interface
import type {
  TaskCache,
  TaskFilter,
  ProjectCache,
  StateConfig,
  TypeConfig,
  KanbanBoardConfig,
  TaskFieldVisibilityConfig,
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
  FolderListItem,
  SDListItem,
  FolderChildInfo,
  SDFolderGroup,
  ImageMetadata,
  ThumbnailInfo,
  ImageCopyResult,
  ImageStorageStats,
  MediaSaveResult,
  MediaListItem,
  MediaRefResult,
  ImageAvailableEvent,
  CommentThread,
  CommentThreadInput,
  CommentReply,
  CommentReplyInput,
  CommentReaction,
  CommentReactionInput,
  MentionUser,
  UserProfile,
  ChatChannelResponse,
  ChatMessageReplyResponse,
  ChatMessageReactionResponse,
  ChatMessageResponse,
  ChatAuthorInput,
  ChatThreadSummaryResponse,
  DuplicateNoteEntry,
  OrphanedCRDTFile,
  MissingCRDTFile,
  StaleMigrationLock,
  OrphanedActivityLog,
  ShellType,
  ShellInfo,
  CLIStatus,
  CLIInstallResult,
  CLIUninstallResult,
  CLIConfig,
  CLIAuthorization,
  CLIAuthRequest,
  NoteForExport,
  TaskForExport,
  ImportScanResult,
  ImportResult,
  ImportProgress,
  StorageFileType,
  StorageChild,
  ParseField,
  CRDTLogRecord,
  VectorClockEntry,
  OEmbedData,
  OEmbedCacheStats,
  CachedFavicon,
  CachedThumbnail,
  CachedFetchEntry,
  AppInfo,
  EditorState,
  PanelLayout,
  SavedWindowState,
  VisibleNoteEntry,
  VisibleTaskEntry,
  TestingNote,
  FeatureFlag,
  FeatureFlagInfo,
  FontFamily,
  TagInfo,
  SmartFolderCacheData,
  SmartFolderData,
  FilterConfig,
  SortConfig,
  ReferenceCacheData,
  CreateReferenceCacheInput,
  UpdateReferenceCacheInput,
} from './electron/index';

/** Startup stage for progress tracking (splash window) */
export interface StartupStage {
  id: string;
  label: string;
  status: 'pending' | 'active' | 'done';
  detail?: string;
}

declare global {
  interface Window {
    electronAPI: {
      platform: string;
      isTestMode: boolean;

      note: {
        load: (noteId: string) => Promise<void>;
        /** Combined load + getState in one IPC round trip. Prefer this over calling load() then getState(). */
        loadAndGetState: (noteId: string) => Promise<Uint8Array>;
        unload: (noteId: string) => Promise<void>;
        getState: (noteId: string, stateVector?: Uint8Array) => Promise<Uint8Array>;
        applyUpdate: (
          noteId: string,
          update: Uint8Array,
          skipTimestampUpdate?: boolean
        ) => Promise<void>;
        create: (sdId: string, folderId: string | null, initialContent: string) => Promise<string>;
        delete: (noteId: string) => Promise<void>;
        restore: (noteId: string) => Promise<void>;
        permanentDelete: (noteId: string) => Promise<void>;
        duplicate: (
          noteId: string,
          targetSdId?: string,
          targetFolderId?: string | null
        ) => Promise<string>;
        togglePin: (noteId: string) => Promise<void>;
        move: (noteId: string, newFolderId: string | null, targetSdId?: string) => Promise<void>;
        getMetadata: (noteId: string) => Promise<NoteMetadata>;
        findByIdPrefix: (partialId: string, limit?: number) => Promise<NoteCache[]>;
        updateTitle: (noteId: string, title: string, contentText?: string) => Promise<void>;
        updateListPosition: (noteId: string, position: string | null) => Promise<void>;
        updateFolderListPosition: (noteId: string, position: string | null) => Promise<void>;
        list: (
          sdId: string,
          folderId?: string | null,
          tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] }
        ) => Promise<NoteListItem[]>;
        search: (query: string, limit?: number) => Promise<NoteSearchResult[]>;
        searchUnified: (
          query: string,
          limit?: number,
          tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] }
        ) => Promise<UnifiedSearchResult[]>;
        getRecentlyModified: (limit?: number) => Promise<UnifiedSearchResult[]>;
        getCountForFolder: (sdId: string, folderId: string | null) => Promise<number>;
        getAllNotesCount: (sdId: string) => Promise<number>;
        getDeletedNoteCount: (sdId: string) => Promise<number>;
        emptyTrash: (sdId: string) => Promise<number>;
        createSnapshot: (
          noteId: string
        ) => Promise<{ success: boolean; filename?: string; error?: string }>;
        getInfo: (noteId: string) => Promise<NoteInfo | null>;
        reloadFromCRDTLogs: (noteId: string) => Promise<{ success: boolean; error?: string }>;
        getSyncEvents: (noteId: string) => Promise<NoteSyncEvent[]>;
        getFolderWordCount: (
          sdId: string,
          folderId: string,
          includeSubfolders: boolean
        ) => Promise<number>;
        getTotalWordCount: (sdId: string) => Promise<number>;
        onUpdated: (callback: (noteId: string, update: Uint8Array) => void) => () => void;
        onMetadataUpdated: (
          callback: (note: {
            id: string;
            folderListPosition?: string | null;
            listPosition?: string | null;
            pinned?: boolean;
            [key: string]: unknown;
          }) => void
        ) => () => void;
        onDeleted: (callback: (noteId: string) => void) => () => void;
        onRestored: (callback: (noteId: string) => void) => () => void;
        onPermanentDeleted: (callback: (noteId: string) => void) => () => void;
        onPinned: (callback: (data: { noteId: string; pinned: boolean }) => void) => () => void;
        onCreated: (
          callback: (data: { sdId: string; noteId: string; folderId: string | null }) => void
        ) => () => void;
        onExternalUpdate: (
          callback: (data: { operation: string; noteIds: string[] }) => void
        ) => () => void;
        onTitleUpdated: (
          callback: (data: {
            noteId: string;
            title: string;
            modified: number;
            contentPreview?: string;
          }) => void
        ) => () => void;
        onMoved: (
          callback: (data: {
            noteId: string;
            oldFolderId: string | null;
            newFolderId: string | null;
          }) => void
        ) => () => void;
        onMigrated: (
          callback: (data: {
            oldNoteId: string;
            newNoteId: string;
            sdId: string;
            folderId: string | null;
          }) => void
        ) => () => void;
        onModifiedUpdated: (
          callback: (data: { noteId: string; modified: number }) => void
        ) => () => void;
        onSyncEvent: (callback: (event: NoteSyncEvent) => void) => () => void;
        /** Fire-and-forget signal that a note was opened in the UI. */
        signalOpened: (noteId: string) => void;
      };

      history: {
        getTimeline: (noteId: string) => Promise<HistorySession[]>;
        getStats: (noteId: string) => Promise<HistoryStats>;
        reconstructAt: (
          noteId: string,
          point: { timestamp: number; updateIndex?: number }
        ) => Promise<Uint8Array>;
        getSessionPreview: (
          noteId: string,
          sessionId: string
        ) => Promise<{ firstPreview: string; lastPreview: string }>;
        createTag: (
          noteId: string,
          name: string,
          stateVector: Uint8Array,
          historyTimestamp?: number
        ) => Promise<string>;
        getTags: (noteId: string) => Promise<RevisionTag[]>;
        updateTag: (noteId: string, tagId: string, name: string) => Promise<void>;
        deleteTag: (noteId: string, tagId: string) => Promise<void>;
        computeDiff: (
          noteId: string,
          pointA: { timestamp: number },
          pointB: { timestamp: number }
        ) => Promise<HistoryDiffResult>;
        duplicateAtPoint: (
          noteId: string,
          point: { timestamp: number },
          titleSuffix: string
        ) => Promise<string>;
        /**
         * Resolve instance IDs to human-readable device labels.
         * Returns a map of instanceId → label (hostname or truncated ID).
         */
        resolveInstanceIds: (
          noteId: string,
          instanceIds: string[]
        ) => Promise<Record<string, string>>;
        /**
         * Returns the complete Yjs state snapshot at a given timestamp.
         * Safe to apply to a blank Y.Doc for display purposes.
         */
        getFullStateAt: (noteId: string, point: { timestamp: number }) => Promise<Uint8Array>;
        /**
         * Restore note content to its state at the given timestamp.
         * Applies the change as a transaction on the live doc; no return value needed.
         */
        restoreAt: (noteId: string, point: { timestamp: number }) => Promise<void>;
      };

      tag: {
        getAll: () => Promise<TagInfo[]>;
        getForNotes: (noteIds: string[]) => Promise<Record<string, { id: string; name: string }[]>>;
      };

      link: {
        getBacklinks: (noteId: string) => Promise<NoteListItem[]>;
        getBacklinksEnriched: (noteId: string) => Promise<BacklinkListItem[]>;
        getSimilarNotes: (
          noteId: string,
          limit?: number
        ) => Promise<
          {
            noteId: string;
            title: string;
            sdId: string;
            folderId: string | null;
            created: number;
            modified: number;
            heading: string | null;
            distance: number;
            inboundLinkCount: number;
            score: number;
            task?: {
              slug: string;
              stateColor: string;
            };
          }[]
        >;
        searchNotesForAutocomplete: (query: string) => Promise<LinkAutocompleteResult[]>;
        searchFoldersForAutocomplete: (query: string) => Promise<FolderAutocompleteResult[]>;
        getFolderById: (folderId: string) => Promise<FolderAutocompleteResult | null>;
        getHeadingsForNote: (noteId: string) => Promise<NoteHeading[]>;
      };

      folder: {
        list: (sdId: string) => Promise<FolderListItem[]>;
        listAll: () => Promise<SDFolderGroup[]>;
        get: (sdId: string, folderId: string) => Promise<FolderListItem | null>;
        getChildInfo: (sdId: string, folderId: string) => Promise<FolderChildInfo>;
        create: (sdId: string, parentId: string | null, name: string) => Promise<string>;
        rename: (sdId: string, folderId: string, newName: string) => Promise<void>;
        delete: (
          sdId: string,
          folderId: string,
          mode?: 'simple' | 'cascade' | 'reparent'
        ) => Promise<void>;
        move: (sdId: string, folderId: string, newParentId: string | null) => Promise<void>;
        reorder: (sdId: string, folderId: string, newIndex: number) => Promise<void>;
        onUpdated: (
          callback: (data: { sdId: string; operation: string; folderId: string }) => void
        ) => () => void;
        emitSelected: (folderId: string) => Promise<void>;
        onSelected: (callback: (folderId: string) => void) => () => void;
      };

      sd: {
        list: () => Promise<SDListItem[]>;
        create: (name: string, path: string) => Promise<string>;
        createNew: (name: string, parentPath: string) => Promise<string>;
        setFolderIcon: (sdPath: string) => Promise<void>;
        setActive: (sdId: string) => Promise<void>;
        getActive: () => Promise<string | null>;
        delete: (sdId: string) => Promise<void>;
        rename: (sdId: string, newName: string) => Promise<void>;
        selectPath: (defaultPath?: string) => Promise<string | null>;
        takeAttachSuggestions: () => Promise<{ name: string; path: string }[]>;
        checkExistingSd: (folderPath: string) => Promise<boolean>;
        getCloudStoragePaths: () => Promise<Record<string, string>>;
        onOpenSettings: (callback: () => void) => () => void;
        onUpdated: (callback: (data: { operation: string; sdId: string }) => void) => () => void;
        onInitProgress: (
          callback: (data: {
            sdId: string;
            step: number;
            total: number;
            message: string;
            itemCurrent?: number;
            itemTotal?: number;
          }) => void
        ) => () => void;
        onInitComplete: (callback: (data: { sdId: string }) => void) => () => void;
        onInitError: (callback: (data: { sdId: string; error: string }) => void) => () => void;
        onCloudSyncWarning: (
          callback: (data: {
            sdId: string;
            provider: 'icloud' | 'gdrive' | 'dropbox' | 'onedrive';
            providerName: string;
            canAutoPin: boolean;
          }) => void
        ) => () => void;
        pinCloudSync: (data: {
          sdId: string;
          provider: 'icloud' | 'gdrive' | 'dropbox' | 'onedrive';
        }) => Promise<{
          success: boolean;
          needsManualAction: boolean;
          instructions?: string;
          error?: string;
        }>;
        dismissCloudSyncWarning: (data: { sdId: string }) => Promise<void>;
        encrypt: (data: {
          sdId: string;
          targetPath: string;
          name: string;
          passphrase: string;
          mode?: 'passwordless' | 'password';
          localPassword?: string;
        }) => Promise<{ newSdId: string; recoveryKey: string }>;
        createEncrypted: (data: {
          name: string;
          parentPath: string;
          passphrase: string;
          mode?: 'passwordless' | 'password';
          localPassword?: string;
        }) => Promise<{ sdId: string; recoveryKey: string }>;
        inspectPath: (path: string) => Promise<{
          isSd: boolean;
          encrypted: boolean;
          sdId: string | null;
          keysPresent: boolean;
        }>;
        attachEncrypted: (data: {
          name: string;
          path: string;
          secret: { passphrase: string } | { recoveryKey: string };
          mode?: 'passwordless' | 'password';
          localPassword?: string;
        }) => Promise<
          | { status: 'attached'; sdId: string; keyId: string; mode: 'passwordless' | 'password' }
          | { status: 'wrong-secret' | 'not-synced' | 'local-password-required' }
        >;
        decrypt: (data: {
          sdId: string;
          targetPath: string;
          name: string;
        }) => Promise<{ newSdId: string }>;
        getLockStates: () => Promise<
          {
            sdId: string;
            name: string;
            locked: boolean;
            mode: 'passwordless' | 'password' | null;
          }[]
        >;
        unlock: (
          sdId: string,
          input: { passphrase: string } | { recoveryKey: string } | { localPassword: string },
          opts?: { mode?: 'passwordless' | 'password'; localPassword?: string }
        ) => Promise<
          | { status: 'unlocked'; mode: 'passwordless' | 'password' }
          | { status: 'wrong-secret' | 'not-synced' | 'local-password-required' | 'no-cached-key' }
        >;
        lock: (sdId: string) => Promise<{ status: 'locked' | 'not-lockable' }>;
        onLockStateChanged: (
          callback: (data: { sdId: string; state: 'locked' | 'unlocked' }) => void
        ) => () => void;
        encryption: {
          details: (sdId: string) => Promise<{
            sdId: string;
            name: string;
            locked: boolean;
            mode: 'passwordless' | 'password' | null;
            passwordlessAvailable: boolean;
            slots: { slotId: string; kind: 'passphrase' | 'recovery'; createdAt: number }[];
          }>;
          setUnlockMode: (
            sdId: string,
            mode: 'passwordless' | 'password',
            localPassword?: string
          ) => Promise<{
            status: 'changed' | 'locked' | 'local-password-required' | 'passwordless-unavailable';
            mode?: 'passwordless' | 'password';
          }>;
          changeLocalPassword: (
            sdId: string,
            oldPassword: string,
            newPassword: string
          ) => Promise<{ status: 'changed' | 'wrong-secret' | 'not-password-mode' }>;
          changePassphrase: (
            sdId: string,
            oldPassphrase: string,
            newPassphrase: string
          ) => Promise<{ status: 'changed' | 'wrong-secret' | 'not-synced' }>;
          removeSlot: (
            sdId: string,
            slotId: string
          ) => Promise<
            | { status: 'removed' }
            | { status: 'refused'; reason: 'last-passphrase-slot' | 'recovery-slot-protected' }
          >;
        };
        unfreeze: (sdId: string) => Promise<void>;
        onConversionProgress: (
          callback: (data: { sdId: string; filesCopied: number }) => void
        ) => () => void;
        getMigratedSds: () => Promise<
          { sdId: string; name: string; targetSdId: string; direction: 'encrypt' | 'decrypt' }[]
        >;
        onMigrated: (
          callback: (data: {
            sdId: string;
            name: string;
            targetSdId: string;
            direction: 'encrypt' | 'decrypt';
          }) => void
        ) => () => void;
        onMigrationCleared: (callback: (sdId: string) => void) => () => void;
        listPendingDeletions: () => Promise<
          {
            sdId: string;
            path: string;
            name: string;
            wasEncrypted: boolean;
            newSdId: string;
            recordedAt: number;
          }[]
        >;
        getDefaultBackupLocation: () => Promise<string>;
        deletePendingSdNow: (
          sdId: string,
          backupDestination: string
        ) => Promise<{ status: 'deleted' | 'already-gone' }>;
        dismissPendingDeletion: (sdId: string) => Promise<void>;
        verifyOrphanSd: (sdPath: string) => Promise<{
          sdId: string;
          targetSdId: string;
          direction: 'encrypt' | 'decrypt';
          targetRegistered: boolean;
          targetCaughtUp: boolean | null;
        }>;
        deleteOrphanSdNow: (
          sdPath: string,
          backupDestination: string
        ) => Promise<{ status: 'deleted' }>;
      };

      sync: {
        openWindow: () => Promise<void>;
        getStatus: () => Promise<SyncStatus>;
        exportDiagnostics: () => Promise<{ success: boolean; filePath?: string; error?: string }>;
        onProgress: (callback: (sdId: string, progress: SyncProgress) => void) => () => void;
        onStatusChanged: (callback: (status: SyncStatus) => void) => () => void;
        getActiveSyncs: () => Promise<ActiveSyncEntry[]>;
        onActiveSyncsChanged: (callback: (activeSyncs: ActiveSyncEntry[]) => void) => () => void;
      };

      polling: {
        getSettings: () => Promise<PollingGroupStoredSettings>;
        setSettings: (settings: Partial<PollingGroupStoredSettings>) => Promise<void>;
        getSettingsForSd: (sdId: string) => Promise<PollingGroupStoredSettings>;
        setSettingsForSd: (
          sdId: string,
          settings: Partial<PollingGroupStoredSettings>
        ) => Promise<void>;
        getGroupStatus: () => Promise<PollingGroupStatus | null>;
      };

      appState: {
        get: (key: string) => Promise<string | null>;
        set: (key: string, value: string) => Promise<void>;
      };

      shutdown: {
        onProgress: (callback: (data: { current: number; total: number }) => void) => () => void;
        onComplete: (callback: () => void) => () => void;
      };

      config: {
        getDatabasePath: () => Promise<string>;
        setDatabasePath: (path: string) => Promise<void>;
        getLastSeenVersion: () => Promise<string | undefined>;
        markVersionSeen: (version: string) => Promise<void>;
      };

      diagnostics: {
        getDuplicateNotes: () => Promise<DuplicateNoteEntry[]>;
        getOrphanedCRDTFiles: () => Promise<OrphanedCRDTFile[]>;
        getMissingCRDTFiles: () => Promise<MissingCRDTFile[]>;
        getStaleMigrationLocks: () => Promise<StaleMigrationLock[]>;
        getOrphanedActivityLogs: () => Promise<OrphanedActivityLog[]>;
        removeStaleMigrationLock: (sdId: number) => Promise<void>;
        cleanupOrphanedActivityLog: (sdId: number, instanceId: string) => Promise<void>;
        importOrphanedCRDT: (noteId: string, sdId: number) => Promise<void>;
        deleteMissingCRDTEntry: (noteId: string, sdId: number) => Promise<void>;
        deleteDuplicateNote: (noteId: string, sdId: number) => Promise<void>;
        checkFolderTreeHealth: () => Promise<{
          reports: {
            sdId: string;
            healthy: boolean;
            crdtCount: number;
            sqlCount: number;
            missingFromSql: { id: string; name: string }[];
            missingFromCrdt: { id: string; name: string }[];
            nameMismatches: { folderId: string; crdtName: string; sqlName: string }[];
            parentMismatches: {
              folderId: string;
              crdtParentId: string | null;
              sqlParentId: string | null;
            }[];
            deletedMismatches: {
              folderId: string;
              crdtDeleted: boolean;
              sqlDeleted: boolean;
            }[];
          }[];
          totalIssues: number;
        }>;
        repairFolderTree: () => Promise<{
          success: boolean;
          actionsApplied: number;
          error?: string;
        }>;
      };

      menu: {
        onNewNote: (callback: () => void) => () => void;
        onNewFolder: (callback: () => void) => () => void;
        onQuickOpen: (callback: () => void) => () => void;
        onWindowSwitcher: (callback: () => void) => () => void;
        onFind: (callback: () => void) => () => void;
        onFindInNote: (callback: () => void) => () => void;
        onAdvancedSearch: (callback: () => void) => () => void;
        onToggleDarkMode: (callback: () => void) => () => void;
        onToggleFolderPanel: (callback: () => void) => () => void;
        onToggleTagsPanel: (callback: () => void) => () => void;
        onToggleNotesListPanel: (callback: () => void) => () => void;
        onToggleOutline: (callback: () => void) => () => void;
        /**
         * Broadcast to every open window (GH #72), not just the focused one —
         * the handler MUST self-filter with focusGuardedMenuHandler.
         */
        onCreateSnapshot: (callback: () => void) => () => void;
        /**
         * Broadcast to every open window (GH #72), not just the focused one —
         * the handler MUST self-filter with focusGuardedMenuHandler.
         */
        onViewHistory: (callback: () => void) => () => void;
        /**
         * Broadcast to every open window (GH #72), not just the focused one —
         * the handler MUST self-filter with focusGuardedMenuHandler.
         */
        onViewBacklinks: (callback: () => void) => () => void;
        /**
         * Broadcast to every open window (GH #72), not just the focused one —
         * the handler MUST self-filter with focusGuardedMenuHandler.
         */
        onItemInfo: (callback: () => void) => () => void;
        onExportSelectedNotes: (callback: () => void) => () => void;
        onExportAllNotes: (callback: () => void) => () => void;
        onExportNoteDocx: (callback: () => void) => () => void;
        onExportSelectedNotesDocx: (callback: () => void) => () => void;
        onImportMarkdown: (callback: () => void) => () => void;
        onReloadFromCRDTLogs: (callback: () => void) => () => void;
        onReindexNotes: (callback: () => void) => () => void;
        onRepairFolderTree: (callback: () => void) => () => void;
        onStorageInspector: (callback: () => void) => () => void;
        onFeatureFlags: (callback: () => void) => () => void;
        onSemanticIndexStatus: (callback: () => void) => () => void;
        onPrint: (callback: () => void) => () => void;
        onPresent: (callback: () => void) => () => void;
        /**
         * Broadcast to every open window (GH #72), not just the focused one —
         * the handler MUST self-filter with focusGuardedMenuHandler.
         */
        onViewItemJSON: (callback: () => void) => () => void;
        onCliInstall: (callback: () => void) => () => void;
        onCliUninstall: (callback: () => void) => () => void;
        onCliStatus: (callback: () => void) => () => void;
        onCliReinstall: (callback: () => void) => () => void;
        onInstallCliOnRemoteHost: (callback: () => void) => () => void;
        onInstallHeadlessOnRemoteHost: (callback: () => void) => () => void;
        onManageRemoteInstalls: (callback: () => void) => () => void;
        onKeyboardShortcuts: (callback: () => void) => () => void;
        onViewActivityLog: (callback: () => void) => () => void;
        /**
         * Broadcast to every open window (GH #72), not just the focused one —
         * the handler MUST self-filter with focusGuardedMenuHandler.
         */
        onNavigateBack: (callback: () => void) => () => void;
        /**
         * Broadcast to every open window (GH #72), not just the focused one —
         * the handler MUST self-filter with focusGuardedMenuHandler.
         */
        onNavigateForward: (callback: () => void) => () => void;
        /** Enable or disable a named menu item by its id in the menu template. */
        setEnabled: (id: string, enabled: boolean) => void;
        /** Notify main process of selected item type to update "View History" label. */
        notifySelectionType: (type: 'note' | 'task' | 'channel' | null) => void;
      };

      tools: {
        reindexNotes: () => Promise<{ success: boolean; error?: string }>;
        onReindexProgress: (
          callback: (data: { current: number; total: number }) => void
        ) => () => void;
        onReindexComplete: (callback: () => void) => () => void;
        onReindexError: (callback: (data: { error: string }) => void) => () => void;
        reindexEmbeddings: () => Promise<{
          success: boolean;
          indexed: number;
          errors: number;
          total: number;
          withContent: number;
          error?: string;
        }>;
        embeddingStats: () => Promise<{
          embeddedNoteCount: number;
          totalSectionCount: number;
          modelVersion: string;
        }>;
        onEmbeddingProgress: (
          callback: (data: { current: number; total: number }) => void
        ) => () => void;
        onEmbeddingComplete: (callback: (data: { indexed: number }) => void) => () => void;
      };

      cliIntegration: {
        getStatus: () => Promise<CLIStatus>;
        /** macOS/Linux: no args; Windows: pass shell types */
        install: (shells?: ShellType[]) => Promise<CLIInstallResult>;
        /** macOS/Linux: no args; Windows: pass shell types */
        uninstall: (shells?: ShellType[]) => Promise<CLIUninstallResult>;
        /** macOS/Linux only: re-apply the wrapper script even when already installed */
        reinstall: () => Promise<CLIInstallResult>;
        /** Windows only */
        getShells: () => Promise<ShellInfo[]>;
        /** Windows only */
        getConfig: (shell: ShellType) => Promise<CLIConfig>;
      };

      remoteCliInstall: {
        install: (request: {
          sshHost: string;
          sshOpts?: string[];
          repoRoot?: string | null;
          force?: boolean;
        }) => Promise<{ success: boolean; error?: string }>;
        onProgress: (callback: (progress: { line: string; error?: boolean }) => void) => () => void;
      };

      remoteHeadlessInstall: {
        install: (request: {
          sshHost: string;
          sshOpts?: string[];
          repoRoot?: string | null;
          profile?: string;
          profileId?: string;
        }) => Promise<{ success: boolean; error?: string }>;
        onProgress: (callback: (progress: { line: string; error?: boolean }) => void) => () => void;
      };

      remoteInstallManagement: {
        list: () => Promise<{ installs: RemoteInstallRecord[] }>;
        upgrade: (id: string) => Promise<{ success: boolean; error?: string }>;
        remove: (id: string) => Promise<{ success: boolean; error?: string }>;
        getStale: () => Promise<{ installs: RemoteInstallRecord[] }>;
        snooze: (id: string) => Promise<{ success: boolean; error?: string }>;
      };

      smartFolder: {
        list: (sdId: string) => Promise<SmartFolderCacheData[]>;
        listAll: () => Promise<SmartFolderCacheData[]>;
        get: (id: string) => Promise<SmartFolderCacheData | null>;
        create: (
          sdId: string,
          name: string,
          icon: string,
          filter: FilterConfig,
          sort: SortConfig
        ) => Promise<SmartFolderData>;
        update: (
          id: string,
          sdId: string,
          updates: {
            name?: string;
            icon?: string;
            filter?: FilterConfig;
            sort?: SortConfig;
          }
        ) => Promise<void>;
        delete: (id: string, sdId: string) => Promise<void>;
        query: (id: string, limit?: number) => Promise<Record<string, unknown>[]>;
        count: (id: string) => Promise<number>;
        updatePosition: (
          smartFolderId: string,
          sdId: string,
          itemId: string,
          itemType: string,
          position: string
        ) => Promise<void>;
        duplicate: (id: string, sdId: string) => Promise<SmartFolderData>;
        reorder: (sdId: string, folderIds: string[]) => Promise<void>;
        queryDirect: (
          filter: FilterConfig,
          sort: SortConfig,
          limit?: number
        ) => Promise<Record<string, unknown>[]>;
        countDirect: (filter: FilterConfig, sort: SortConfig) => Promise<number>;
        onUpdated: (
          callback: (data: { sdId: string; operation: string; smartFolderId: string }) => void
        ) => () => void;
        onReordered: (
          callback: (data: { sdId: string; folderIds: string[] }) => void
        ) => () => void;
      };

      reference: {
        create: (
          sdId: string,
          input: CreateReferenceCacheInput
        ) => Promise<ReferenceCacheData | null>;
        update: (
          sdId: string,
          referenceId: string,
          updates: UpdateReferenceCacheInput
        ) => Promise<void>;
        delete: (sdId: string, referenceId: string) => Promise<void>;
        get: (referenceId: string) => Promise<ReferenceCacheData | null>;
        listBySD: (
          sdId: string,
          options?: { includeDeleted?: boolean }
        ) => Promise<ReferenceCacheData[]>;
        getByCitekey: (sdId: string, citekey: string) => Promise<ReferenceCacheData | null>;
        getByDoi: (sdId: string, doi: string) => Promise<ReferenceCacheData | null>;
        onUpdated: (
          callback: (data: { sdId: string; operation: string; referenceId: string }) => void
        ) => () => void;
      };

      bibtex: {
        getSettings: (sdId: string) => Promise<{ bibPath: string | null; citationStyle: string }>;
        setSettings: (
          sdId: string,
          bibPath: string | null,
          citationStyle?: string
        ) => Promise<void>;
        selectFile: (defaultPath?: string) => Promise<string | null>;
        reload: (sdId: string) => Promise<void>;
        lookupDOI: (doi: string) => Promise<CrossRefResult | null>;
      };

      export: {
        selectDirectory: () => Promise<string | null>;
        writeFile: (
          filePath: string,
          content: string
        ) => Promise<{ success: boolean; error?: string }>;
        createDirectory: (dirPath: string) => Promise<{ success: boolean; error?: string }>;
        getNotesForExport: (noteIds: string[]) => Promise<NoteForExport[]>;
        getTasksForExport: (taskIds: string[]) => Promise<TaskForExport[]>;
        showCompletionMessage: (
          exportedCount: number,
          skippedCount: number,
          destinationPath: string,
          errors: string[]
        ) => Promise<void>;
        copyImageFile: (
          sdId: string,
          imageId: string,
          destPath: string
        ) => Promise<{ success: boolean; error?: string; extension?: string }>;
        getFolderPath: (folderId: string | null) => Promise<string | null>;
        noteToDocx: (
          noteId: string,
          sdId: string
        ) => Promise<{ success: boolean; error?: string } | null>;
        notesToDocx: (noteIds: string[]) => Promise<{
          success: boolean;
          exportedCount: number;
          errors: string[];
        } | null>;
      };

      import: {
        selectSource: (type: 'file' | 'folder') => Promise<string | null>;
        scanSource: (sourcePath: string) => Promise<{
          success: boolean;
          result?: ImportScanResult;
          error?: string;
        }>;
        execute: (
          sourcePath: string,
          options: {
            sdId: string;
            targetFolderId: string | null;
            folderMode: 'preserve' | 'container' | 'flatten';
            containerName?: string;
            duplicateHandling: 'rename' | 'skip';
          }
        ) => Promise<ImportResult>;
        cancel: () => Promise<{ success: boolean }>;
        getPendingOpenFile: () => Promise<string | null>;
        onOpenFile: (callback: (filePath: string) => void) => () => void;
        onProgress: (callback: (progress: ImportProgress) => void) => () => void;
      };

      testing: {
        createWindow: (options?: {
          noteId?: string;
          headingId?: string;
          minimal?: boolean;
        }) => Promise<void>;
        setNoteTimestamp: (
          noteId: string,
          field: 'created' | 'modified' | 'deleted_at',
          timestamp: number
        ) => Promise<void>;
        getAllTags: () => Promise<{ id: string; name: string }[]>;
        getTagsForNote: (noteId: string) => Promise<{ id: string; name: string }[]>;
        getNoteById: (noteId: string) => Promise<TestingNote | null>;
        onFileWatcherEvent: (
          callback: (data: {
            sdId: string;
            filename: string;
            type: string;
            gracePeriodActive: boolean;
          }) => void
        ) => () => void;
        onGracePeriodEnded: (callback: (data: { sdId: string }) => void) => () => void;
        onActivitySyncComplete: (
          callback: (data: { sdId: string; noteIds: string[] }) => void
        ) => () => void;
        onActivityWatcherDebug: (
          callback: (data: {
            sdId: string;
            filename: string;
            reason: string;
            instanceId?: string;
          }) => void
        ) => () => void;
        onInitialSyncComplete: (callback: (data: { sdId: string }) => void) => () => void;
        onAllInitialSyncsComplete: (callback: () => void) => () => void;
        getGracePeriodEndedSdIds: () => Promise<string[]>;
      };

      app: {
        getInfo: () => Promise<AppInfo>;
        /** Signal that the renderer has finished initial load and is ready */
        signalReady: () => void;
        /** Claim the startup tip slot — only the first window per session gets true. */
        claimStartupTip: () => Promise<boolean>;
        /** Claim the What's New slot — only the first window per session gets true. */
        claimStartupWhatsNew: () => Promise<boolean>;
        /** Claim the remote-install upgrade-nag slot — only the first window per session gets true. */
        claimStartupRemoteInstallNag: () => Promise<boolean>;
        /** Listen for Help > Show Tip menu item. Returns cleanup function. */
        onShowTip: (callback: () => void) => () => void;
      };

      shell: {
        openExternal: (url: string) => Promise<void>;
        openPath: (path: string) => Promise<string>;
      };

      clipboard: {
        writeText: (text: string) => Promise<void>;
        readText: () => Promise<string>;
        writeRich: (html: string, text: string) => Promise<void>;
      };

      windowState: {
        reportCurrentNote: (windowId: string, noteId: string, sdId?: string) => Promise<void>;
        reportCurrentTask: (windowId: string, taskId: string, sdId?: string) => Promise<void>;
        reportEditorState: (windowId: string, editorState: EditorState) => Promise<void>;
        reportPanelLayout: (windowId: string, panelLayout: PanelLayout) => Promise<void>;
        getSavedState: (windowId: string) => Promise<SavedWindowState | null>;
        reportVisibleNotes: (windowId: string, notes: VisibleNoteEntry[]) => Promise<void>;
        reportVisibleTasks: (windowId: string, tasks: VisibleTaskEntry[]) => Promise<void>;
      };

      windows: {
        list: () => Promise<
          {
            id: number;
            title: string;
            kind: 'main' | 'note' | 'project' | 'attachments';
            focused: boolean;
          }[]
        >;
        raise: (id: number) => Promise<boolean>;
      };

      window: {
        onWindowConfigure: (
          callback: (
            config: import('../../../preload/api/window-api').WindowConfig,
            ack: () => void
          ) => void
        ) => () => void;
        openNoteInfo: (noteId: string) => Promise<{ success: boolean; error?: string }>;
        openStorageInspector: (
          sdId: string,
          sdPath: string,
          sdName: string
        ) => Promise<{ success: boolean; error?: string }>;
        openPrintPreview: (noteId: string) => Promise<{ success: boolean; error?: string }>;
        openPrintPreviewForTask: (taskId: string) => Promise<{ success: boolean; error?: string }>;
        openPresentation: (noteId: string) => Promise<{ success: boolean; error?: string }>;
        openSpeakerNotes: (noteId: string) => Promise<{ success: boolean; error?: string }>;
        presentationSlideChanged: (noteId: string, slideIndex: number) => Promise<void>;
        getPresentationCurrentSlide: (noteId: string) => Promise<number>;
        onPresentationSlideChanged: (
          callback: (noteId: string, slideIndex: number) => void
        ) => () => void;
        openJSONViewer: (
          json: unknown,
          noteTitle: string
        ) => Promise<{ success: boolean; error?: string }>;
        openNoteInNewWindow: (noteId: string) => Promise<{ success: boolean; error?: string }>;
        openTaskInNewWindow: (taskId: string) => Promise<{ success: boolean; error?: string }>;
        newTab: () => Promise<void>;
        openNoteInNewTab: (
          noteId: string,
          minimal?: boolean
        ) => Promise<{ success: boolean; error?: string }>;
        openTaskInNewTab: (
          taskId: string,
          minimal?: boolean
        ) => Promise<{ success: boolean; error?: string }>;
      };

      inspector: {
        listSDContents: (sdPath: string) => Promise<{
          root: string;
          children: StorageChild[];
          error?: string;
        }>;
        readFileInfo: (
          sdPath: string,
          relativePath: string
        ) => Promise<{
          path: string;
          type: StorageFileType;
          size: number;
          modified: Date;
          data: Uint8Array;
          error?: string;
        }>;
        parseFile: (
          data: Uint8Array,
          type: StorageFileType
        ) => Promise<{
          type: StorageFileType;
          crdtLog?: {
            fields: ParseField[];
            records: CRDTLogRecord[];
            error?: string;
          };
          snapshot?: {
            fields: ParseField[];
            vectorClockEntries: VectorClockEntry[];
            documentStateOffset: number;
            documentStateSize: number;
            complete: boolean;
            error?: string;
          };
          error?: string;
        }>;
      };

      image: {
        save: (
          sdId: string,
          data: Uint8Array,
          mimeType: string
        ) => Promise<{ imageId: string; filename: string }>;
        getDataUrl: (sdId: string, imageId: string) => Promise<string | null>;
        getPath: (sdId: string, imageId: string) => Promise<string | null>;
        delete: (sdId: string, imageId: string) => Promise<void>;
        exists: (sdId: string, imageId: string) => Promise<boolean>;
        getMetadata: (imageId: string) => Promise<ImageMetadata | null>;
        list: (sdId: string) => Promise<ImageMetadata[]>;
        getStorageStats: (sdId: string) => Promise<ImageStorageStats>;
        pickAndSave: (sdId: string) => Promise<string[]>;
        downloadAndSave: (sdId: string, url: string) => Promise<string>;
        copyToClipboard: (sdId: string, imageId: string) => Promise<void>;
        saveAs: (sdId: string, imageId: string) => Promise<string | null>;
        openExternal: (sdId: string, imageId: string) => Promise<void>;
        copyToSD: (
          sourceSdId: string,
          targetSdId: string,
          imageId: string
        ) => Promise<ImageCopyResult>;
        onAvailable: (listener: (event: ImageAvailableEvent) => void) => () => void;
      };

      thumbnail: {
        get: (sdId: string, imageId: string) => Promise<ThumbnailInfo | null>;
        getDataUrl: (sdId: string, imageId: string) => Promise<string | null>;
        exists: (sdId: string, imageId: string) => Promise<boolean>;
        delete: (sdId: string, imageId: string) => Promise<void>;
        generate: (sdId: string, imageId: string) => Promise<ThumbnailInfo | null>;
      };

      media: {
        saveForNote: (
          sdId: string,
          noteId: string,
          data: Uint8Array,
          mimeType: string,
          originalFilename: string
        ) => Promise<MediaSaveResult>;
        saveForTask: (
          sdId: string,
          taskId: string,
          data: Uint8Array,
          mimeType: string,
          originalFilename: string
        ) => Promise<MediaSaveResult>;
        saveForChannel: (
          sdId: string,
          channelId: string,
          data: Uint8Array,
          mimeType: string,
          originalFilename: string
        ) => Promise<MediaSaveResult>;
        getDataUrlForNote: (
          sdId: string,
          noteId: string,
          attachmentId: string | number,
          mimeType: string
        ) => Promise<string | null>;
        getDataUrlForTask: (
          sdId: string,
          taskId: string,
          attachmentId: string | number,
          mimeType: string
        ) => Promise<string | null>;
        getDataUrlForChannel: (
          sdId: string,
          channelId: string,
          attachmentId: string | number,
          mimeType: string
        ) => Promise<string | null>;
        getPathForNote: (
          sdId: string,
          noteId: string,
          attachmentId: string | number,
          mimeType: string
        ) => Promise<string | null>;
        getPathForTask: (
          sdId: string,
          taskId: string,
          attachmentId: string | number,
          mimeType: string
        ) => Promise<string | null>;
        getPathForChannel: (
          sdId: string,
          channelId: string,
          attachmentId: string | number,
          mimeType: string
        ) => Promise<string | null>;
        listForNote: (sdId: string, noteId: string) => Promise<MediaListItem[]>;
        listForTask: (sdId: string, taskId: string) => Promise<MediaListItem[]>;
        listForChannel: (sdId: string, channelId: string) => Promise<MediaListItem[]>;
        deleteForNote: (
          sdId: string,
          noteId: string,
          ordinal: number,
          mimeType: string
        ) => Promise<void>;
        deleteForTask: (
          sdId: string,
          taskId: string,
          ordinal: number,
          mimeType: string
        ) => Promise<void>;
        deleteForChannel: (
          sdId: string,
          channelId: string,
          ordinal: number,
          mimeType: string
        ) => Promise<void>;
        getByRef: (sdId: string, mediaRef: string) => Promise<MediaRefResult | null>;
        pickAndSaveForNote: (sdId: string, noteId: string) => Promise<string[]>;
        pickAndSaveForTask: (sdId: string, taskId: string) => Promise<string[]>;
        pickAndSaveForChannel: (sdId: string, channelId: string) => Promise<string[]>;
        downloadAndSaveForNote: (sdId: string, noteId: string, url: string) => Promise<string>;
      };

      attachmentBrowser: {
        search: (query?: AttachmentBrowseQuery) => Promise<AttachmentBrowseResult>;
        openOwner: (itemId: string) => Promise<{ success: boolean; error?: string }>;
        exportImage: (attachmentId: string) => Promise<string | null>;
        getImageThumbnail: (attachmentId: string) => Promise<string | null>;
      };

      attachment: {
        getPdfPath: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string,
          attachmentId: string
        ) => Promise<string | null>;
        getPdfData: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string,
          attachmentId: string
        ) => Promise<Uint8Array | null>;
        getThumbnailPath: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string,
          attachmentId: string
        ) => Promise<string | null>;
        getThumbnailDataUrl: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string,
          attachmentId: string
        ) => Promise<string | null>;
        addPdf: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string,
          filePath: string
        ) => Promise<{
          attachmentId: string;
          filename: string;
          metadataFilename: string;
          pageCount: number | null;
          pdfTitle: string | null;
          pdfAuthor: string | null;
        }>;
        pickAndAddPdf: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string
        ) => Promise<{
          attachmentId: string;
          filename: string;
          metadataFilename: string;
          pageCount: number | null;
          pdfTitle: string | null;
          pdfAuthor: string | null;
        } | null>;
        exportPdf: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string,
          attachmentId: string
        ) => Promise<boolean>;
        deletePdf: (attachmentId: string) => Promise<void>;
        // Video methods
        getVideoPath: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string,
          attachmentId: string
        ) => Promise<string | null>;
        getVideoThumbnailDataUrl: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string,
          attachmentId: string
        ) => Promise<string | null>;
        addVideo: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string,
          filePath: string
        ) => Promise<{
          attachmentId: string;
          filename: string;
          metadataFilename: string;
          width: number | null;
          height: number | null;
          duration: number | null;
          codec: string | null;
        }>;
        pickAndAddVideo: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string
        ) => Promise<{
          attachmentId: string;
          filename: string;
          metadataFilename: string;
          width: number | null;
          height: number | null;
          duration: number | null;
          codec: string | null;
        } | null>;
        exportVideo: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string,
          attachmentId: string
        ) => Promise<boolean>;
        deleteVideo: (attachmentId: string) => Promise<void>;
        // File attachment methods
        addFile: (
          itemType: 'note' | 'task' | 'channel',
          itemId: string,
          sdId: string,
          sourcePath: string,
          mimeType: string
        ) => Promise<{
          attachmentId: string;
          filename: string;
          metadataFilename: string;
          mimeType: string;
          size: number;
        }>;
        pickAndAddFile: (
          itemType: 'note' | 'task' | 'channel',
          itemId: string,
          sdId: string
        ) => Promise<{
          attachmentId: string;
          filename: string;
          metadataFilename: string;
          mimeType: string;
          size: number;
        } | null>;
        getFilePath: (
          itemType: 'note' | 'task' | 'channel',
          itemId: string,
          sdId: string,
          attachmentId: string
        ) => Promise<string | null>;
        exportFile: (
          itemType: 'note' | 'task' | 'channel',
          itemId: string,
          sdId: string,
          attachmentId: string
        ) => Promise<boolean>;
        deleteFile: (attachmentId: string) => Promise<void>;
        getPendingDois: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string
        ) => Promise<{ attachmentId: string; dois: string[] }[]>;
        clearDois: (attachmentId: string) => Promise<void>;
        forceReOcr: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string,
          attachmentId: string
        ) => Promise<void>;
        onOcrDoisDetected: (
          callback: (data: { noteId: string; attachmentId: string; dois: string[] }) => void
        ) => () => void;
        listAttachments: (
          itemType: 'note' | 'task',
          itemId: string,
          sdId: string
        ) => Promise<
          Array<{
            id: string;
            sdId: string;
            itemId: string | null;
            filename: string;
            mimeType: string;
            type: string;
            size: number;
            created: number;
            deletedAt: number | null;
            width: number | null;
            height: number | null;
            pageCount: number | null;
            pdfTitle: string | null;
            pdfAuthor: string | null;
            duration: number | null;
            codec: string | null;
          }>
        >;
      };

      comment: {
        getThreads: (noteId: string) => Promise<CommentThread[]>;
        addThread: (
          noteId: string,
          thread: CommentThreadInput
        ) => Promise<{ success: boolean; threadId?: string; error?: string }>;
        updateThread: (
          noteId: string,
          threadId: string,
          updates: {
            content?: string;
            contentJson?: string;
            resolved?: boolean;
            resolvedBy?: string;
            resolvedAt?: number;
          }
        ) => Promise<{ success: boolean; error?: string }>;
        deleteThread: (
          noteId: string,
          threadId: string
        ) => Promise<{ success: boolean; error?: string }>;
        addReply: (
          noteId: string,
          threadId: string,
          reply: CommentReplyInput
        ) => Promise<{ success: boolean; replyId?: string; error?: string }>;
        getReplies: (noteId: string, threadId: string) => Promise<CommentReply[]>;
        updateReply: (
          noteId: string,
          threadId: string,
          replyId: string,
          updates: { content?: string; contentJson?: string }
        ) => Promise<{ success: boolean; error?: string }>;
        deleteReply: (
          noteId: string,
          threadId: string,
          replyId: string
        ) => Promise<{ success: boolean; error?: string }>;
        getReactions: (noteId: string, threadId: string) => Promise<CommentReaction[]>;
        addReaction: (
          noteId: string,
          threadId: string,
          reaction: CommentReactionInput
        ) => Promise<{ success: boolean; reactionId?: string; error?: string }>;
        removeReaction: (
          noteId: string,
          threadId: string,
          reactionId: string
        ) => Promise<{ success: boolean; error?: string }>;
        onThreadAdded: (callback: (noteId: string, threadId: string) => void) => () => void;
        onThreadUpdated: (callback: (noteId: string, threadId: string) => void) => () => void;
        onThreadDeleted: (callback: (noteId: string, threadId: string) => void) => () => void;
        onReplyAdded: (
          callback: (noteId: string, threadId: string, replyId: string) => void
        ) => () => void;
        onReplyUpdated: (
          callback: (noteId: string, threadId: string, replyId: string) => void
        ) => () => void;
        onReplyDeleted: (
          callback: (noteId: string, threadId: string, replyId: string) => void
        ) => () => void;
        onReactionAdded: (
          callback: (noteId: string, threadId: string, reactionId: string) => void
        ) => () => void;
        onReactionRemoved: (
          callback: (noteId: string, threadId: string, reactionId: string) => void
        ) => () => void;
      };

      mention: {
        getUsers: () => Promise<MentionUser[]>;
      };

      chatChannel: {
        create: (
          sdId: string,
          name: string,
          participants?: string[]
        ) => Promise<{
          success: boolean;
          channelId?: string;
          channel?: ChatChannelResponse;
          error?: string;
        }>;
        list: (sdId: string) => Promise<ChatChannelResponse[]>;
        listDeleted: (sdId: string) => Promise<ChatChannelResponse[]>;
        get: (channelId: string) => Promise<ChatChannelResponse | null>;
        getReadState: (
          channelId: string
        ) => Promise<{ lastReadCreated: number; lastReadMessageId: string | null }>;
        markChannelRead: (channelId: string) => Promise<void>;
        getUnreadChannelIds: (sdId: string) => Promise<string[]>;
        getThreads: (sdId: string, profileId: string) => Promise<ChatThreadSummaryResponse[]>;
        markThreadRead: (messageId: string) => Promise<void>;
        getMessages: (
          channelId: string,
          options?: { since?: string; limit?: number }
        ) => Promise<{ messages: ChatMessageResponse[]; nextCursor: string | null }>;
        postMessage: (
          channelId: string,
          input: ChatAuthorInput & { content: string; format?: string }
        ) => Promise<{
          success: boolean;
          messageId?: string;
          message?: ChatMessageResponse;
          error?: string;
        }>;
        addReply: (
          channelId: string,
          messageId: string,
          input: ChatAuthorInput & { content: string; format?: string }
        ) => Promise<{
          success: boolean;
          replyId?: string;
          reply?: ChatMessageReplyResponse;
          error?: string;
        }>;
        addReaction: (
          channelId: string,
          messageId: string,
          input: Pick<ChatAuthorInput, 'authorId' | 'authorName'> & {
            emoji: string;
            targetType?: 'message' | 'reply';
            targetId?: string;
          }
        ) => Promise<{
          success: boolean;
          reactionId?: string;
          reaction?: ChatMessageReactionResponse;
          error?: string;
        }>;
        removeReaction: (
          channelId: string,
          messageId: string,
          reactionId: string
        ) => Promise<{ success: boolean; error?: string }>;
        editMessage: (
          channelId: string,
          messageId: string,
          input: { content: string; format?: string }
        ) => Promise<{
          success: boolean;
          message?: ChatMessageResponse;
          error?: string;
        }>;
        deleteMessage: (
          channelId: string,
          messageId: string
        ) => Promise<{
          success: boolean;
          message?: ChatMessageResponse;
          error?: string;
        }>;
        refreshPendingLink: (
          channelId: string,
          messageId: string,
          link: { itemType: 'note' | 'task' | 'folder'; itemId: string }
        ) => Promise<{
          success: boolean;
          message?: ChatMessageResponse;
          error?: string;
        }>;
        update: (
          channelId: string,
          updates: { name?: string; description?: string | null }
        ) => Promise<{ success: boolean; channel?: ChatChannelResponse; error?: string }>;
        delete: (
          channelId: string
        ) => Promise<{ success: boolean; channel?: ChatChannelResponse; error?: string }>;
        restore: (
          channelId: string
        ) => Promise<{ success: boolean; channel?: ChatChannelResponse; error?: string }>;
        purge: (channelId: string) => Promise<{ success: boolean; error?: string }>;
        onCreated: (callback: (channelId: string, sdId: string) => void) => () => void;
        onDeleted: (callback: (channelId: string, sdId: string) => void) => () => void;
        onRestored: (callback: (channelId: string, sdId: string) => void) => () => void;
        onUpdated: (callback: (channelId: string, sdId: string) => void) => () => void;
        onMessageAdded: (
          callback: (channelId: string, messageId: string, sdId: string) => void
        ) => () => void;
        onReadStateChanged: (callback: (channelId: string, sdId: string) => void) => () => void;
        onThreadReadStateChanged: (
          callback: (messageId: string, sdId: string | null) => void
        ) => () => void;
        onReplyAdded: (
          callback: (channelId: string, messageId: string, replyId: string, sdId: string) => void
        ) => () => void;
        onReactionAdded: (
          callback: (channelId: string, messageId: string, reactionId: string) => void
        ) => () => void;
        onReactionRemoved: (
          callback: (channelId: string, messageId: string, reactionId: string) => void
        ) => () => void;
        onPermanentDeleted: (callback: (channelId: string) => void) => () => void;
        onMessageEdited: (callback: (channelId: string, messageId: string) => void) => () => void;
        onMessageDeleted: (callback: (channelId: string, messageId: string) => void) => () => void;
        onSyncUpdated: (callback: (channelId: string, sdId: string) => void) => () => void;
      };

      chatChannelHistory: {
        getSessions: (channelId: string) => Promise<ChannelHistorySession[]>;
        computeDiff: (
          channelId: string,
          pointA: { timestamp: number },
          pointB: { timestamp: number }
        ) => Promise<HistoryDiffResult>;
        createTag: (
          channelId: string,
          name: string,
          stateVector: Uint8Array,
          historyTimestamp?: number
        ) => Promise<string>;
        getTags: (channelId: string) => Promise<RevisionTag[]>;
        updateTag: (channelId: string, tagId: string, name: string) => Promise<void>;
        deleteTag: (channelId: string, tagId: string) => Promise<void>;
      };

      user: {
        getCurrentProfile: () => Promise<UserProfile>;
        getProfileMode: () => Promise<'local' | 'cloud' | 'paranoid' | 'custom'>;
        onProfileChanged: (callback: (profile: UserProfile) => void) => () => void;
      };

      theme: {
        set: (
          presetId: 'light' | 'vs-code-dark' | 'github-dark' | 'warm-dark' | 'high-contrast'
        ) => Promise<void>;
        onChanged: (
          callback: (
            presetId: 'light' | 'vs-code-dark' | 'github-dark' | 'warm-dark' | 'high-contrast'
          ) => void
        ) => () => void;
      };

      checkboxSettings: {
        onChanged: (callback: () => void) => () => void;
      };

      fontSettings: {
        set: (fontFamily: FontFamily) => Promise<void>;
        onChanged: (callback: (fontFamily: FontFamily) => void) => () => void;
      };

      pageWidth: {
        setItem: (itemId: string, width: 'normal' | 'wide') => Promise<void>;
        setDefault: (width: 'normal' | 'wide') => Promise<void>;
        onChanged: (
          callback: (data: { itemId: string | null; width: 'normal' | 'wide' }) => void
        ) => () => void;
      };

      spellcheckSettings: {
        onChanged: (callback: () => void) => () => void;
        onDictionaryChanged: (callback: () => void) => () => void;
        isWordMisspelled: (word: string) => boolean;
        getWordSuggestions: (word: string) => string[];
        addWordToDictionary: (word: string) => Promise<void>;
        removeWordFromDictionary: (word: string) => Promise<void>;
        listDictionaryWords: () => Promise<string[]>;
        ignoreWord: (word: string) => Promise<void>;
      };

      featureFlags: {
        getAll: () => Promise<FeatureFlagInfo[]>;
        get: (flag: FeatureFlag) => Promise<boolean>;
        set: (
          flag: FeatureFlag,
          enabled: boolean
        ) => Promise<{ success: boolean; requiresRestart: boolean }>;
        onChange: (callback: (data: { flag: FeatureFlag; enabled: boolean }) => void) => () => void;
      };

      oembed: {
        unfurl: (
          url: string,
          options?: {
            maxWidth?: number;
            maxHeight?: number;
            skipCache?: boolean;
            skipDiscovery?: boolean;
          }
        ) => Promise<{
          success: boolean;
          data?: OEmbedData;
          error?: string;
          errorType?: string;
          fromCache?: boolean;
        }>;
        refresh: (url: string) => Promise<{
          success: boolean;
          data?: OEmbedData;
          error?: string;
          errorType?: string;
          fromCache?: boolean;
        }>;
        clearCache: (url?: string) => Promise<void>;
        getCacheStats: () => Promise<OEmbedCacheStats | null>;
        getFavicon: (domain: string) => Promise<string | null>;
        debug: {
          listFavicons: () => Promise<CachedFavicon[]>;
          listThumbnails: () => Promise<CachedThumbnail[]>;
          listFetchCache: () => Promise<CachedFetchEntry[]>;
          deleteFavicon: (domain: string) => Promise<void>;
          deleteThumbnail: (url: string) => Promise<void>;
          clearAllFavicons: () => Promise<void>;
          clearAllThumbnails: () => Promise<void>;
        };
      };

      task: {
        create: (input: {
          title: string;
          projectId: string;
          folderId?: string | null;
          priority?: 1 | 2 | 3 | 4 | 5;
          typeId?: string | null;
          typeIds?: string[];
          color?: string | null;
          parentTaskId?: string | null;
        }) => Promise<TaskCache>;
        /**
         * Duplicate a task. Returns the newly created TaskCache.
         * Title: "Copy of X" for normal tasks; strips "TEMPLATE: " prefix for template tasks.
         * Relationships (blockers, discovered-from) are NOT copied.
         */
        duplicate: (taskId: string) => Promise<TaskCache>;
        get: (taskId: string) => Promise<TaskCache | null>;
        findByIdPrefix: (partialId: string, limit?: number) => Promise<TaskCache[]>;
        getBySlug: (
          projectSlugPrefix: string,
          partialId: string
        ) => Promise<{ task: TaskCache; exactMatch: boolean } | null>;
        /**
         * Resolve a bare "PROJECT-partialId" ticket-slug candidate (gh#130 ticket autolink)
         * against real tasks. Unlike getBySlug above, returns every matching task - not just
         * the first - so callers can distinguish none/exact/ambiguous and, for ambiguous,
         * offer every candidate.
         */
        resolveSlugPrefix: (
          projectSlugPrefix: string,
          partialId: string
        ) => Promise<{
          type: 'exact' | 'ambiguous' | 'not_found';
          matches: Array<{
            taskId: string;
            title: string;
            slug: { full: string; short: string; uniquePrefix: string; rest: string };
          }>;
        }>;
        update: (
          taskId: string,
          updates: {
            title?: string;
            folderId?: string | null;
            stateId?: string;
            priority?: 1 | 2 | 3 | 4 | 5;
            typeId?: string | null;
            typeIds?: string[];
            color?: string | null;
            projectId?: string;
            parentTaskId?: string | null;
            position?: string | null;
            listPosition?: string | null;
            folderListPosition?: string | null;
          }
        ) => Promise<TaskCache>;
        delete: (taskId: string) => Promise<void>;
        move: (taskId: string, newFolderId: string | null) => Promise<void>;
        moveToProject: (
          taskId: string,
          targetProjectId: string,
          overrides?: { stateId?: string; typeId?: string | null }
        ) => Promise<TaskCache>;
        permanentDelete: (taskId: string) => Promise<void>;
        emptyTrash: (sdId: string) => Promise<number>;
        getDeletedTaskCount: (sdId: string) => Promise<number>;
        list: (filter?: TaskFilter) => Promise<TaskCache[]>;
        listByProject: (
          projectId: string,
          filter?: Omit<TaskFilter, 'projectId'>
        ) => Promise<TaskCache[]>;
        search: (query: string, filter?: TaskFilter) => Promise<TaskCache[]>;
        getReadyTasks: (filter?: TaskFilter) => Promise<TaskCache[]>;
        getChildren: (parentTaskId: string) => Promise<TaskCache[]>;
        getParent: (taskId: string) => Promise<TaskCache | null>;
        updateState: (taskId: string, stateId: string) => Promise<TaskCache>;
        updatePriority: (taskId: string, priority: 1 | 2 | 3 | 4 | 5) => Promise<TaskCache>;
        addBlocker: (taskId: string, blockerTaskId: string) => Promise<void>;
        removeBlocker: (taskId: string, blockerTaskId: string) => Promise<void>;
        getBlockers: (taskId: string) => Promise<TaskCache[]>;
        getBlockedBy: (taskId: string) => Promise<TaskCache[]>;
        addDiscoveredFrom: (taskId: string, sourceTaskId: string) => Promise<void>;
        removeDiscoveredFrom: (taskId: string, sourceTaskId: string) => Promise<void>;
        getDiscoveredFrom: (taskId: string) => Promise<TaskCache[]>;
        onCreated: (
          callback: (data: { task: TaskCache; projectId: string; folderId: string | null }) => void
        ) => () => void;
        onUpdated: (
          callback: (data: {
            task: TaskCache;
            projectId: string;
            updates: {
              title?: string;
              folderId?: string | null;
              stateId?: string;
              priority?: 1 | 2 | 3 | 4 | 5;
              typeId?: string | null;
              color?: string | null;
              projectId?: string;
              parentTaskId?: string | null;
            };
          }) => void
        ) => () => void;
        onDeleted: (
          callback: (data: { taskId: string; projectId: string; folderId: string | null }) => void
        ) => () => void;
        onMoved: (
          callback: (data: {
            taskId: string;
            oldFolderId: string | null;
            newFolderId: string | null;
          }) => void
        ) => () => void;
        onPermanentDeleted: (callback: (taskId: string) => void) => () => void;
        onStateChanged: (
          callback: (data: { task: TaskCache; projectId: string; newStateId: string }) => void
        ) => () => void;
        onPriorityChanged: (
          callback: (data: {
            task: TaskCache;
            projectId: string;
            newPriority: 1 | 2 | 3 | 4 | 5;
          }) => void
        ) => () => void;
        onBlockerAdded: (
          callback: (data: { taskId: string; blockerTaskId: string; task: TaskCache }) => void
        ) => () => void;
        onBlockerRemoved: (
          callback: (data: { taskId: string; blockerTaskId: string; task: TaskCache }) => void
        ) => () => void;
        onDiscoveredFromAdded: (
          callback: (data: { taskId: string; sourceTaskId: string }) => void
        ) => () => void;
        onDiscoveredFromRemoved: (
          callback: (data: { taskId: string; sourceTaskId: string }) => void
        ) => () => void;
        onSynced: (callback: (data: { task: TaskCache }) => void) => () => void;
        getExposed: (sourceTaskId: string) => Promise<TaskCache[]>;
        togglePin: (taskId: string) => Promise<void>;
        onPinned: (callback: (data: { taskId: string; pinned: boolean }) => void) => () => void;
        onMovedToProject: (
          callback: (data: { task: TaskCache; oldProjectId: string; newProjectId: string }) => void
        ) => () => void;
        onBoardPositionChanged: (
          callback: (data: {
            taskId: string;
            projectId: string;
            boardId: string;
            columnId: string;
            position: number;
          }) => void
        ) => () => void;
        onBoardPositionRemoved: (
          callback: (data: { taskId: string; boardId: string }) => void
        ) => () => void;
        setBoardPosition: (input: {
          taskId: string;
          projectId: string;
          boardId: string;
          columnId: string;
          position: number;
        }) => Promise<void>;
        removeBoardPosition: (taskId: string, boardId: string) => Promise<void>;
        getBoardPositions: (
          projectId: string,
          boardId: string
        ) => Promise<Array<{ taskId: string; columnId: string | null; position: number }>>;
        /** Fire-and-forget signal that a task was opened in the UI. */
        signalOpened: (taskId: string) => void;
      };

      project: {
        create: (input: {
          name: string;
          slugPrefix: string;
          sdId: string;
          description?: string | null;
          defaultFolderId?: string | null;
        }) => Promise<ProjectCache>;
        get: (projectId: string) => Promise<ProjectCache | null>;
        getBySlug: (sdId: string, slugPrefix: string) => Promise<ProjectCache | null>;
        update: (
          projectId: string,
          updates: {
            name?: string;
            description?: string | null;
            defaultFolderId?: string | null;
          }
        ) => Promise<ProjectCache>;
        delete: (projectId: string) => Promise<void>;
        restore: (projectId: string) => Promise<ProjectCache>;
        purge: (projectId: string) => Promise<number>;
        list: (includeDeleted?: boolean) => Promise<ProjectCache[]>;
        listBySd: (sdId: string, includeDeleted?: boolean) => Promise<ProjectCache[]>;
        reorder: (sdId: string, projectIds: string[]) => Promise<void>;
        getStates: (projectId: string) => Promise<StateConfig[]>;
        addState: (
          projectId: string,
          state: { id: string; name: string; color: string; isTerminal: boolean }
        ) => Promise<StateConfig>;
        updateState: (
          projectId: string,
          stateId: string,
          updates: { name?: string; color?: string; isTerminal?: boolean }
        ) => Promise<StateConfig>;
        removeState: (projectId: string, stateId: string) => Promise<void>;
        reorderStates: (projectId: string, stateIds: string[]) => Promise<void>;
        getTypes: (projectId: string) => Promise<TypeConfig[]>;
        addType: (
          projectId: string,
          type: { id: string; name: string; icon?: string }
        ) => Promise<TypeConfig>;
        updateType: (
          projectId: string,
          typeId: string,
          updates: { name?: string; icon?: string }
        ) => Promise<TypeConfig>;
        removeType: (projectId: string, typeId: string) => Promise<void>;
        reorderTypes: (projectId: string, typeIds: string[]) => Promise<void>;
        getBoards: (projectId: string) => Promise<KanbanBoardConfig[]>;
        getBoard: (projectId: string, boardId: string) => Promise<KanbanBoardConfig | null>;
        addBoard: (projectId: string, board: KanbanBoardConfig) => Promise<void>;
        updateBoard: (
          projectId: string,
          boardId: string,
          updates: Partial<Omit<KanbanBoardConfig, 'id'>>
        ) => Promise<KanbanBoardConfig>;
        deleteBoard: (projectId: string, boardId: string) => Promise<void>;
        getFieldVisibility: (projectId: string) => Promise<Required<TaskFieldVisibilityConfig>>;
        setFieldVisibility: (
          projectId: string,
          field: keyof TaskFieldVisibilityConfig,
          visible: boolean
        ) => Promise<Required<TaskFieldVisibilityConfig>>;
        openWindow: (projectId: string) => Promise<void>;
        openWindowWithTask: (projectId: string, taskId: string) => Promise<void>;
        closeWindow: (projectId: string) => Promise<void>;
        getViewMode: (projectId: string) => Promise<'kanban' | 'list'>;
        setViewMode: (projectId: string, viewMode: 'kanban' | 'list') => Promise<void>;
        getSelectedBoardId: (projectId: string) => Promise<string | undefined>;
        setSelectedBoardId: (projectId: string, boardId: string) => Promise<void>;
        onCreated: (
          callback: (data: { project: ProjectCache; sdId: string }) => void
        ) => () => void;
        onUpdated: (
          // CLI-server and remote-sync broadcasts omit project/updates
          callback: (data: {
            project?: ProjectCache;
            sdId: string;
            updates?: {
              name?: string;
              description?: string | null;
              defaultFolderId?: string | null;
            };
          }) => void
        ) => () => void;
        onDeleted: (callback: (data: { projectId: string; sdId: string }) => void) => () => void;
        onRestored: (
          callback: (data: { project: ProjectCache; sdId: string }) => void
        ) => () => void;
        onPurged: (
          callback: (data: { projectId: string; sdId: string; deletedTaskCount: number }) => void
        ) => () => void;
        onReordered: (
          callback: (data: { sdId: string; projectIds: string[] }) => void
        ) => () => void;
        onStateAdded: (
          callback: (data: { projectId: string; state: StateConfig }) => void
        ) => () => void;
        onStateUpdated: (
          callback: (data: {
            projectId: string;
            state: StateConfig;
            updates: { name?: string; color?: string; isTerminal?: boolean };
          }) => void
        ) => () => void;
        onStateRemoved: (
          callback: (data: { projectId: string; stateId: string }) => void
        ) => () => void;
        onStatesReordered: (
          callback: (data: { projectId: string; stateIds: string[] }) => void
        ) => () => void;
        onTypeAdded: (
          callback: (data: { projectId: string; type: TypeConfig }) => void
        ) => () => void;
        onTypeUpdated: (
          callback: (data: {
            projectId: string;
            type: TypeConfig;
            updates: { name?: string; icon?: string };
          }) => void
        ) => () => void;
        onTypeRemoved: (
          callback: (data: { projectId: string; typeId: string }) => void
        ) => () => void;
        onTypesReordered: (
          callback: (data: { projectId: string; typeIds: string[] }) => void
        ) => () => void;
        onBoardAdded: (
          callback: (data: { projectId: string; board: KanbanBoardConfig }) => void
        ) => () => void;
        onBoardUpdated: (
          callback: (data: {
            projectId: string;
            board: KanbanBoardConfig;
            updates: Partial<Omit<KanbanBoardConfig, 'id'>>;
          }) => void
        ) => () => void;
        onBoardDeleted: (
          callback: (data: { projectId: string; boardId: string }) => void
        ) => () => void;
        onFieldVisibilityChanged: (
          callback: (data: {
            projectId: string;
            fieldVisibility: Required<TaskFieldVisibilityConfig>;
          }) => void
        ) => () => void;
        onWindowOpened: (callback: (data: { projectId: string }) => void) => () => void;
        onWindowClosed: (callback: (data: { projectId: string }) => void) => () => void;
        onViewModeChanged: (
          callback: (data: { projectId: string; viewMode: 'kanban' | 'list' }) => void
        ) => () => void;
        onSelectedBoardChanged: (
          callback: (data: { projectId: string; boardId: string }) => void
        ) => () => void;
        onSelectTask: (
          callback: (data: { projectId: string; taskId: string }) => void
        ) => () => void;
      };

      cliAuth: {
        onAuthRequest: (callback: (request: CLIAuthRequest) => void) => () => void;
        approveAuthRequest: (requestId: string) => void;
        denyAuthRequest: (requestId: string) => void;
        listAuthorizations: () => Promise<CLIAuthorization[]>;
        revokeAuthorization: (cwd: string) => Promise<void>;
      };

      update: {
        checkForUpdates: () => Promise<void>;
        installUpdate: () => Promise<void>;
        onChecking: (cb: () => void) => () => void;
        onUpdateAvailable: (
          cb: (info: {
            version: string;
            releaseNotes?: string;
            manualDownloadRequired?: boolean;
          }) => void
        ) => () => void;
        onUpdateNotAvailable: (cb: (info: { version: string }) => void) => () => void;
        onDownloadProgress: (
          cb: (progress: {
            percent: number;
            bytesPerSecond: number;
            transferred: number;
            total: number;
          }) => void
        ) => () => void;
        onUpdateDownloaded: (
          cb: (info: {
            version: string;
            releaseNotes?: string;
            manualDownloadRequired?: boolean;
          }) => void
        ) => () => void;
        onUpdateError: (cb: (message: string) => void) => () => void;
      };

      /** Returns the native file system path for a dropped File object (Electron 32+) */
      getPathForFile: (file: File) => string;

      fileSizeSettings: {
        get: () => Promise<{ warnMB: number; maxMB: number }>;
        set: (settings: { warnMB?: number; maxMB?: number }) => Promise<void>;
        /**
         * The maxMB the running CLI server's body limit was sized for (fixed at
         * startup), or null if not running. Used to warn when a restart is needed.
         */
        getCliServerMaxMB: () => Promise<number | null>;
      };

      pomodoro: {
        saveSession: (session: PomodoroSession) => Promise<void>;
        getSessions: (sdId: string, limit?: number) => Promise<PomodoroSession[]>;
        showNotification: (title: string, body: string) => Promise<void>;
      };

      notificationRule: {
        listByProject: (projectId: string) => Promise<NotificationRule[]>;
        create: (input: NotificationRuleInput) => Promise<NotificationRule>;
        update: (id: string, projectId: string, patch: NotificationRuleUpdate) => Promise<void>;
        setEnabled: (id: string, projectId: string, enabled: boolean) => Promise<void>;
        remove: (id: string, projectId: string) => Promise<void>;
        onUpdated: (callback: (data: { projectId: string }) => void) => () => void;
      };

      notificationMatch: {
        listRecent: () => Promise<RecentNotificationMatchDto[]>;
      };

      license: {
        getStatus: () => Promise<LicenseStatus>;
        activate: (jwt: string) => Promise<{ success: boolean }>;
        deactivate: () => Promise<{ success: boolean }>;
        onChanged: (callback: (status: LicenseStatus) => void) => () => void;
      };

      activityLog: {
        query: (filter: ActivityLogFilter) => Promise<{ events: ActivityLogEvent[] }>;
        getStats: () => Promise<ActivityLogStats>;
      };
      mpc: {
        isAvailable: () => Promise<boolean>;
        startSync: () => Promise<void>;
        stopSync: () => Promise<void>;
        getTrustedPeers: () => Promise<TrustedPeer[]>;
        removeTrustedPeer: (instanceId: string) => Promise<void>;
        onRequestApproval: (
          callback: (peerId: string, hostname: string, sharedSdKeys: string[]) => Promise<boolean>
        ) => () => void;
        onSyncStatusChanged: (callback: (isSyncing: boolean) => void) => () => void;
        // Discovery flow (Sync Nearby UI)
        getCurrentState: () => Promise<NearbySyncState>;
        startDiscovery: () => Promise<void>;
        invitePeer: (peerId: string) => Promise<void>;
        cancelDiscovery: () => Promise<void>;
        onPeerDiscovered: (callback: (peerId: string, displayName: string) => void) => () => void;
        onPeerLost: (callback: (peerId: string) => void) => () => void;
        onNearbyStateChanged: (callback: (state: NearbySyncState) => void) => () => void;
        // Test-mode mock helpers
        testMockPeerFound: (peerId: string, displayName: string) => Promise<void>;
        testMockConnectAndSync: (peerName: string, itemsExchanged: number) => Promise<void>;
        testMockFireState: (state: NearbySyncState) => Promise<void>;
      };
    };
  }
}

interface LicenseStatus {
  active: boolean;
  email?: string;
  features?: string[];
  licenseType?: string;
  expiresAt?: number | null;
}

interface ActivityLogFilter {
  type?: string;
  typePattern?: string;
  itemType?: string;
  itemId?: string;
  source?: 'local' | 'sync';
  since?: number;
  until?: number;
  limit?: number;
  offset?: number;
}

interface ActivityLogEvent {
  type: string;
  source: 'local' | 'sync';
  timestamp: string;
  item: { type: string; id: string; slug?: string };
  payload?: Record<string, unknown>;
}

interface ActivityLogStats {
  totalCount: number;
  byType: Record<string, number>;
  oldestTimestampMs: number | null;
  newestTimestampMs: number | null;
}

export {};
