/**
 * IPC Handlers - Main Entry Point
 *
 * This module provides a central facade for all IPC handlers.
 * It coordinates initialization, registration, and cleanup of all handler modules.
 */

import { isSdPathLocked } from '../../storage/sd-file-system';
import { safeBroadcast } from '../../safe-broadcast';
import type { HandlerContext, HandlerDependencies } from './types';
import { EventBus } from '../../events/event-bus';
import { EventLogSink } from '../../events/event-log-sink';
import { EventLogRepository } from '../../database/event-log-repository';
import { OpenedEventDebouncer } from '../../events/opened-event-debouncer';
import {
  isValidImageId,
  ImageStorage,
  SyncDirectoryStructure,
  type DiscoveredImage,
} from '@notecove/shared';
import { getSdFileSystem } from '../../storage/sd-file-system';

// Handler modules
import { registerNoteHandlers, unregisterNoteHandlers, runAutoCleanup } from './note-handlers';
import {
  runChannelAutoCleanup,
  registerChatChannelHandlers,
  unregisterChatChannelHandlers,
} from './chat-channel-handlers';
import {
  registerChatChannelHistoryHandlers,
  unregisterChatChannelHistoryHandlers,
} from './chat-channel-history-handlers';
import { registerNoteEditHandlers, unregisterNoteEditHandlers } from './note-edit-handlers';
import { registerNoteQueryHandlers, unregisterNoteQueryHandlers } from './note-query-handlers';
import { registerFolderHandlers, unregisterFolderHandlers } from './folder-handlers';
import { registerSDHandlers, unregisterSDHandlers } from './sd-handlers';
import { registerSyncHandlers, unregisterSyncHandlers } from './sync-handlers';
import { registerWindowHandlers, unregisterWindowHandlers } from './window-handlers';
import { registerDiagnosticsHandlers, unregisterDiagnosticsHandlers } from './diagnostics-handlers';
import {
  registerImageHandlers,
  unregisterImageHandlers,
  initializeImageServices,
  runImageCleanup,
} from './image-handlers';
import {
  registerImagePickerHandlers,
  unregisterImagePickerHandlers,
} from './image-picker-handlers';
import {
  registerExportImportHandlers,
  unregisterExportImportHandlers,
} from './export-import-handlers';
import {
  registerMiscHandlers,
  unregisterMiscHandlers,
  initializeMiscServices,
} from './misc-handlers';
import { registerHistoryHandlers, unregisterHistoryHandlers } from './history-handlers';
import { registerCommentHandlers, unregisterCommentHandlers } from './comment-handlers';
import {
  registerFeatureFlagHandlers,
  unregisterFeatureFlagHandlers,
} from './feature-flag-handlers';
import { registerOEmbedHandlers, unregisterOEmbedHandlers } from './oembed-handlers';
import { registerTaskHandlers, unregisterTaskHandlers } from './task-handlers';
import { registerProjectHandlers, unregisterProjectHandlers } from './project-handlers';
import { registerMediaHandlers, unregisterMediaHandlers } from './media-handlers';
import { registerAttachmentHandlers, unregisterAttachmentHandlers } from './attachment-handlers';
import {
  registerAttachmentBrowserHandlers,
  unregisterAttachmentBrowserHandlers,
} from './attachment-browser-handlers';
import { OEmbedService } from '../../oembed';
import { OEmbedRepository } from '../../database/oembed-repository';
import { EmbeddingIndexer } from '../../services/embedding-indexer';
import { SemanticSearchService } from '../../services/semantic-search';
import { embedText } from '../../services/embedding-service';
import {
  registerCliIntegrationHandlers,
  unregisterCliIntegrationHandlers,
} from './cli-integration-handlers';
import {
  registerRemoteCliInstallHandlers,
  unregisterRemoteCliInstallHandlers,
} from './remote-cli-install-handlers';
import {
  registerRemoteHeadlessInstallHandlers,
  unregisterRemoteHeadlessInstallHandlers,
} from './remote-headless-install-handlers';
import {
  registerRemoteInstallManagementHandlers,
  unregisterRemoteInstallManagementHandlers,
} from './remote-install-management-handlers';
import {
  registerSmartFolderHandlers,
  unregisterSmartFolderHandlers,
} from './smart-folder-handlers';
import { registerReferenceHandlers, unregisterReferenceHandlers } from './reference-handlers';
import { registerBibtexHandlers, unregisterBibtexHandlers } from './bibtex-handlers';
import { registerPomodoroHandlers, unregisterPomodoroHandlers } from './pomodoro-handlers';
import {
  registerNotificationRuleHandlers,
  unregisterNotificationRuleHandlers,
} from './notification-rule-handlers';
import {
  registerNotificationMatchHandlers,
  unregisterNotificationMatchHandlers,
} from './notification-match-handlers';
import {
  registerActivityLogHandlers,
  unregisterActivityLogHandlers,
} from './activity-log-handlers';
import { registerSpellcheckHandlers, unregisterSpellcheckHandlers } from './spellcheck-handlers';
import { BibTeXWatcherService } from '../../bibtex/bibtex-watcher-service';
import { OcrQueue } from '../../services/ocr-queue';
import type { SqliteDatabase } from '../../database';

