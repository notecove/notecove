/**
 * Snapshot Manager
 *
 * Manages periodic snapshot creation and flushing for CRDT documents.
 * Extracted from CRDTManagerImpl for modularity.
 */

import * as Y from 'yjs';
import type { DocumentState, ChannelDocState } from './types';
import type { AppendLogManager } from '@shared/storage';

/** The subset of DocumentState/ChannelDocState needed for threshold calculation. */
interface SnapshotTrackingState {
  editCount: number;
  lastSnapshotCheck: number;
  lastSnapshotCreated: number;
}

/**
 * SnapshotManager handles periodic snapshot creation and flushing.
 * It operates on documents owned by CRDTManagerImpl.
 */
export class SnapshotManager {
  private snapshotCheckTimer: NodeJS.Timeout | undefined;

  constructor(
    private documents: Map<string, DocumentState>,
    private applyUpdateQueues: Map<string, Promise<void>>,
    private storageManager: AppendLogManager,
    private channelDocs: Map<string, ChannelDocState> = new Map()
  ) {}

  /**
   * Start periodic snapshot checker
   * Checks all loaded notes every 10 minutes and creates snapshots if needed
   */
  startPeriodicSnapshotChecker(): void {
    // Check every 10 minutes
    const intervalMs = 10 * 60 * 1000;

    this.snapshotCheckTimer = setInterval(() => {
      this.checkAllLoadedNotesForSnapshots();
      this.checkAllLoadedChannelsForSnapshots();
    }, intervalMs);

    console.log('[SnapshotManager] Started periodic snapshot checker (every 10 minutes)');
  }

  /**
   * Check all loaded notes and create snapshots if needed
   */
  private checkAllLoadedNotesForSnapshots(): void {
    const noteIds = Array.from(this.documents.keys());

    if (noteIds.length === 0) {
      return;
    }

    console.log(`[SnapshotManager] Periodic snapshot check for ${noteIds.length} loaded notes`);

    for (const noteId of noteIds) {
      this.checkAndCreateSnapshot(noteId);
    }
  }

  /**
   * Check all loaded channels and create snapshots if needed
   */
  private checkAllLoadedChannelsForSnapshots(): void {
    const channelIds = Array.from(this.channelDocs.keys());

    if (channelIds.length === 0) {
      return;
    }

    console.log(
      `[SnapshotManager] Periodic snapshot check for ${channelIds.length} loaded channels`
    );

    for (const channelId of channelIds) {
      this.checkAndCreateChannelSnapshot(channelId);
    }
  }

  /**
   * Calculate adaptive snapshot threshold based on edit rate
   * High activity documents get more frequent snapshots
   */
  private calculateSnapshotThreshold(state: SnapshotTrackingState): number {
    const now = Date.now();
    const timeSinceLastCheck = now - state.lastSnapshotCheck;
    const timeSinceLastSnapshot = now - state.lastSnapshotCreated;

    // Calculate edits per minute
    const minutesSinceCheck = timeSinceLastCheck / (60 * 1000);
    const editsPerMinute = minutesSinceCheck > 0 ? state.editCount / minutesSinceCheck : 0;

    // Adaptive thresholds based on edit rate:
    // - Very high activity (>10 edits/min): snapshot every 10 updates
    // - High activity (5-10 edits/min): snapshot every 20 updates
    // - Medium activity (1-5 edits/min): snapshot every 50 updates
    // - Low activity (<1 edit/min): snapshot every 500 updates
    // - Also snapshot if >30 minutes since last snapshot (catch idle documents)

    if (editsPerMinute > 10) {
      return 10; // Very active
    } else if (editsPerMinute > 5) {
      return 20; // High activity
    } else if (editsPerMinute > 1) {
      return 50; // Medium activity
    } else if (timeSinceLastSnapshot > 30 * 60 * 1000) {
      return 10; // Force snapshot for idle documents (>30 min)
    } else {
      return 500; // Low activity
    }
  }

