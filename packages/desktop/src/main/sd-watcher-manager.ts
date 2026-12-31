/**
 * SD Watcher Manager
 *
 * Manages file watchers, activity sync, and deletion sync for Storage Directories.
 * Encapsulates all the state and logic for monitoring and syncing changes across
 * multiple instances of the application.
 */

// See safe-broadcast.ts for why a real top-level `import ... from 'electron'` is unsafe once
// this module enters the headless daemon's import graph (Phase 3+ wiring); BrowserWindow is
// obtained lazily below via getBrowserWindowClass(), which requires 'electron' only after its
// internal headless guard.
import { join } from 'path';
import { safeBroadcast } from './safe-broadcast';
import { getBrowserWindowClass } from './headless';
import { existsSync } from 'fs';
import { getSdFileSystem } from './storage/sd-file-system';
// Y import removed - no longer needed after removing folder/project CRDT watchers
import type {
  Database,
  PollingGroupStatus,
  PollingGroupSettings,
  PollingItemType,
  StaleItem,
} from '@notecove/shared';
import {
  ActivityLogger,
  ActivitySync,
  DeletionLogger,
  DeletionSync,
  ImageStorage,
  isValidImageId,
  parseActivityFilename,
  PollingGroup,
  verifyActivityLogsOnStartup,
} from '@notecove/shared';
import type { StartupVerificationProvider } from '@notecove/shared';
import type { CRDTManager } from './crdt';
import type { AppendLogManager } from '@notecove/shared';
import type { FileSystemAdapter } from '@notecove/shared';
import { DELETED_DIR_NAME } from '@shared/storage/sd-structure';
import { NodeFileWatcher } from './storage/node-file-watcher';
import { scanAndRegisterMedia } from './media-sync';
import { ProfilePresenceReader } from './profile-presence-reader';
import { reindexTagsForNotes } from './sd-watcher-helpers';
import { createActivitySyncCallbacks, createDeletionSyncCallbacks } from './sd-watcher-callbacks';
import type { SqliteDatabase } from './database';
import { BetterSqliteAdapter } from './database';
import { SqliteActivitySyncPersistence } from './database/activity-sync-persistence-repository';
import type { ProjectWindowManager } from './project-window-manager';
import type { EventBus } from './events/event-bus';
import type { EmbeddingIndexer } from './services/embedding-indexer';
import { randomUUID } from 'crypto';

/**
 * Quiet period (in ms) before clearing active syncs after no new syncs arrive.
 * This prevents the sync indicator from flickering during continuous sync activity.
 */
const SYNC_INDICATOR_QUIET_PERIOD_MS = 2000;

/**
 * Result of setting up SD watchers
 */
interface SetupSDWatchersResult {
  /**
   * Function to run the initial sync. Can be awaited for blocking behavior
   * or called without await for background sync.
   */
  runInitialSync: () => Promise<void>;
}

/**
 * SD Watcher Manager
 *
 * Manages all watchers and sync state for Storage Directories
 */
export class SDWatcherManager {
  // Multi-SD support: Store watchers and activity syncs per SD
  private sdFileWatchers = new Map<string, NodeFileWatcher>();
  private sdActivityWatchers = new Map<string, NodeFileWatcher>();
  private sdActivitySyncs = new Map<string, ActivitySync>();
  private sdActivityLoggers = new Map<string, ActivityLogger>();
  private sdActivityPollIntervals = new Map<string, NodeJS.Timeout>();
  // Concurrent sync guard: prevents overlapping syncFromOtherInstances calls per SD
  private sdSyncInProgress = new Set<string>();

  // Deletion sync support: track permanent deletions across instances
  private sdDeletionLoggers = new Map<string, DeletionLogger>();
  private sdDeletionSyncs = new Map<string, DeletionSync>();
  private sdDeletionWatchers = new Map<string, NodeFileWatcher>();
  private sdDeletionPollIntervals = new Map<string, NodeJS.Timeout>();

  // Media file watcher: detect when images arrive via sync
  private sdMediaWatchers = new Map<string, NodeFileWatcher>();

  private profilePresenceReader: ProfilePresenceReader | null = null;

  // Polling group for tier 2 persistent polling
  private pollingGroup: PollingGroup | null = null;
  private pollingInterval: NodeJS.Timeout | null = null;
  private fullRepollInterval: NodeJS.Timeout | null = null;
  private lastFullRepollAt = 0;
  private database: Database | null = null;
  private projectWindowManager: ProjectWindowManager | null = null;

  // Active sync tracking: notes currently being synced (remote changes detected)
  private activeSyncs = new Map<string, Set<string>>(); // sdId -> Set<noteId>
  private activeSyncTimers = new Map<string, NodeJS.Timeout>(); // sdId -> timer for clearing syncs
  private onActiveSyncsChangedCallback: (() => void) | null = null;

  // SDs that have been removed — prevents race conditions where async operations
  // (e.g., runFullRepoll) re-add entries after cleanupWatchers cleared them
  private removedSDs = new Set<string>();

  // SDs whose startup grace period has ended (queryable for test instrumentation)
  private gracePeriodEndedSdIds = new Set<string>();

  // EventBus for emitting sync.completed events to SSE subscribers
  private eventBus: EventBus | null = null;
  private currentInstanceId = 'unknown';

  // Embedding indexer for indexing note content after remote sync
  private embeddingIndexer: EmbeddingIndexer | null = null;

  constructor(profilePresenceReader: ProfilePresenceReader | null = null) {
    this.profilePresenceReader = profilePresenceReader;
  }

  /** Wire in the EventBus (called after HandlerContext is created) */
  setEventBus(eventBus: EventBus): void {
    this.eventBus = eventBus;
  }

  /** Wire in the EmbeddingIndexer (called after HandlerContext is created) */
  setEmbeddingIndexer(indexer: EmbeddingIndexer): void {
    this.embeddingIndexer = indexer;
  }

  /** Set the instance ID for use in sync.completed payloads */
  setInstanceId(id: string): void {
    this.currentInstanceId = id;
  }

  /**
   * Returns the set of SD IDs whose startup grace periods have ended.
   * Used by test instrumentation to query current state (avoids missing the broadcast event).
   */
  getGracePeriodEndedSdIds(): string[] {
    return Array.from(this.gracePeriodEndedSdIds);
  }

  /**
   * Whether this SD's first activity-log catch-up pass (run once after setupSDWatchers,
   * in the background) has finished — success or failure. Until this is true, a
   * pendingCount of 0 for the SD only means "nothing checked yet", not "caught up".
   */
  hasCompletedInitialSync(sdId: string): boolean {
    return this.gracePeriodEndedSdIds.has(sdId);
  }

  /**
   * Set the project window manager so deletion sync can close open project windows
   */
  setProjectWindowManager(manager: ProjectWindowManager): void {
    this.projectWindowManager = manager;
  }

  /**
   * Set callback to be called when active syncs change
   */
  setOnActiveSyncsChanged(callback: () => void): void {
    this.onActiveSyncsChangedCallback = callback;
  }

