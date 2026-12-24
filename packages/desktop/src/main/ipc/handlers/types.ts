/**
 * Handler Types
 *
 * Shared types and interfaces for IPC handlers.
 */

import type { BrowserWindow } from 'electron';
import type { CRDTManager } from '../../crdt';
import type {
  Database,
  AppendLogManager,
  DeletionLogger,
  Logger,
  PollingGroupStatus,
} from '@notecove/shared';
import type { ConfigManager } from '../../config/manager';
import type { DiagnosticsManager } from '../../diagnostics-manager';
import type { SyncStatus } from '../types';
import type { OEmbedService } from '../../oembed';
import type { ProjectWindowManager } from '../../project-window-manager';
import type { SemanticSearchService } from '../../services/semantic-search';
import type { EmbeddingIndexer } from '../../services/embedding-indexer';
import type { CreateWindowOptions as WindowManagerCreateOptions } from '../../window-manager';
import type { EventBus } from '../../events/event-bus';
import type { OpenedEventDebouncer } from '../../events/opened-event-debouncer';
import type { BibTeXWatcherService } from '../../bibtex/bibtex-watcher-service';
import type { OcrQueue } from '../../services/ocr-queue';
import type { SdKeyService } from '../../storage/sd-key-service';
import type { SdLifecycle } from '../../sd-lifecycle';

/**
 * Callback type for getting deletion logger by SD
 */
type GetDeletionLoggerFn = (sdId: string) => DeletionLogger | undefined;

/**
 * Callback type for getting sync status
 */
type GetSyncStatusFn = () => SyncStatus;

/**
 * Callback type for user settings changes
 * Called when Username or UserHandle changes so profile presence can be updated
 */
type OnUserSettingsChangedFn = (key: string, value: string) => Promise<void>;

/**
 * Callback type for getting polling group status
 */
type GetPollingGroupStatusFn = () => PollingGroupStatus | null;

/**
 * Callback type for recording a recent edit to a note
 * This is used to add notes to the polling group for sync prioritization
 */
type RecordRecentEditFn = (noteId: string, sdId: string) => void;

/**
 * Active sync entry - a note currently being synced
 */
export interface ActiveSyncEntry {
  sdId: string;
  noteId: string;
}

/**
 * Callback type for getting active syncs (notes with detected changes being loaded)
 */
type GetActiveSyncsFn = () => ActiveSyncEntry[];

/**
 * Function type for creating windows
 * Returns the created BrowserWindow
 */
type CreateWindowFn = (options?: WindowManagerCreateOptions) => BrowserWindow;

/**
 * Callback when a storage directory is created
 */
type OnStorageDirCreatedFn = (sdId: string, sdPath: string) => Promise<void>;

/**
 * Callback when a storage directory is deleted
 * Used to clean up watchers, sync state, and cached presence data
 */
type OnStorageDirDeletedFn = (
  sdId: string,
  projects: { id: string; name: string }[]
) => Promise<void>;

/**
 * Dependencies required by IPC handlers
 */
export interface HandlerDependencies {
  crdtManager: CRDTManager;
  database: Database;
  configManager: ConfigManager;
  storageManager: AppendLogManager;
  diagnosticsManager: DiagnosticsManager;
  logger: Logger;
  profileId: string;
  createWindowFn?: CreateWindowFn;
  projectWindowManager?: ProjectWindowManager;
  onStorageDirCreated?: OnStorageDirCreatedFn;
  onStorageDirDeleted?: OnStorageDirDeletedFn;
  /** Per-SD encryption key service (unlock/create keys) */
  sdKeyService?: SdKeyService;
  /** Tracks which encrypted SDs are locked and performs unlock / lock transitions */
  sdLifecycle?: SdLifecycle;
  getDeletionLogger?: GetDeletionLoggerFn;
  getSyncStatus?: GetSyncStatusFn;
  onUserSettingsChanged?: OnUserSettingsChangedFn;
  getPollingGroupStatus?: GetPollingGroupStatusFn;
  recordRecentEdit?: RecordRecentEditFn;
  getActiveSyncs?: GetActiveSyncsFn;
  /** Called after theme preset is saved and broadcast, so main process can update cached window background color */
  onThemeChanged?: (presetId: string) => void;
  /** Semantic search service (available when semantic search is enabled) */
  semanticSearchService?: SemanticSearchService;
  /** Embedding indexer for computing note/task embeddings */
  embeddingIndexer?: EmbeddingIndexer;
  /**
   * Returns the best main-type window to receive a folder-navigation event.
   * If callingWindow is already a main window, returns it (preserve same-window behavior).
   * Otherwise returns the last-focused main window, or null if none exists
   * (caller should create a new main window with folderId).
   */
  getTargetMainWindowForFolderNav?: (callingWindow: BrowserWindow | null) => BrowserWindow | null;
  /** Override broadcast implementation (used in tests to capture broadcast calls) */
  broadcastToAll?: (channel: string, ...args: unknown[]) => void;
}

/**
 * Extended dependencies with runtime-initialized services
 *
 * These are created during IPCHandlers construction and passed to handler modules
 */
export interface HandlerContext extends HandlerDependencies {
  /**
   * Broadcast an event to all renderer windows and web clients
   */
  broadcastToAll: (channel: string, ...args: unknown[]) => void;

  /**
   * Typed event bus — emit structured NotecoveEvents that fan out to
   * SSE subscribers, Electron IPC, and the MCP server.
   */
  eventBus: EventBus;

  /**
   * Create a new window (required - must be provided at runtime)
   */
  createWindow: CreateWindowFn;

  /**
   * Discover an image across all registered storage directories
   */
  discoverImageAcrossSDs: (
    imageId: string,
    primarySdId: string
  ) => Promise<{
    sdId: string;
    sdPath: string;
    filename: string;
    mimeType: string;
    size: number;
  } | null>;

  /**
   * oEmbed service for link unfurling (optional - created lazily)
   */
  oembedService?: OEmbedService;

  /**
   * BibTeX watcher service — watches .bib files and triggers import/export
   */
  bibTeXWatcher: BibTeXWatcherService;

  /**
   * Debouncer for note.opened / task.opened events — shared between the IPC
   * handler (UI opens) and the CLI /cli/open endpoint so both paths respect
   * the 5-minute window.
   */
  openedEventDebouncer: OpenedEventDebouncer;

  /**
   * Background OCR queue for PDF text extraction (optional — may not be initialized yet)
   */
  ocrQueue?: OcrQueue;
}