  /**
   * Check if a note needs a snapshot and create one if needed
   * Saves to DB for fast loading on next startup
   * @param noteId Note ID
   */
  checkAndCreateSnapshot(noteId: string): void {
    console.log(`[SnapshotManager] checkAndCreateSnapshot called for ${noteId}`);
    const state = this.documents.get(noteId);
    if (!state) {
      console.log(`[SnapshotManager] No state found for ${noteId}`);
      return;
    }

    try {
      // Calculate adaptive threshold based on edit rate
      const threshold = this.calculateSnapshotThreshold(state);

      console.log(
        `[SnapshotManager] Snapshot check: editCount=${state.editCount}, threshold=${threshold}, snapshotInProgress=${state.snapshotInProgress}`
      );

      // Check if a snapshot is already in progress - prevents concurrent snapshots
      if (state.snapshotInProgress) {
        console.log(`[SnapshotManager] Snapshot already in progress for ${noteId}, skipping`);
        return;
      }

      // Check if we've exceeded the edit threshold since last snapshot
      if (state.editCount < threshold) {
        console.log(`[SnapshotManager] Below threshold, skipping snapshot`);
        state.lastSnapshotCheck = Date.now();
        return;
      }

      console.log(
        `[SnapshotManager] Creating DB snapshot for note ${noteId}, editCount=${state.editCount}, threshold=${threshold}`
      );

      // Mark snapshot as in progress to prevent concurrent snapshots
      state.snapshotInProgress = true;

      // CRITICAL: Queue the snapshot operation AFTER whatever is currently in the queue
      // This ensures it waits for ALL pending updates, not just the one that just completed
      const previousOp = this.applyUpdateQueues.get(noteId) ?? Promise.resolve();
      console.log(
        `[SnapshotManager] Snapshot queuing: has pending operations = ${!!this.applyUpdateQueues.get(noteId)}`
      );

      const snapshotOp = previousOp
        .then(async () => {
          // Recheck threshold inside the queued operation to prevent duplicate snapshots
          // If another snapshot already ran and reset editCount, we skip this one
          const currentThreshold = this.calculateSnapshotThreshold(state);
          if (state.editCount < currentThreshold) {
            console.log(
              `[SnapshotManager] Skipping snapshot for ${noteId} - editCount (${state.editCount}) below threshold (${currentThreshold}), another snapshot must have run`
            );
            return;
          }

          console.log(`[SnapshotManager] Starting snapshot capture for ${noteId}`);
          // Get snapshot data (doc state and vector clock)
          // CRITICAL: await this to ensure doc and vector clock are captured atomically
          const { state: encodedState, vectorClock } = await state.snapshot.getSnapshot();

          console.log(
            `[SnapshotManager] Saving snapshot for ${noteId}, vector clock:`,
            vectorClock
          );

          // Save snapshot to DB using the encoded state we got atomically from getSnapshot()
          // This ensures the encoded state and vector clock are perfectly paired
          await this.storageManager.saveNoteSnapshot(state.sdId, noteId, encodedState, vectorClock);

          const now = Date.now();
          console.log(
            `[SnapshotManager] DB snapshot saved (threshold: ${threshold}, edits: ${state.editCount})`
          );

          // Reset edit tracking
          state.editCount = 0;
          state.lastSnapshotCreated = now;
          state.lastSnapshotCheck = now;

          console.log(`[SnapshotManager] Snapshot completed successfully for ${noteId}`);
        })
        .catch((error) => {
          console.error(`[SnapshotManager] Failed to create snapshot for note ${noteId}:`, error);
        })
        .finally(() => {
          // Clear the in-progress flag so new snapshots can be created
          state.snapshotInProgress = false;
          console.log(`[SnapshotManager] Cleared snapshotInProgress flag for ${noteId}`);

          // Clean up queue entry if this was the last operation
          if (this.applyUpdateQueues.get(noteId) === snapshotOp) {
            this.applyUpdateQueues.delete(noteId);
          }
        });

      // Update the operation queue so subsequent operations wait for this snapshot to complete
      this.applyUpdateQueues.set(noteId, snapshotOp);
    } catch (error) {
      console.error(`[SnapshotManager] Failed to create snapshot for note ${noteId}:`, error);
    }
  }