  /**
   * Add notes to active syncs (called when remote changes detected).
   * Starts a debounced timer that will clear these syncs after a quiet period.
   */
  addActiveSyncs(sdId: string, noteIds: Set<string>): void {
    if (noteIds.size === 0) return;
    if (this.removedSDs.has(sdId)) return;

    let sdSyncs = this.activeSyncs.get(sdId);
    if (!sdSyncs) {
      sdSyncs = new Set();
      this.activeSyncs.set(sdId, sdSyncs);
    }

    for (const noteId of noteIds) {
      sdSyncs.add(noteId);
    }

    // Clear any existing timer for this SD
    const existingTimer = this.activeSyncTimers.get(sdId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    // Start a new timer to clear syncs after quiet period
    const timer = setTimeout(() => {
      this.clearActiveSyncsForSD(sdId);
    }, SYNC_INDICATOR_QUIET_PERIOD_MS);

    this.activeSyncTimers.set(sdId, timer);

    console.log(
      `[SDWatcherManager] Active syncs added for SD: ${sdId}, notes: ${Array.from(noteIds).join(', ')}, timer reset`
    );

    this.onActiveSyncsChangedCallback?.();
  }

  /**
   * Remove notes from active syncs (called when sync completes)
   */
  removeActiveSyncs(sdId: string, noteIds: Set<string>): void {
    if (noteIds.size === 0) return;

    const sdSyncs = this.activeSyncs.get(sdId);
    if (!sdSyncs) return;

    for (const noteId of noteIds) {
      sdSyncs.delete(noteId);
    }

    if (sdSyncs.size === 0) {
      this.activeSyncs.delete(sdId);
    }

    this.onActiveSyncsChangedCallback?.();
  }

  /**
   * Clear all active syncs for an SD (called by debounced timer after quiet period)
   */
  private clearActiveSyncsForSD(sdId: string): void {
    const sdSyncs = this.activeSyncs.get(sdId);
    if (!sdSyncs || sdSyncs.size === 0) return;

    // Clear the syncs
    this.activeSyncs.delete(sdId);

    // Clear the timer reference
    this.activeSyncTimers.delete(sdId);

    console.log(`[SDWatcherManager] Active syncs cleared for SD: ${sdId} (quiet period elapsed)`);

    // Emit sync.completed event so SSE subscribers know a sync batch finished
    if (this.eventBus) {
      this.eventBus.emit({
        id: randomUUID(),
        type: 'sync.completed',
        timestamp: new Date().toISOString(),
        source: 'local',
        item: null as never,
        payload: { sdId, instanceId: this.currentInstanceId },
      });
    }

    // Notify listeners
    this.onActiveSyncsChangedCallback?.();
  }

  /**
   * Get all active syncs as a flat array
   */
  getActiveSyncs(): { sdId: string; noteId: string }[] {
    const result: { sdId: string; noteId: string }[] = [];
    for (const [sdId, noteIds] of this.activeSyncs) {
      for (const noteId of noteIds) {
        result.push({ sdId, noteId });
      }
    }
    return result;
  }

  /**
   * Get count of active syncs
   */
  getActiveSyncCount(): number {
    let count = 0;
    for (const noteIds of this.activeSyncs.values()) {
      count += noteIds.size;
    }
    return count;
  }

  /**
   * Set the database reference (called during first SD setup)
   */
  setDatabase(database: Database): void {
    this.database = database;
  }

  /**
   * Initialize the polling group for tier 2 persistent polling
   */
  initPollingGroup(settings?: Partial<PollingGroupSettings>): void {
    if (this.pollingGroup) {
      console.warn('[SDWatcherManager] Polling group already initialized');
      return;
    }

    // Default settings
    const defaultSettings: PollingGroupSettings = {
      pollRatePerMinute: 120,
      hitRateMultiplier: 0.25,
      maxBurstPerSecond: 10,
      normalPriorityReserve: 0.2,
      recentEditWindowMs: 5 * 60 * 1000, // 5 minutes
      fullRepollIntervalMs: 30 * 60 * 1000, // 30 minutes
      fastPathMaxDelayMs: 60 * 1000, // 60 seconds
    };

    this.pollingGroup = new PollingGroup({ ...defaultSettings, ...settings });
    console.log('[SDWatcherManager] Polling group initialized');
  }

  /**
   * Get the polling group instance
   */
  getPollingGroup(): PollingGroup | null {
    return this.pollingGroup;
  }

  /**
   * Get polling group status for UI
   */
  getPollingGroupStatus(): PollingGroupStatus | null {
    if (!this.pollingGroup) return null;

    // Calculate time until next full repoll
    let nextFullRepollIn: number | null = null;
    const settings = this.pollingGroup.getSettings();
    const intervalMs = settings.fullRepollIntervalMs;

    if (intervalMs > 0 && this.lastFullRepollAt > 0) {
      const elapsed = Date.now() - this.lastFullRepollAt;
      const remaining = intervalMs - elapsed;
      nextFullRepollIn = Math.max(0, remaining);
    } else if (intervalMs <= 0) {
      nextFullRepollIn = null; // Disabled
    }

    return this.pollingGroup.getStatus(nextFullRepollIn);
  }

  /**
   * Start the polling group timer
   */
  startPollingGroup(): void {
    if (!this.pollingGroup) {
      console.warn('[SDWatcherManager] Cannot start polling group - not initialized');
      return;
    }

    if (this.pollingInterval) {
      console.warn('[SDWatcherManager] Polling group already running');
      return;
    }

    // Poll every 500ms to check if we should poll any notes
    this.pollingInterval = setInterval(() => {
      if (this.pollingGroup) {
        void this.runPollingGroupTick();
      }
    }, 500);

    console.log('[SDWatcherManager] Polling group timer started');
  }

  /**
   * Stop the polling group timer
   */
  stopPollingGroup(): void {
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = null;
      console.log('[SDWatcherManager] Polling group timer stopped');
    }
    // Also stop the full repoll timer
    this.stopFullRepollTimer();

    // Clear all active sync timers
    for (const timer of this.activeSyncTimers.values()) {
      clearTimeout(timer);
    }
    this.activeSyncTimers.clear();
  }

  /**
   * Run a full repoll of all notes in all SDs.
   * This adds all notes to the polling group with 'full-repoll' reason.
   * Each note will be polled once to check for any external changes.
   */
  async runFullRepoll(): Promise<void> {
    if (!this.pollingGroup) {
      console.warn('[SDWatcherManager] Cannot run full repoll - polling group not initialized');
      return;
    }

    if (!this.database) {
      console.warn('[SDWatcherManager] Cannot run full repoll - database not available');
      return;
    }

    console.log('[SDWatcherManager] Starting full repoll...');

    // Get all storage directories
    const allSDs = await this.database.getAllStorageDirs();
    let totalNotesAdded = 0;
    let totalTasksAdded = 0;

    // Get task repository for task listing
    const taskRepo = (this.database as SqliteDatabase).getTaskRepository();

    for (const sd of allSDs) {
      // Skip SDs that have been removed (race condition guard)
      if (this.removedSDs.has(sd.id)) continue;

      try {
        // Get all notes for this SD (non-deleted only)
        const notes = await this.database.getNotesBySd(sd.id);
        const activeNotes = notes.filter((note) => !note.deleted);

        for (const note of activeNotes) {
          this.pollingGroup.add({
            itemId: note.id,
            itemType: 'note',
            sdId: sd.id,
            expectedSequences: new Map(), // No specific sequences to wait for
            reason: 'full-repoll',
          });
        }

        totalNotesAdded += activeNotes.length;

        // Get all tasks for this SD (non-deleted only)
        const tasks = await taskRepo.listTasks({ sdId: sd.id, deleted: false });

        for (const task of tasks) {
          this.pollingGroup.add({
            itemId: task.id,
            itemType: 'task',
            sdId: sd.id,
            expectedSequences: new Map(), // No specific sequences to wait for
            reason: 'full-repoll',
          });
        }

        totalTasksAdded += tasks.length;

        console.log(
          `[SDWatcherManager] Added ${activeNotes.length} notes and ${tasks.length} tasks from SD ${sd.id} to full repoll`
        );
      } catch (error) {
        console.error(
          `[SDWatcherManager] Error adding items from SD ${sd.id} to full repoll:`,
          error
        );
      }
    }

    console.log(
      `[SDWatcherManager] Full repoll started with ${totalNotesAdded} notes and ${totalTasksAdded} tasks`
    );
  }