/**
 * Main IPC Handlers class
 *
 * This class provides backward compatibility with the original monolithic handlers.ts
 * while delegating to the modular handler implementations.
 */
export class IPCHandlers {
  private ctx: HandlerContext;
  private ocrQueue: OcrQueue;

  constructor(deps: HandlerDependencies) {
    // Initialize services that need setup
    initializeImageServices(deps.database);
    initializeMiscServices();

    // Initialize oEmbed service
    const oembedRepository = new OEmbedRepository(deps.database.getAdapter());
    const oembedService = new OEmbedService(oembedRepository);

    // Initialize embedding services for semantic search
    const adapter = deps.database.getAdapter();
    const embeddingIndexer = new EmbeddingIndexer(adapter, embedText);
    const semanticSearchService = new SemanticSearchService(adapter, embedText);

    // Initialize BibTeX watcher service
    const bibTeXWatcher = new BibTeXWatcherService(
      deps.database as SqliteDatabase,
      deps.crdtManager
    );
    void bibTeXWatcher.startAll();

    // Create the EventBus and attach the persistent sink BEFORE any handler
    // emits events, so the first mutation is captured in event_log.
    const eventBus = new EventBus();
    const eventLogRepo = new EventLogRepository(deps.database.getAdapter());
    new EventLogSink(eventLogRepo).subscribe(eventBus);

    const openedEventDebouncer = new OpenedEventDebouncer();

    // Initialize OCR queue for background PDF text extraction.
    // Pass eventBus so it can emit attachment.ocr_completed events.
    this.ocrQueue = new OcrQueue(deps.database, eventBus);

    // When OCR detects DOIs, broadcast to renderer so the DOI banner can appear.
    eventBus.on('attachment.ocr_completed', (event) => {
      const payload = event.payload as { noteId?: string; attachmentId?: string; dois?: string[] };
      if (payload.dois && payload.dois.length > 0 && payload.noteId && payload.attachmentId) {
        safeBroadcast('attachment:ocr-dois-detected', {
          noteId: payload.noteId,
          attachmentId: payload.attachmentId,
          dois: payload.dois,
        });
      }
    });

    // Create the handler context with runtime services
    // Type assertion needed due to exactOptionalPropertyTypes handling of optional params
    this.ctx = {
      ...deps,
      createWindow: deps.createWindowFn!, // Map createWindowFn to createWindow (required)
      broadcastToAll: deps.broadcastToAll ?? this.broadcastToAll.bind(this),
      discoverImageAcrossSDs: this.discoverImageAcrossSDs.bind(this),
      oembedService,
      eventBus,
      embeddingIndexer,
      semanticSearchService,
      bibTeXWatcher,
      openedEventDebouncer,
      ocrQueue: this.ocrQueue,
    };

    // Register all handlers
    this.registerHandlers();
  }