  /**
   * Check if a chat channel needs a snapshot and create one if needed.
   * Writes a real `.snapshot.zst` disk file (via AppendLogManager.saveChannelSnapshot) -
   * this is the cross-device filesystem snapshot tier, distinct from the local-only
   * SQLite DB cache tier (refreshed separately, via loadChannel/reloadChannel).
   * Shares the applyUpdateQueues map with notes/tasks for operation sequencing and
   * shutdown-flush purposes; channel IDs and note/task IDs never collide (both are
   * generated from the same globally-unique ID space).
   * @param channelId Channel ID
   */
  checkAndCreateChannelSnapshot(channelId: string): void {
    const state = this.channelDocs.get(channelId);
    if (!state) {
      return;
    }

    try {
      const threshold = this.calculateSnapshotThreshold(state);

      if (state.snapshotInProgress) {
        return;
      }

      if (state.editCount < threshold) {
        state.lastSnapshotCheck = Date.now();
        return;
      }

      state.snapshotInProgress = true;

      const previousOp = this.applyUpdateQueues.get(channelId) ?? Promise.resolve();

      const snapshotOp = previousOp
        .then(async () => {
          const currentThreshold = this.calculateSnapshotThreshold(state);
          if (state.editCount < currentThreshold) {
            return;
          }

          const encodedState = Y.encodeStateAsUpdate(state.doc.doc);
          await this.storageManager.saveChannelSnapshot(state.sdId, channelId, encodedState);

          const now = Date.now();
          state.editCount = 0;
          state.lastSnapshotCreated = now;
          state.lastSnapshotCheck = now;
        })
        .catch((error) => {
          console.error(
            `[SnapshotManager] Failed to create snapshot for channel ${channelId}:`,
            error
          );
        })
        .finally(() => {
          state.snapshotInProgress = false;

          if (this.applyUpdateQueues.get(channelId) === snapshotOp) {
            this.applyUpdateQueues.delete(channelId);
          }
        });

      this.applyUpdateQueues.set(channelId, snapshotOp);
    } catch (error) {
      console.error(`[SnapshotManager] Failed to create snapshot for channel ${channelId}:`, error);
    }
  }

  /**
   * Flush all pending updates to disk and wait for all operation queues
   * Should be called before destroy() during graceful shutdown
   */
  async flush(pendingUpdates: Set<Promise<unknown>>): Promise<void> {
    const pendingCount = pendingUpdates.size;
    const queueCount = this.applyUpdateQueues.size;

    if (pendingCount === 0 && queueCount === 0) {
      console.log('[SnapshotManager] No pending updates or operations to flush');
      return;
    }

    console.log(
      `[SnapshotManager] Flushing ${pendingCount} pending updates and ${queueCount} operation queues...`
    );
    const startTime = Date.now();

    // Wait for all pending update writes to complete
    const updatePromises = Array.from(pendingUpdates);

    // Wait for all operation queues (including snapshot operations) to complete
    const queuePromises = Array.from(this.applyUpdateQueues.values());

    await Promise.all([...updatePromises, ...queuePromises]);

    const duration = Date.now() - startTime;
    console.log(`[SnapshotManager] Flushed all pending updates and operations in ${duration}ms`);
  }

  /**
   * Get count of notes that have unsaved edits needing snapshots
   */
  getPendingSnapshotCount(): number {
    let count = 0;
    for (const state of this.documents.values()) {
      if (state.editCount > 0) {
        count++;
      }
    }
    for (const state of this.channelDocs.values()) {
      if (state.editCount > 0) {
        count++;
      }
    }
    return count;
  }