  /**
   * Start the full repoll timer for periodic repolling.
   * This schedules a full repoll at the configured interval.
   */
  startFullRepollTimer(): void {
    if (!this.pollingGroup) {
      console.warn(
        '[SDWatcherManager] Cannot start full repoll timer - polling group not initialized'
      );
      return;
    }

    if (this.fullRepollInterval) {
      console.warn('[SDWatcherManager] Full repoll timer already running');
      return;
    }

    const settings = this.pollingGroup.getSettings();
    const intervalMs = settings.fullRepollIntervalMs;

    // If interval is 0 or negative, full repoll is disabled
    if (intervalMs <= 0) {
      console.log('[SDWatcherManager] Full repoll disabled (interval = 0)');
      return;
    }

    // Record when we started (for calculating time until next repoll)
    this.lastFullRepollAt = Date.now();

    this.fullRepollInterval = setInterval(() => {
      this.lastFullRepollAt = Date.now();
      void this.runFullRepoll();
    }, intervalMs);

    console.log(
      `[SDWatcherManager] Full repoll timer started (interval: ${intervalMs / 1000 / 60} min)`
    );
  }

  /**
   * Stop the full repoll timer.
   */
  stopFullRepollTimer(): void {
    if (this.fullRepollInterval) {
      clearInterval(this.fullRepollInterval);
      this.fullRepollInterval = null;
      console.log('[SDWatcherManager] Full repoll timer stopped');
    }
  }

  /**
   * Run one tick of the polling group
   *
   * This triggers sync for each SD that has pending entries in the polling group.
   * The actual sync logic in ActivitySync will reload items (notes, tasks, etc.) as needed.
   */
  private async runPollingGroupTick(): Promise<void> {
    if (!this.pollingGroup) return;

    // Get the next batch of entries to poll
    const batch = this.pollingGroup.getNextBatch(5);
    if (batch.length === 0) return;

    // Group by SD
    const entriesBySd = new Map<string, typeof batch>();
    for (const entry of batch) {
      let sdEntries = entriesBySd.get(entry.sdId);
      if (!sdEntries) {
        sdEntries = [];
        entriesBySd.set(entry.sdId, sdEntries);
      }
      sdEntries.push(entry);
    }

    // Trigger sync for each SD
    for (const [sdId, entries] of entriesBySd) {
      const activitySync = this.sdActivitySyncs.get(sdId);
      if (!activitySync) continue;

      try {
        // Trigger a full sync - this will reload any items (notes, tasks) that have changes
        const reloadedItems = await this.runActivitySyncForSD(sdId);

        // Track active syncs for UI (only when actual changes detected)
        if (reloadedItems.size > 0) {
          this.addActiveSyncs(sdId, reloadedItems);
        }

        // Mark entries as polled, with hit if the item was reloaded
        for (const entry of entries) {
          const wasHit = reloadedItems.has(entry.itemId);
          this.pollingGroup.markPolled(entry.itemId, entry.itemType, entry.sdId, wasHit);
          this.pollingGroup.checkExitCriteria(entry.itemId, entry.itemType, entry.sdId);
        }

        // Active syncs will be cleared automatically after quiet period (debounced timer)
      } catch (err) {
        console.error(`[SDWatcherManager] Failed to poll SD ${sdId}:`, err);
      }
    }
  }

  /**
   * Update high-priority notes (open notes and notes in lists)
   */
  updateHighPriorityNotes(
    openNotes: { noteId: string; sdId: string }[],
    visibleNotes: { noteId: string; sdId: string }[]
  ): void {
    if (!this.pollingGroup) return;

    // Group by SD
    const openBySd = new Map<string, Set<string>>();
    const visibleBySd = new Map<string, Set<string>>();

    for (const note of openNotes) {
      let noteIds = openBySd.get(note.sdId);
      if (!noteIds) {
        noteIds = new Set();
        openBySd.set(note.sdId, noteIds);
      }
      noteIds.add(note.noteId);
    }

    for (const note of visibleNotes) {
      let noteIds = visibleBySd.get(note.sdId);
      if (!noteIds) {
        noteIds = new Set();
        visibleBySd.set(note.sdId, noteIds);
      }
      noteIds.add(note.noteId);
    }

    for (const [sdId, noteIds] of openBySd) {
      if (!this.removedSDs.has(sdId)) {
        this.pollingGroup.setOpenItems(sdId, 'note', noteIds);
      }
    }

    for (const [sdId, noteIds] of visibleBySd) {
      if (!this.removedSDs.has(sdId)) {
        this.pollingGroup.setItemsInLists(sdId, 'note', noteIds);
      }
    }
  }

  /**
   * Update high-priority tasks (tasks visible in kanban boards or task lists)
   */
  updateHighPriorityTasks(visibleTasks: { taskId: string; sdId: string }[]): void {
    if (!this.pollingGroup) return;

    // Group by SD
    const visibleBySd = new Map<string, Set<string>>();

    for (const task of visibleTasks) {
      let taskIds = visibleBySd.get(task.sdId);
      if (!taskIds) {
        taskIds = new Set();
        visibleBySd.set(task.sdId, taskIds);
      }
      taskIds.add(task.taskId);
    }

    for (const [sdId, taskIds] of visibleBySd) {
      if (!this.removedSDs.has(sdId)) {
        this.pollingGroup.setItemsInLists(sdId, 'task', taskIds);
      }
    }
  }

  /**
   * Add an item to the polling group (handoff from fast path)
   */
  addToPollingGroup(
    itemType: string,
    itemId: string,
    sdId: string,
    expectedSequences: Map<string, number>
  ): void {
    if (!this.pollingGroup) {
      console.warn('[SDWatcherManager] Cannot add to polling group - not initialized');
      return;
    }
    if (this.removedSDs.has(sdId)) return;

    this.pollingGroup.add({
      itemId,
      itemType: itemType as PollingItemType,
      sdId,
      expectedSequences,
      reason: 'fast-path-handoff',
    });

    console.log(
      `[SDWatcherManager] Added ${itemType} ${itemId} to polling group (handoff from fast path)`
    );
  }