  /**
   * Get the handler context (for CLI server access)
   */
  getContext(): HandlerContext {
    return this.ctx;
  }

  /**
   * Broadcast an event to all renderer windows
   */
  broadcastToAll(channel: string, ...args: unknown[]): void {
    safeBroadcast(channel, ...args);
  }

  /**
   * Discover an image across all registered storage directories
   * First checks the primary SD, then iterates through all other SDs as fallback
   */
  private async discoverImageAcrossSDs(
    imageId: string,
    primarySdId: string
  ): Promise<{
    sdId: string;
    sdPath: string;
    filename: string;
    mimeType: string;
    size: number;
  } | null> {
    // Validate imageId format for security
    if (!isValidImageId(imageId)) {
      this.ctx.logger.warn(`[Image] Invalid imageId format rejected: ${imageId}`);
      return null;
    }

    const fsAdapter = getSdFileSystem();

    // 1. Try primary SD first
    const primarySD = await this.ctx.database.getStorageDir(primarySdId);
    if (primarySD) {
      const sdStructure = new SyncDirectoryStructure(fsAdapter, {
        id: primarySdId,
        path: primarySD.path,
        label: primarySD.name,
      });
      const imageStorage = new ImageStorage(fsAdapter, sdStructure);
      const result: DiscoveredImage | null = await imageStorage.discoverImageOnDisk(imageId);
      if (result) {
        return {
          sdId: primarySdId,
          sdPath: primarySD.path,
          filename: result.filename,
          mimeType: result.mimeType,
          size: result.size,
        };
      }
    }

    // 2. Try all other SDs as fallback
    const allSDs = await this.ctx.database.getAllStorageDirs();
    for (const sd of allSDs) {
      if (sd.id === primarySdId) continue; // Already tried
      if (isSdPathLocked(sd.path)) continue; // Cannot read a locked SD

      const sdStructure = new SyncDirectoryStructure(fsAdapter, {
        id: sd.id,
        path: sd.path,
        label: sd.name,
      });
      const imageStorage = new ImageStorage(fsAdapter, sdStructure);
      const result: DiscoveredImage | null = await imageStorage.discoverImageOnDisk(imageId);
      if (result) {
        this.ctx.logger.warn(
          `[Image] Found image ${imageId} in SD ${sd.id} instead of ${primarySdId}`
        );
        return {
          sdId: sd.id,
          sdPath: sd.path,
          filename: result.filename,
          mimeType: result.mimeType,
          size: result.size,
        };
      }
    }

    return null;
  }

  /**
   * Auto-cleanup: Permanently delete notes from Recently Deleted that are older than the threshold
   * This method should be called on app startup.
   */
  async runAutoCleanup(thresholdDays = 30): Promise<void> {
    await runAutoCleanup(this.ctx, thresholdDays);
  }

  /**
   * Auto-cleanup: Permanently delete chat channels from Recently Deleted that are
   * older than the threshold. Separate from runAutoCleanup because chat_channels is
   * its own table, not a row in the notes table. This method should be called on app
   * startup, same as runAutoCleanup.
   */
  async runChannelAutoCleanup(thresholdDays = 30): Promise<void> {
    await runChannelAutoCleanup(this.ctx, thresholdDays);
  }

  /**
   * Backfill OCR for all PDF attachments across all registered storage directories.
   * Should be called once on app startup after the database is initialized.
   * Enqueues PDFs that don't yet have a sidecar file for background extraction.
   */
  async runOcrBackfill(): Promise<void> {
    try {
      const sds = await this.ctx.database.getAllStorageDirs();
      let total = 0;
      for (const sd of sds) {
        if (isSdPathLocked(sd.path)) continue;
        const count = await this.ocrQueue.backfillFromSd(sd.path, sd.id);
        if (count > 0) {
          console.log(`[OcrQueue] Backfill enqueued ${count} PDFs from SD ${sd.id}`);
        }
        total += count;
      }
      if (total > 0) {
        console.log(`[OcrQueue] Startup backfill: ${total} PDFs enqueued across ${sds.length} SDs`);
      }
    } catch (err) {
      console.error('[OcrQueue] Startup backfill failed:', err);
    }
  }