  /**
   * Create snapshots for all loaded documents with unsaved edits
   * Called during graceful shutdown to ensure all edits are persisted
   */
  async flushSnapshots(onProgress?: (current: number, total: number) => void): Promise<void> {
    // Collect notes that need snapshots (any edits since last snapshot)
    const notesNeedingSnapshots: string[] = [];
    for (const [noteId, state] of this.documents.entries()) {
      if (state.editCount > 0) {
        notesNeedingSnapshots.push(noteId);
      }
    }

    const total = notesNeedingSnapshots.length;
    if (total === 0) {
      console.log('[SnapshotManager] No notes need snapshots');
    } else {
      console.log(`[SnapshotManager] Creating shutdown snapshots for ${total} notes...`);
    }

    for (let i = 0; i < notesNeedingSnapshots.length; i++) {
      const noteId = notesNeedingSnapshots[i];
      if (!noteId) continue;
      const state = this.documents.get(noteId);

      if (state) {
        try {
          // Report progress
          if (onProgress) {
            onProgress(i + 1, total);
          }

          console.log(
            `[SnapshotManager] Creating shutdown snapshot for note ${noteId} (${i + 1}/${total})`
          );

          // CRITICAL: Wait for any in-progress operations before taking snapshot
          // This ensures we don't capture state while updates are being applied
          const pendingOp = this.applyUpdateQueues.get(noteId);
          if (pendingOp) {
            console.log(`[SnapshotManager] Waiting for pending operations for note ${noteId}...`);
            await pendingOp;
            console.log(`[SnapshotManager] Pending operations completed for note ${noteId}`);
          } else {
            console.log(`[SnapshotManager] No pending operations for note ${noteId}`);
          }

          // Recheck editCount after waiting for pending operations
          // If another snapshot already ran and reset it, skip this one
          if (state.editCount === 0) {
            console.log(
              `[SnapshotManager] Skipping shutdown snapshot for ${noteId} - editCount is 0, another snapshot must have run`
            );
            continue;
          }

          console.log(
            `[SnapshotManager] Taking shutdown snapshot for ${noteId}, editCount=${state.editCount}`
          );

          // Get snapshot data atomically (await ensures vector clock and state are paired)
          const { state: encodedState, vectorClock } = await state.snapshot.getSnapshot();

          console.log(`[SnapshotManager] Shutdown snapshot captured, vector clock:`, vectorClock);

          await this.storageManager.saveNoteSnapshot(state.sdId, noteId, encodedState, vectorClock);
          state.editCount = 0;
        } catch (error) {
          console.error(
            `[SnapshotManager] Failed to create shutdown snapshot for ${noteId}:`,
            error
          );
          // Continue with other notes
        }
      }
    }

    if (total > 0) {
      console.log(`[SnapshotManager] Completed shutdown snapshots for ${total} notes`);
    }

    await this.flushChannelSnapshots(onProgress);
  }

  /**
   * Create snapshots for all loaded channels with unsaved edits.
   * Called during graceful shutdown, same as flushSnapshots() above does for notes.
   */
  private async flushChannelSnapshots(
    onProgress?: (current: number, total: number) => void
  ): Promise<void> {
    const channelsNeedingSnapshots: string[] = [];
    for (const [channelId, state] of this.channelDocs.entries()) {
      if (state.editCount > 0) {
        channelsNeedingSnapshots.push(channelId);
      }
    }

    const total = channelsNeedingSnapshots.length;
    if (total === 0) {
      return;
    }

    console.log(`[SnapshotManager] Creating shutdown snapshots for ${total} channels...`);

    for (let i = 0; i < channelsNeedingSnapshots.length; i++) {
      const channelId = channelsNeedingSnapshots[i];
      if (!channelId) continue;
      const state = this.channelDocs.get(channelId);

      if (state) {
        try {
          if (onProgress) {
            onProgress(i + 1, total);
          }

          const pendingOp = this.applyUpdateQueues.get(channelId);
          if (pendingOp) {
            await pendingOp;
          }

          if (state.editCount === 0) {
            continue;
          }

          const encodedState = Y.encodeStateAsUpdate(state.doc.doc);
          await this.storageManager.saveChannelSnapshot(state.sdId, channelId, encodedState);
          state.editCount = 0;
        } catch (error) {
          console.error(
            `[SnapshotManager] Failed to create shutdown snapshot for channel ${channelId}:`,
            error
          );
        }
      }
    }

    console.log(`[SnapshotManager] Completed shutdown snapshots for ${total} channels`);
  }

  /**
   * Stop the periodic snapshot checker and clean up
   */
  destroy(): void {
    if (this.snapshotCheckTimer) {
      clearInterval(this.snapshotCheckTimer);
      this.snapshotCheckTimer = undefined;
      console.log('[SnapshotManager] Stopped periodic snapshot checker');
    }
  }
}