  /**
   * Add an item to the polling group with explicit item type and reason
   */
  private addToPollingGroupWithType(
    itemId: string,
    itemType: PollingItemType,
    sdId: string,
    expectedSequences: Map<string, number>
  ): void {
    if (!this.pollingGroup) {
      console.warn('[SDWatcherManager] Cannot add to polling group - not initialized');
      return;
    }
    if (this.removedSDs.has(sdId)) return;

    this.pollingGroup.add({
      itemId,
      itemType,
      sdId,
      expectedSequences,
      reason: 'startup-verification',
    });

    console.log(
      `[SDWatcherManager] Added ${itemType} ${itemId} to polling group (startup verification)`
    );
  }

  /**
   * Run startup verification: scan activity logs backwards, compare against
   * local vector clocks, and return items whose expected sequences are unmet.
   */
  private async runStartupVerification(
    sdId: string,
    activityDir: string,
    deletionDir: string,
    fsAdapter: FileSystemAdapter,
    db: Database,
    profileId: string,
    instanceId: string
  ): Promise<StaleItem[]> {
    const provider: StartupVerificationProvider = {
      listActivityFiles: async () => {
        try {
          return await fsAdapter.listFiles(activityDir);
        } catch {
          return []; // Activity dir may not exist yet
        }
      },
      readActivityFile: async (filename: string) => {
        const filePath = fsAdapter.joinPath(activityDir, filename);
        const data = await fsAdapter.readFile(filePath);
        return new TextDecoder().decode(data);
      },
      getAllVectorClocks: async () => {
        const vectorClocks = new Map<string, Map<string, number>>();

        // Notes and tasks (both stored in note_sync_state)
        const noteSyncStates = await db.getNoteSyncStatesBySd(sdId);
        for (const state of noteSyncStates) {
          if (state.vectorClock) {
            try {
              const vc = JSON.parse(state.vectorClock) as Record<string, number>;
              vectorClocks.set(state.noteId, new Map(Object.entries(vc)));
            } catch {
              // Skip malformed vector clocks
            }
          }
        }

        // Folders (singleton per SD)
        const folderState = await db.getFolderSyncState(sdId);
        if (folderState?.vectorClock) {
          try {
            const vc = JSON.parse(folderState.vectorClock) as Record<string, number>;
            vectorClocks.set('folders', new Map(Object.entries(vc)));
          } catch {
            // Skip malformed
          }
        }

        // Projects (singleton per SD)
        // The concrete desktop Database has getProjectsSyncStateRepository()
        // but the shared Database interface doesn't expose it
        /* eslint-disable @typescript-eslint/no-explicit-any */
        const dbAny = db as any;
        const projectsState =
          typeof dbAny.getProjectsSyncStateRepository === 'function'
            ? ((await dbAny.getProjectsSyncStateRepository().getProjectsSyncState(sdId)) as {
                vectorClock: string;
              } | null)
            : null;
        /* eslint-enable @typescript-eslint/no-explicit-any */
        if (projectsState?.vectorClock) {
          try {
            const vc = JSON.parse(projectsState.vectorClock) as Record<string, number>;
            vectorClocks.set('projects', new Map(Object.entries(vc)));
          } catch {
            // Skip malformed
          }
        }

        // References (per-item CRDTs, like notes/tasks)
        // The concrete desktop Database has getReferenceSyncStateRepository()
        // but the shared Database interface doesn't expose it
        /* eslint-disable @typescript-eslint/no-explicit-any */
        const referenceStates =
          typeof dbAny.getReferenceSyncStateRepository === 'function'
            ? ((await dbAny.getReferenceSyncStateRepository().getReferenceSyncStatesBySd(sdId)) as {
                referenceId: string;
                vectorClock: string;
              }[])
            : [];
        /* eslint-enable @typescript-eslint/no-explicit-any */
        for (const state of referenceStates) {
          if (state.vectorClock) {
            try {
              const vc = JSON.parse(state.vectorClock) as Record<string, number>;
              vectorClocks.set(state.referenceId, new Map(Object.entries(vc)));
            } catch {
              // Skip malformed vector clocks
            }
          }
        }

        // Chat channels (per-item CRDTs, like notes/tasks)
        // The concrete desktop Database has getChatChannelSyncStateRepository()
        // but the shared Database interface doesn't expose it
        /* eslint-disable @typescript-eslint/no-explicit-any */
        const chatChannelStates =
          typeof dbAny.getChatChannelSyncStateRepository === 'function'
            ? ((await dbAny
                .getChatChannelSyncStateRepository()
                .getChatChannelSyncStatesBySd(sdId)) as {
                channelId: string;
                vectorClock: string;
              }[])
            : [];
        /* eslint-enable @typescript-eslint/no-explicit-any */
        for (const state of chatChannelStates) {
          if (state.vectorClock) {
            try {
              const vc = JSON.parse(state.vectorClock) as Record<string, number>;
              vectorClocks.set(state.channelId, new Map(Object.entries(vc)));
            } catch {
              // Skip malformed vector clocks
            }
          }
        }

        return vectorClocks;
      },
      getDeletedItemIds: async () => {
        const deletedIds = new Set<string>();

        // Read all deletion log files from disk to get comprehensive deleted IDs
        // This covers all item types (notes, tasks, folders, projects)
        try {
          const files = await fsAdapter.listFiles(deletionDir);
          for (const file of files) {
            if (!file.endsWith('.log') && !file.endsWith('.deletions')) continue;
            try {
              const filePath = fsAdapter.joinPath(deletionDir, file);
              const data = await fsAdapter.readFile(filePath);
              const content = new TextDecoder().decode(data);
              for (const line of content.split('\n')) {
                const trimmed = line.trim();
                if (!trimmed) continue;
                // Parse both new format (type|id|ts|vc) and old format (id|ts)
                const parts = trimmed.split('|');
                if (parts.length === 4) {
                  // New format: itemtype|itemid|timestamp|vectorclock
                  if (parts[1]) deletedIds.add(parts[1]);
                } else if (parts.length === 2) {
                  // Old format: noteId|timestamp
                  if (parts[0]) deletedIds.add(parts[0]);
                } else if (trimmed.startsWith('{')) {
                  // Legacy JSONL format
                  try {
                    const parsed = JSON.parse(trimmed) as { itemId?: string };
                    if (parsed.itemId) deletedIds.add(parsed.itemId);
                  } catch {
                    // Skip malformed JSON
                  }
                }
              }
            } catch {
              // Skip unreadable files
            }
          }
        } catch {
          // Deletion dir may not exist yet
        }

        return deletedIds;
      },
    };

    return verifyActivityLogsOnStartup(provider, profileId, instanceId);
  }

  /**
   * Record that a note was recently edited locally.
   * This adds the note to the polling group with 'recent-edit' reason,
   * which gives it high priority for polling and keeps it in the group
   * for the configured recent edit window (default 5 minutes).
   */
  recordRecentEdit(noteId: string, sdId: string): void {
    if (!this.pollingGroup) {
      // Polling group may not be initialized yet during early startup
      return;
    }
    if (this.removedSDs.has(sdId)) return;

    this.pollingGroup.add({
      itemId: noteId,
      itemType: 'note',
      sdId,
      expectedSequences: new Map(), // No specific sequences to wait for
      reason: 'recent-edit',
    });
  }