  /**
   * Run image cleanup: Delete orphaned images that are no longer referenced by any note
   */
  async runImageCleanup(
    gracePeriodDays = 14,
    dryRun = false
  ): Promise<import('../../image-cleanup-manager').CleanupStats[]> {
    return runImageCleanup(gracePeriodDays, dryRun);
  }

  /**
   * Broadcasts to all windows to open settings
   */
  openSettings(): void {
    this.broadcastToAll('settings:open', {});
  }

  /**
   * Register all IPC handlers
   */
  private registerHandlers(): void {
    registerNoteHandlers(this.ctx);
    registerNoteEditHandlers(this.ctx);
    registerNoteQueryHandlers(this.ctx);
    registerFolderHandlers(this.ctx);
    registerSDHandlers(this.ctx);
    registerSyncHandlers(this.ctx);
    registerWindowHandlers(this.ctx);
    registerDiagnosticsHandlers(this.ctx);
    registerImageHandlers(this.ctx);
    registerImagePickerHandlers(this.ctx);
    registerExportImportHandlers(this.ctx);
    registerHistoryHandlers(this.ctx);
    registerCommentHandlers(this.ctx);
    registerFeatureFlagHandlers(this.ctx);
    registerOEmbedHandlers(this.ctx);
    registerTaskHandlers(this.ctx);
    registerProjectHandlers(this.ctx);
    registerMediaHandlers(this.ctx);
    registerAttachmentHandlers(this.ctx);
    registerAttachmentBrowserHandlers(this.ctx);
    registerMiscHandlers(this.ctx);
    registerCliIntegrationHandlers(this.ctx);
    registerRemoteCliInstallHandlers(this.ctx);
    registerRemoteHeadlessInstallHandlers(this.ctx);
    registerRemoteInstallManagementHandlers(this.ctx);
    registerSmartFolderHandlers(this.ctx);
    registerReferenceHandlers(this.ctx);
    registerBibtexHandlers(this.ctx);
    registerPomodoroHandlers(this.ctx);
    registerNotificationRuleHandlers(this.ctx);
    registerNotificationMatchHandlers(this.ctx);
    registerActivityLogHandlers(this.ctx);
    registerSpellcheckHandlers(this.ctx);
    registerChatChannelHandlers(this.ctx);
    registerChatChannelHistoryHandlers(this.ctx);
  }

  /**
   * Clean up all handlers
   * Call this when cleaning up (e.g., for tests)
   */
  destroy(): void {
    this.ctx.bibTeXWatcher.stopAll();
    unregisterNoteHandlers();
    unregisterNoteEditHandlers();
    unregisterNoteQueryHandlers();
    unregisterFolderHandlers();
    unregisterSDHandlers();
    unregisterSyncHandlers();
    unregisterWindowHandlers();
    unregisterDiagnosticsHandlers();
    unregisterImageHandlers();
    unregisterImagePickerHandlers();
    unregisterExportImportHandlers();
    unregisterHistoryHandlers();
    unregisterCommentHandlers();
    unregisterFeatureFlagHandlers();
    unregisterOEmbedHandlers();
    unregisterTaskHandlers();
    unregisterProjectHandlers();
    unregisterMediaHandlers();
    unregisterAttachmentHandlers();
    unregisterAttachmentBrowserHandlers();
    unregisterMiscHandlers();
    unregisterCliIntegrationHandlers();
    unregisterRemoteCliInstallHandlers();
    unregisterRemoteHeadlessInstallHandlers();
    unregisterRemoteInstallManagementHandlers();
    unregisterSmartFolderHandlers();
    unregisterReferenceHandlers();
    unregisterBibtexHandlers();
    unregisterPomodoroHandlers();
    unregisterNotificationRuleHandlers();
    unregisterNotificationMatchHandlers();
    unregisterActivityLogHandlers();
    unregisterSpellcheckHandlers();
    unregisterChatChannelHandlers();
    unregisterChatChannelHistoryHandlers();
  }
}