  /**
   * Get activity logger for a specific SD
   */
  getActivityLogger(sdId: string): ActivityLogger | undefined {
    return this.sdActivityLoggers.get(sdId);
  }

  /**
   * Get all activity loggers
   */
  getActivityLoggers(): Map<string, ActivityLogger> {
    return this.sdActivityLoggers;
  }

  /**
   * Get all activity syncs
   */
  getActivitySyncs(): Map<string, ActivitySync> {
    return this.sdActivitySyncs;
  }

  /**
   * Run activity sync for a single SD, guarding against concurrent calls.
   * If a sync is already in progress for this SD, returns an empty set immediately.
   */
  private async runActivitySyncForSD(sdId: string): Promise<Set<string>> {
    if (this.sdSyncInProgress.has(sdId)) {
      return new Set<string>();
    }
    const activitySync = this.sdActivitySyncs.get(sdId);
    if (!activitySync) return new Set<string>();

    this.sdSyncInProgress.add(sdId);
    try {
      return await activitySync.syncFromOtherInstances();
    } finally {
      this.sdSyncInProgress.delete(sdId);
    }
  }

  /**
   * Get all deletion syncs
   */
  getDeletionSyncs(): Map<string, DeletionSync> {
    return this.sdDeletionSyncs;
  }

  /**
   * Get deletion logger for a specific SD
   */
  getDeletionLogger(sdId: string): DeletionLogger | undefined {
    return this.sdDeletionLoggers.get(sdId);
  }

  /**
   * Get all deletion loggers
   */
  getDeletionLoggers(): Map<string, DeletionLogger> {
    return this.sdDeletionLoggers;
  }

  /**
   * Set up file watchers and activity sync for a Storage Directory.
   * Returns an object with a runInitialSync function that performs the initial sync.
   * This allows the caller to decide whether to block on sync or run it in background.
   */
  async setupSDWatchers(
    sdId: string,
    sdPath: string,
    fsAdapter: FileSystemAdapter,
    profileId: string,
    instanceId: string,
    _storageManager: AppendLogManager, // Unused after Phase 9.2 - kept for backwards compatibility
    crdtManager: CRDTManager,
    db: Database
  ): Promise<SetupSDWatchersResult> {
    // If this SD was previously removed, allow it to be set up again
    this.removedSDs.delete(sdId);

    console.log(`[Init] Setting up watchers for SD: ${sdId} at ${sdPath}`);

    // folderLogsPath and projectsLogsPath removed - watchers removed in Phase 9.2
    const activityDir = join(sdPath, 'activity');
    const deletionDir = join(sdPath, DELETED_DIR_NAME);

    // Create and initialize ActivityLogger for this SD
    const activityLogger = new ActivityLogger(fsAdapter, activityDir);
    activityLogger.setIds(profileId, instanceId);
    await activityLogger.initialize();
    await activityLogger.findOrCreateLogFile();

    // Register the activity logger with CRDT Manager
    // Type assertion needed due to TypeScript module resolution quirk between dist and src
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    crdtManager.setActivityLogger(sdId, activityLogger as any);

    // Store logger for periodic compaction
    this.sdActivityLoggers.set(sdId, activityLogger);

    // Create and initialize DeletionLogger for this SD
    const deletionLogger = new DeletionLogger(fsAdapter, deletionDir);
    deletionLogger.setIds(profileId, instanceId);
    await deletionLogger.initialize();
    this.sdDeletionLoggers.set(sdId, deletionLogger);

    // Create ActivitySync for this SD
    // Note: We pass callbacks to connect fast path timeout to polling group
    const pollingGroupMaxDelay = this.pollingGroup?.getSettings().fastPathMaxDelayMs;
    const activitySyncCallbacks = createActivitySyncCallbacks({
      sdId,
      sdPath,
      crdtManager,
      database: db,
      // Connect fast path timeout to polling group for persistent polling
      addToPollingGroup: (
        itemType: string,
        itemId: string,
        itemSdId: string,
        expectedSequences: Map<string, number>
      ) => {
        this.addToPollingGroup(itemType, itemId, itemSdId, expectedSequences);
      },
      // Use polling group settings for max delay (default 60s), if available
      ...(pollingGroupMaxDelay !== undefined && { fastPathMaxDelayMs: pollingGroupMaxDelay }),
      ...(this.projectWindowManager ? { projectWindowManager: this.projectWindowManager } : {}),
      ...(this.eventBus ? { eventBus: this.eventBus } : {}),
      ...(this.embeddingIndexer ? { embeddingIndexer: this.embeddingIndexer } : {}),
    });

    // Build the durable watermark persistence if the database adapter supports
    // synchronous access (always true in production; may be absent in tests).
    const rawAdapter = db.getAdapter();
    const activitySyncPersistence =
      rawAdapter instanceof BetterSqliteAdapter
        ? new SqliteActivitySyncPersistence(rawAdapter.getDb(), sdId)
        : undefined;

    const activitySync = new ActivitySync(
      fsAdapter,
      instanceId,
      activityDir,
      sdId,
      activitySyncCallbacks,
      activitySyncPersistence
    );
    activitySync.setProfileId(profileId);
    if (process.env['NC_SYNC_INVARIANT_CHECK'] === '1') {
      activitySync.enableInvariantCheck();
    }

    // Clean up orphaned activity logs on startup
    await activitySync.cleanupOrphanedLogs();

    // Store the ActivitySync instance
    this.sdActivitySyncs.set(sdId, activitySync);

    // Create DeletionSync for this SD
    const deletionSyncCallbacks = createDeletionSyncCallbacks({
      sdId,
      crdtManager,
      database: db,
      ...(this.projectWindowManager ? { projectWindowManager: this.projectWindowManager } : {}),
    });

    const deletionSync = new DeletionSync(
      fsAdapter,
      instanceId,
      deletionDir,
      deletionSyncCallbacks
    );
    deletionSync.setProfileId(profileId);

    // Store the DeletionSync instance
    this.sdDeletionSyncs.set(sdId, deletionSync);

    // Set up deletion watcher
    const deletionWatcher = new NodeFileWatcher();
    await deletionWatcher.watch(deletionDir, (event) => {
      console.log(`[DeletionWatcher ${sdId}] Detected deletion log change:`, event.filename);

      // Ignore our own log file (we write to it, don't need to read it)
      // Check both new format (profileId.instanceId.log) and old format (instanceId.log)
      if (
        event.filename === `${profileId}.${instanceId}.log` ||
        event.filename === `${instanceId}.log`
      ) {
        return;
      }

      // Only process .log files
      if (!event.filename.endsWith('.log')) {
        return;
      }

      // Sync deletions from other instances
      void (async () => {
        try {
          const deletedNotes = await deletionSync.syncFromOtherInstances();
          if (deletedNotes.size > 0) {
            console.log(
              `[DeletionWatcher ${sdId}] Synced ${deletedNotes.size} deletions:`,
              Array.from(deletedNotes)
            );
          }
        } catch (error) {
          console.error(`[DeletionWatcher ${sdId}] Sync failed:`, error);
        }
      })();
    });

    this.sdDeletionWatchers.set(sdId, deletionWatcher);

    // Set up deletion polling (backup for file watcher failures)
    const deletionPollInterval = setInterval(
      () => {
        void (async () => {
          try {
            await deletionSync.syncFromOtherInstances();
          } catch (error) {
            // Don't log ENOENT - directory might not exist yet
            if (!String(error).includes('ENOENT')) {
              console.error(`[DeletionSync Poll ${sdId}] Poll failed:`, error);
            }
          }
        })();
      },
      10000 // Poll every 10 seconds
    );

    this.sdDeletionPollIntervals.set(sdId, deletionPollInterval);

    // Initial deletion sync on startup
    void deletionSync.syncFromOtherInstances().catch((error) => {
      console.error(`[DeletionSync ${sdId}] Initial sync failed:`, error);
    });

    // NOTE: Folder and project CRDT watchers removed in Phase 9.2
    // The activity log watcher is the primary sync signal for all item types.
    // When activity log contains folder|0|{seq} or project|0|{seq} entries,
    // the reloadItem callback handles loading the CRDT from disk.
    // This eliminates duplicate processing that occurred with both watchers.

    // Set up activity watcher with startup grace period
    let startupComplete = false;
    const activityWatcher = new NodeFileWatcher();
    await activityWatcher.watch(activityDir, (event) => {
      console.log(`[ActivityWatcher ${sdId}] Detected activity log change:`, event.filename);

      // Broadcast to renderer for test instrumentation
      safeBroadcast('test:file-watcher-event', {
        sdId,
        filename: event.filename,
        type: 'activity',
        gracePeriodActive: !startupComplete,
      });

      // Ignore events during startup to prevent duplicate imports
      // The initial sync (line 663) handles startup properly
      if (!startupComplete) {
        console.log(
          `[ActivityWatcher ${sdId}] Ignoring event during startup grace period:`,
          event.filename
        );
        // Broadcast for test debugging
        safeBroadcast('test:activity-watcher-debug', {
          sdId,
          filename: event.filename,
          reason: 'grace-period',
        });
        return;
      }

      // Only process .log files
      if (!event.filename.endsWith('.log')) {
        console.log(`[ActivityWatcher ${sdId}] Ignoring non-.log file:`, event.filename);
        // Broadcast for test debugging
        safeBroadcast('test:activity-watcher-debug', {
          sdId,
          filename: event.filename,
          reason: 'not-log-file',
        });
        return;
      }

      // Ignore directory creation events
      if (event.filename === '.activity') {
        console.log(`[ActivityWatcher ${sdId}] Ignoring directory event:`, event.filename);
        return;
      }

      // Parse the filename to check if it's our own log file
      // Format: {profileId}_{instanceId}.log or {instanceId}.log (old format)
      const parsed = parseActivityFilename(event.filename);
      if (parsed) {
        // Require BOTH instanceId AND profileId to match before skipping.
        // Using AND (not OR) is critical because:
        //  - Same instance, different profile → different profileId → must process
        //  - Same profile, different instance → different instanceId → must process
        // For old-format files without profileId, fall back to instanceId-only.
        const isOwnFile =
          parsed.instanceId === instanceId &&
          (parsed.profileId === null || parsed.profileId === profileId);
        if (isOwnFile) {
          console.log(
            `[ActivityWatcher ${sdId}] Ignoring own log file:`,
            event.filename,
            `(parsed: instanceId=${parsed.instanceId}, profileId=${parsed.profileId})`
          );
          // Broadcast for test debugging
          safeBroadcast('test:activity-watcher-debug', {
            sdId,
            filename: event.filename,
            reason: 'own-log',
            instanceId,
            profileId,
            parsedInstanceId: parsed.instanceId,
            parsedProfileId: parsed.profileId,
          });
          return;
        }
      }

      // Sync from other instances
      void (async () => {
        try {
          // Broadcast that we're starting sync
          safeBroadcast('test:activity-watcher-debug', {
            sdId,
            filename: event.filename,
            reason: 'starting-sync',
          });

          console.log(`[ActivitySync ${sdId}] Starting sync from other instances...`);
          const affectedNotes = await activitySync.syncFromOtherInstances();
          console.log(
            `[ActivitySync ${sdId}] Sync complete, affected notes:`,
            affectedNotes.size,
            Array.from(affectedNotes)
          );

          // Track active syncs for UI (only when actual changes detected)
          if (affectedNotes.size > 0) {
            this.addActiveSyncs(sdId, affectedNotes);
          }

          // Wait for all pending syncs to complete before broadcasting
          // This ensures CRDT state is up-to-date when renderers reload
          await activitySync.waitForPendingSyncs();

          // Reindex tags for affected notes
          if (affectedNotes.size > 0) {
            await reindexTagsForNotes(affectedNotes, crdtManager, db);
          }

          // Broadcast updates to all windows for affected notes
          if (affectedNotes.size > 0) {
            const noteIds = Array.from(affectedNotes);
            const BrowserWindow = getBrowserWindowClass();
            if (BrowserWindow) {
              console.log(
                `[ActivitySync ${sdId}] Broadcasting to ${BrowserWindow.getAllWindows().length} windows`
              );
            }
            safeBroadcast('note:external-update', {
              operation: 'sync',
              noteIds,
            });

            // Broadcast to test instrumentation
            safeBroadcast('test:activity-sync-complete', {
              sdId,
              noteIds,
            });

            // Active syncs will be cleared automatically after quiet period (debounced timer)
          } else {
            console.log(`[ActivitySync ${sdId}] No affected notes to broadcast`);
            // Broadcast that there were no affected notes
            safeBroadcast('test:activity-watcher-debug', {
              sdId,
              filename: event.filename,
              reason: 'no-affected-notes',
            });
          }
        } catch (error) {
          console.error(`[ActivityWatcher ${sdId}] Failed to sync from other instances:`, error);
          // Broadcast the error for debugging
          safeBroadcast('test:activity-watcher-debug', {
            sdId,
            filename: event.filename,
            reason: 'sync-error',
            error: String(error),
          });
        }
      })();
    });

    this.sdActivityWatchers.set(sdId, activityWatcher);

    // Set up media watcher for image sync detection
    const mediaDir = `${sdPath}/media`;
    const mediaWatcher = new NodeFileWatcher();

    // Only watch if media directory exists
    if (existsSync(mediaDir)) {
      await mediaWatcher.watch(mediaDir, (event) => {
        // Extract imageId from filename (e.g., "abc123.png" → "abc123")
        const filename = event.filename;
        const lastDotIndex = filename.lastIndexOf('.');
        if (lastDotIndex === -1) return; // No extension, not an image

        const imageId = filename.substring(0, lastDotIndex);
        const extension = filename.substring(lastDotIndex + 1).toLowerCase();

        // Only handle image files
        const imageExtensions = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'heif'];
        if (!imageExtensions.includes(extension)) return;

        // Validate imageId format (security)
        if (!isValidImageId(imageId)) {
          console.log(`[MediaWatcher ${sdId}] Ignoring invalid imageId format:`, imageId);
          return;
        }

        console.log(`[MediaWatcher ${sdId}] Image file available:`, { imageId, filename });

        // Register image in database (async, non-blocking)
        const mimeType = ImageStorage.getMimeTypeFromExtension(extension);
        if (mimeType) {
          const filePath = `${mediaDir}/${filename}`;
          getSdFileSystem()
            .stat(filePath)
            .then((stats) => {
              return db.upsertImage({
                id: imageId,
                sdId,
                filename,
                mimeType,
                width: null,
                height: null,
                size: stats.size,
                created: Date.now(),
              });
            })
            .then(() => {
              console.log(`[MediaWatcher ${sdId}] Registered synced image:`, { imageId, filename });
            })
            .catch((err: unknown) => {
              // File may have been deleted or moved, ignore
              console.log(`[MediaWatcher ${sdId}] Failed to register image:`, imageId, err);
            });
        }

        // Broadcast to all renderer windows
        safeBroadcast('image:available', {
          sdId,
          imageId,
          filename,
        });
      });
      this.sdMediaWatchers.set(sdId, mediaWatcher);
      console.log(`[Init] Media watcher set up for SD: ${sdId}`);
    } else {
      console.log(`[Init] Media directory doesn't exist yet for SD: ${sdId}, skipping watcher`);
    }

    // Background scan for synced images (non-blocking)
    void scanAndRegisterMedia(sdId, sdPath, db)
      .then((count) => {
        if (count > 0) {
          console.log(`[Init] Discovered ${count} synced images in SD: ${sdId}`);
        }
      })
      .catch((error) => {
        console.error(`[Init] Failed to scan media for SD ${sdId}:`, error);
      });

    console.log(`[Init] Watchers set up successfully for SD: ${sdId}`);

    // Read and cache profile presence files from this SD
    // This enables the Stale Sync UI to show meaningful device names
    if (this.profilePresenceReader) {
      try {
        const presences = await this.profilePresenceReader.readAllPresenceFiles(sdPath, sdId);
        console.log(`[Init] Cached ${presences.length} profile presence files for SD: ${sdId}`);
      } catch (error) {
        console.error(`[Init] Failed to read profile presence files for SD: ${sdId}`, error);
      }
    }

    // Return a function that performs the initial sync
    // This allows the caller to decide whether to await it (blocking) or run in background
    return {
      runInitialSync: async () => {
        // Perform initial sync from other instances on startup
        console.log(`[Init] Performing initial sync from other instances for SD: ${sdId}`);
        try {
          // Pass forInitialSync=true so items absent from disk are skipped immediately
          // rather than waiting through 44s of exponential-backoff retries.
          const affectedNotes = await activitySync.syncFromOtherInstances(true);

          // Track active syncs for UI (only when actual changes detected)
          if (affectedNotes.size > 0) {
            this.addActiveSyncs(sdId, affectedNotes);
          }

          // Wait for all pending syncs to complete before broadcasting
          await activitySync.waitForPendingSyncs();

          // Verify activity logs: find items with unmet expected sequences
          // This catches items that were missed due to watermark advancement
          // without successful sync (e.g., fast path timed out, iCloud slow)
          try {
            const staleItems = await this.runStartupVerification(
              sdId,
              activityDir,
              deletionDir,
              fsAdapter,
              db,
              profileId,
              instanceId
            );
            if (staleItems.length > 0) {
              console.log(
                `[Init] Startup verification found ${staleItems.length} stale items for SD: ${sdId}`
              );
              for (const item of staleItems) {
                if (item.itemType === 'note' || item.itemType === 'task') {
                  this.addToPollingGroupWithType(
                    item.itemId,
                    item.itemType,
                    sdId,
                    item.expectedSequences
                  );
                } else if (item.itemType === 'folder') {
                  // Folders are a singleton — reload immediately rather than waiting on a
                  // poll that never actually gets scheduled for this item type.
                  console.log(`[Init] Stale folder tree detected for SD: ${sdId}, reloading`);
                  try {
                    await crdtManager.reloadFolderTree(sdId);
                    const folderTree = crdtManager.getFolderTree(sdId);
                    if (folderTree) {
                      for (const folder of folderTree.getAllFolders()) {
                        await db.upsertFolder({ ...folder, sdId });
                      }
                    }
                    safeBroadcast('folder.updated', { sdId, operation: 'sync', folderId: '0' });
                  } catch (error) {
                    console.error(
                      `[Init] Failed to reload stale folder tree for SD: ${sdId}:`,
                      error
                    );
                  }
                } else if (item.itemType === 'project') {
                  // Projects are a singleton — reload immediately (reloadProjects also
                  // syncs the SQLite cache) rather than waiting on a poll that never
                  // actually gets scheduled for this item type.
                  console.log(`[Init] Stale project detected for SD: ${sdId}, reloading`);
                  try {
                    await crdtManager.reloadProjects(sdId);
                    safeBroadcast('project.modified', { sdId });
                  } catch (error) {
                    console.error(`[Init] Failed to reload stale projects for SD: ${sdId}:`, error);
                  }
                } else if (item.itemType === 'virtual-folder') {
                  console.log(`[Init] Stale smart folders detected for SD: ${sdId}, reloading`);
                  try {
                    await crdtManager.reloadSmartFolders(sdId);
                    safeBroadcast('smart_folder.updated', {
                      sdId,
                      operation: 'sync',
                      smartFolderId: '0',
                    });
                  } catch (error) {
                    console.error(
                      `[Init] Failed to reload stale smart folders for SD: ${sdId}:`,
                      error
                    );
                  }
                } else {
                  console.warn(
                    `[Init] Stale ${item.itemType} detected for SD: ${sdId} with no reload path`
                  );
                }
              }
            }
          } catch (verifyError) {
            console.error(`[Init] Startup verification failed for SD: ${sdId}:`, verifyError);
          }

          console.log(
            `[Init] Initial sync complete for SD: ${sdId}, affected notes:`,
            affectedNotes.size
          );

          // Reindex tags for affected notes
          if (affectedNotes.size > 0) {
            await reindexTagsForNotes(affectedNotes, crdtManager, db);
          }

          // Broadcast updates to all windows for affected notes
          if (affectedNotes.size > 0) {
            const noteIds = Array.from(affectedNotes);
            safeBroadcast('note:external-update', {
              operation: 'sync',
              noteIds,
            });

            // Active syncs will be cleared automatically after quiet period (debounced timer)
          }
        } catch (error) {
          console.error(`[Init] Failed to perform initial sync for SD: ${sdId}:`, error);
        } finally {
          // Mark startup as complete to allow file watcher to process subsequent changes
          // This prevents race conditions where file watcher triggers during initial sync
          startupComplete = true;
          this.gracePeriodEndedSdIds.add(sdId);
          console.log(`[Init] Startup grace period ended for SD: ${sdId}`);

          // Broadcast to renderer for test instrumentation
          safeBroadcast('test:grace-period-ended', { sdId });

          // Broadcast sync complete for UI status tracking
          safeBroadcast('sync:initial-sync-complete', { sdId });
        }

        // If the SD was removed while initial sync was running, bail out
        // without creating the poll interval or doing post-grace sync
        if (this.removedSDs.has(sdId)) {
          console.log(`[Init] SD ${sdId} was removed during initial sync, skipping poll setup`);
          return;
        }

        // Do an immediate sync to catch any changes that were ignored during the grace period
        // This is necessary because file watcher events during the grace period are dropped,
        // and we need to check for changes that might have happened during that time
        try {
          console.log(`[Init] Post-grace-period sync for SD: ${sdId}`);
          const postGraceAffectedNotes = await activitySync.syncFromOtherInstances();
          if (postGraceAffectedNotes.size > 0) {
            this.addActiveSyncs(sdId, postGraceAffectedNotes);
            console.log(
              `[Init] Post-grace-period sync found changes:`,
              Array.from(postGraceAffectedNotes)
            );
          }
        } catch (error) {
          console.error(`[Init] Post-grace-period sync failed for SD: ${sdId}:`, error);
        }

        // Final check: if SD was removed during post-grace sync, don't create poll interval
        if (this.removedSDs.has(sdId)) {
          console.log(`[Init] SD ${sdId} was removed during post-grace sync, skipping poll setup`);
          return;
        }

        // Set up polling backup for activity sync AFTER initial sync completes
        // Chokidar may miss/coalesce rapid file changes, so poll every 3 seconds as backup
        let pollCount = 0;
        const pollInterval = setInterval(() => {
          // Check if SD was removed — stop polling immediately
          if (this.removedSDs.has(sdId)) {
            clearInterval(pollInterval);
            this.sdActivityPollIntervals.delete(sdId);
            return;
          }
          void (async () => {
            pollCount++;
            try {
              // Log watermarks every 10th poll (30 seconds) for debugging
              if (pollCount % 10 === 0) {
                const watermarks = activitySync.getWatermarks();
                console.log(
                  `[ActivitySync Poll ${sdId}] Watermarks:`,
                  Object.fromEntries(watermarks)
                );
              }

              const affectedNotes = await this.runActivitySyncForSD(sdId);

              if (affectedNotes.size > 0) {
                // Track active syncs for UI
                this.addActiveSyncs(sdId, affectedNotes);

                console.log(
                  `[ActivitySync Poll ${sdId}] Found changes via poll:`,
                  Array.from(affectedNotes)
                );
                // Also log watermarks when changes found
                console.log(
                  `[ActivitySync Poll ${sdId}] Watermarks after sync:`,
                  Object.fromEntries(activitySync.getWatermarks())
                );

                // Wait for pending syncs to complete
                await activitySync.waitForPendingSyncs();

                // Reindex tags for affected notes
                await reindexTagsForNotes(affectedNotes, crdtManager, db);

                // Broadcast updates to all windows
                const noteIds = Array.from(affectedNotes);
                safeBroadcast('note:external-update', {
                  operation: 'sync',
                  noteIds,
                });

                // Active syncs will be cleared automatically after quiet period (debounced timer)
              }
            } catch (error) {
              // Don't log every poll failure, just errors
              if (!String(error).includes('ENOENT')) {
                console.error(`[ActivitySync Poll ${sdId}] Poll failed:`, error);
              }
            }
          })();
        }, 3000);

        // Store interval for cleanup
        this.sdActivityPollIntervals.set(sdId, pollInterval);
      },
    };
  }

  /**
   * Clean up watchers for a specific SD
   */
  async cleanupWatchers(sdId: string): Promise<void> {
    console.log(`[Cleanup] Cleaning up watchers for SD: ${sdId}`);

    // Mark SD as removed to prevent race conditions with async operations
    // (e.g., in-flight runFullRepoll re-adding entries after cleanup)
    this.removedSDs.add(sdId);

    // Stop and remove file watcher
    const fileWatcher = this.sdFileWatchers.get(sdId);
    if (fileWatcher) {
      await fileWatcher.unwatch();
      this.sdFileWatchers.delete(sdId);
    }

    // Stop and remove activity watcher
    const activityWatcher = this.sdActivityWatchers.get(sdId);
    if (activityWatcher) {
      await activityWatcher.unwatch();
      this.sdActivityWatchers.delete(sdId);
    }

    // Stop and remove activity poll interval
    const activityPollInterval = this.sdActivityPollIntervals.get(sdId);
    if (activityPollInterval) {
      clearInterval(activityPollInterval);
      this.sdActivityPollIntervals.delete(sdId);
    }

    // Remove activity sync
    this.sdActivitySyncs.delete(sdId);

    // Remove activity logger
    this.sdActivityLoggers.delete(sdId);

    // Stop and remove deletion watcher
    const deletionWatcher = this.sdDeletionWatchers.get(sdId);
    if (deletionWatcher) {
      await deletionWatcher.unwatch();
      this.sdDeletionWatchers.delete(sdId);
    }

    // Stop and remove deletion poll interval
    const deletionPollInterval = this.sdDeletionPollIntervals.get(sdId);
    if (deletionPollInterval) {
      clearInterval(deletionPollInterval);
      this.sdDeletionPollIntervals.delete(sdId);
    }

    // Remove deletion sync
    this.sdDeletionSyncs.delete(sdId);

    // Remove deletion logger
    this.sdDeletionLoggers.delete(sdId);

    // Stop and remove media watcher
    const mediaWatcher = this.sdMediaWatchers.get(sdId);
    if (mediaWatcher) {
      await mediaWatcher.unwatch();
      this.sdMediaWatchers.delete(sdId);
    }

    // Cancel any pending active sync timers for this SD
    const activeSyncTimer = this.activeSyncTimers.get(sdId);
    if (activeSyncTimer) {
      clearTimeout(activeSyncTimer);
      this.activeSyncTimers.delete(sdId);
    }
    this.activeSyncs.delete(sdId);

    // Remove all polling group entries for this SD
    if (this.pollingGroup) {
      this.pollingGroup.removeBySd(sdId);
    }

    console.log(`[Cleanup] Watchers cleaned up for SD: ${sdId}`);
  }

  /**
   * Wait for all pending syncs to complete with timeout
   */
  async waitForPendingSyncs(timeoutMs = 5000): Promise<void> {
    console.log('[App] Waiting for pending activity syncs...');
    const syncPromises: Promise<void>[] = [];
    for (const activitySync of this.sdActivitySyncs.values()) {
      syncPromises.push(activitySync.waitForPendingSyncs());
    }
    if (syncPromises.length > 0) {
      try {
        await Promise.race([
          Promise.all(syncPromises),
          new Promise<void>((_, reject) => {
            setTimeout(() => {
              reject(new Error('Sync timeout'));
            }, timeoutMs);
          }),
        ]);
        console.log('[App] All pending syncs completed');
      } catch {
        console.warn('[App] Pending syncs timed out after', timeoutMs, 'ms, continuing shutdown');
      }
    }
  }

  /**
   * Clean up all watchers
   */
  async cleanupAllWatchers(): Promise<void> {
    console.log('[Cleanup] Cleaning up all SD watchers');

    // Clear all active sync timers
    for (const timer of this.activeSyncTimers.values()) {
      clearTimeout(timer);
    }
    this.activeSyncTimers.clear();

    const sdIds = [
      ...new Set([
        ...this.sdFileWatchers.keys(),
        ...this.sdActivityWatchers.keys(),
        ...this.sdDeletionWatchers.keys(),
        ...this.sdMediaWatchers.keys(),
      ]),
    ];

    for (const sdId of sdIds) {
      await this.cleanupWatchers(sdId);
    }

    console.log('[Cleanup] All SD watchers cleaned up');
  }
}
