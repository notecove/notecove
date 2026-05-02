/**
 * Timeline Builder - Groups CRDT updates into user-meaningful activity sessions
 *
 * Analyzes note history and creates timeline of editing sessions based on:
 * - Time gaps (5+ minutes of inactivity = new session)
 * - Edit count (100+ updates in single session = split)
 */

import type { FileSystemAdapter } from '../storage/types.js';
import { LogReader } from '../storage/log-reader.js';
import type { RevisionTag } from '../crdt/revision-tags-doc.js';

/**
 * Single update in note history with metadata
 */
export interface HistoryUpdate {
  instanceId: string;
  timestamp: number;
  sequence: number;
  data: Uint8Array;
}

/**
 * A single parallel branch within a BranchGroup — one instance's contribution
 * during a concurrent edit period.
 */
export interface ParallelBranch {
  instanceId: string;
  startTime: number;
  endTime: number;
  updates: HistoryUpdate[];
}

/**
 * A group of parallel branches — multiple instances that were editing concurrently
 * (without having synced each other's changes) during the same time window.
 */
export interface BranchGroup {
  /** Timestamp of the first update from the later-starting instance */
  divergeTime: number;
  branches: ParallelBranch[];
}

/**
 * Activity session - grouped set of updates
 */
export interface ActivitySession {
  id: string; // EntityId for this session
  startTime: number;
  endTime: number;
  updateCount: number;
  instanceIds: string[]; // All instances that contributed to this session
  updates: HistoryUpdate[];
  tags: RevisionTag[]; // Revision tags anchored to this session
  /** Parallel branches detected within this session (concurrent edits from multiple instances) */
  parallelBranches?: ParallelBranch[];
}

/**
 * Configuration for session detection
 */
export interface SessionConfig {
  // New session after this many milliseconds of inactivity
  idleThresholdMs: number;
  // Split session if it exceeds this many updates
  maxUpdatesPerSession: number;
}

/**
 * Default session configuration
 */
export const DEFAULT_SESSION_CONFIG: SessionConfig = {
  idleThresholdMs: 4 * 60 * 1000, // 4 minutes
  maxUpdatesPerSession: 10000, // Effectively unlimited; sub-batching handles within-session grouping
};

/**
 * A sub-batch within a session — a group of updates within a 1-minute window.
 * Used by the two-level session hierarchy UI.
 */
export interface SubBatch {
  index: number;
  startTime: number;
  endTime: number;
  updates: HistoryUpdate[];
}

/** Duration of each sub-batch window in milliseconds (1 minute). */
const SUB_BATCH_WINDOW_MS = 60 * 1000;

/**
 * Timeline builder - analyzes note history and groups into sessions
 */
export class TimelineBuilder {
  constructor(
    private readonly fs: FileSystemAdapter,
    private readonly config: SessionConfig = DEFAULT_SESSION_CONFIG
  ) {}

  /**
   * Split a session's updates into 1-minute sub-batches.
   * Each batch contains all updates within a contiguous 1-minute window,
   * measured from the first update in that batch.
   */
  static groupIntoBatches(session: ActivitySession): SubBatch[] {
    if (session.updates.length === 0) return [];

    const batches: SubBatch[] = [];
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
    let batchStart = session.updates[0]!.timestamp;
    let currentBatch: HistoryUpdate[] = [];

    for (const update of session.updates) {
      if (update.timestamp - batchStart >= SUB_BATCH_WINDOW_MS && currentBatch.length > 0) {
        // Close current batch and start a new one
        batches.push({
          index: batches.length,
          // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
          startTime: currentBatch[0]!.timestamp,
          // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
          endTime: currentBatch[currentBatch.length - 1]!.timestamp,
          updates: currentBatch,
        });
        currentBatch = [update];
        batchStart = update.timestamp;
      } else {
        currentBatch.push(update);
      }
    }

    // Push the final batch
    if (currentBatch.length > 0) {
      batches.push({
        index: batches.length,
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
        startTime: currentBatch[0]!.timestamp,
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
        endTime: currentBatch[currentBatch.length - 1]!.timestamp,
        updates: currentBatch,
      });
    }

    return batches;
  }

  /**
   * Build timeline for a note
   * Returns sessions in chronological order (oldest first)
   *
   * @param logsDir - Path to the note's logs directory (e.g., {sdPath}/notes/{noteId}/logs)
   * @param pendingUpdates - Optional peer_pending_updates rows converted to HistoryUpdate[].
   *   These are updates received via MPC that have not yet been delivered to the SD by iCloud.
   *   They are merged into the timeline so that history shows no gap during MPC sync sessions.
   */
  async buildTimeline(
    logsDir: string,
    pendingUpdates?: HistoryUpdate[]
  ): Promise<ActivitySession[]> {
    // 1. Collect all updates from log files, plus any in-DB pending peer updates
    const updates = await this.collectAllUpdates(logsDir, pendingUpdates);

    if (updates.length === 0) {
      return [];
    }

    // 2. Sort by timestamp (chronological order)
    updates.sort((a, b) => a.timestamp - b.timestamp);

    // 3. Group into sessions based on time gaps and update count
    const sessions = this.groupIntoSessions(updates);

    // 4. Annotate each session with parallel branch info.
    // Sessions are already bounded by idle gaps, so each has at most one
    // concurrent-edit period — take the first group's branches.
    for (const session of sessions) {
      const branchGroups = this.detectParallelBranches(session.updates);
      if (branchGroups.length > 0 && branchGroups[0]) {
        session.parallelBranches = branchGroups[0].branches;
      }
    }

    return sessions;
  }

  /**
   * Collect all updates from .crdtlog files in the logs directory, plus any supplied
   * pending peer updates (from peer_pending_updates DB rows, pre-converted by the caller).
   */
  private async collectAllUpdates(
    logsDir: string,
    pendingUpdates?: HistoryUpdate[]
  ): Promise<HistoryUpdate[]> {
    const allUpdates: HistoryUpdate[] = [];

    // List all log files in the directory
    const logFiles = await LogReader.listLogFiles(logsDir, this.fs);

    for (const logFile of logFiles) {
      try {
        // Read all records from this log file
        const records = await LogReader.readAllRecords(logFile.path, this.fs);

        // Add all records as updates
        for (const record of records) {
          allUpdates.push({
            instanceId: logFile.instanceId,
            timestamp: record.timestamp,
            sequence: record.sequence,
            data: record.data,
          });
        }
      } catch (error) {
        console.error(`Failed to read log file ${logFile.filename}:`, error);
        // Continue with other files
      }
    }

    if (pendingUpdates && pendingUpdates.length > 0) {
      allUpdates.push(...pendingUpdates);
    }

    return allUpdates;
  }

  /**
   * Group updates into sessions based on time gaps and update count
   * Implements hybrid approach: new session after idle threshold OR max updates
   */
  private groupIntoSessions(updates: HistoryUpdate[]): ActivitySession[] {
    if (updates.length === 0) {
      return [];
    }

    const sessions: ActivitySession[] = [];
    let currentSession: ActivitySession | null = null;

    for (const update of updates) {
      // Start new session if:
      // 1. No current session (first update)
      // 2. Time gap exceeds threshold
      // 3. Current session has too many updates
      const shouldStartNewSession =
        !currentSession ||
        update.timestamp - currentSession.endTime > this.config.idleThresholdMs ||
        currentSession.updates.length >= this.config.maxUpdatesPerSession;

      if (shouldStartNewSession) {
        // Save previous session
        if (currentSession) {
          sessions.push(currentSession);
        }

        // Start new session with deterministic ID
        // Session ID is based on first update's timestamp and instance ID
        // This ensures sessions have stable IDs across multiple timeline builds
        const sessionId = `${update.timestamp}-${update.instanceId}`;
        currentSession = {
          id: sessionId,
          startTime: update.timestamp,
          endTime: update.timestamp,
          updateCount: 1,
          instanceIds: [update.instanceId],
          updates: [update],
          tags: [],
        };
      } else if (currentSession) {
        // Add to current session
        currentSession.endTime = update.timestamp;
        currentSession.updateCount++;
        currentSession.updates.push(update);

        // Track unique instance IDs
        if (!currentSession.instanceIds.includes(update.instanceId)) {
          currentSession.instanceIds.push(update.instanceId);
        }
      }
    }

    // Don't forget the last session
    if (currentSession) {
      sessions.push(currentSession);
    }

    return sessions;
  }

  /**
   * Detect parallel branch groups in a sorted update stream.
   *
   * Two instances are considered to be on "parallel branches" when they both
   * have updates within the same idle-threshold window (i.e., neither went idle
   * before the other started). The divergeTime is the timestamp of the first
   * update from the later-starting instance during the overlap.
   *
   * @param updates - Updates sorted by timestamp (chronological)
   * @returns Array of BranchGroup (empty when no concurrent editing detected)
   */
  detectParallelBranches(updates: HistoryUpdate[]): BranchGroup[] {
    if (updates.length === 0) return [];

    // Track the last-seen timestamp for each instance
    const lastSeen = new Map<string, number>();
    // Track all updates per instance
    const byInstance = new Map<string, HistoryUpdate[]>();

    // Walk updates in chronological order; build per-instance lists and figure
    // out which time windows have overlapping activity.
    //
    // A "window" is active while at least one instance has had an update within
    // idleThresholdMs. We collect windows as [startTime, endTime] intervals
    // where multiple instances contributed.

    interface Window {
      start: number;
      end: number;
      instancesActive: Set<string>;
      /** first timestamp where a second instance joined */
      divergeTime: number | null;
    }

    let currentWindow: Window | null = null;
    const completedWindows: Window[] = [];

    for (const u of updates) {
      const prev = byInstance.get(u.instanceId);
      if (!prev) {
        byInstance.set(u.instanceId, [u]);
      } else {
        prev.push(u);
      }

      lastSeen.set(u.instanceId, u.timestamp);

      if (!currentWindow) {
        // Start a new tracking window
        currentWindow = {
          start: u.timestamp,
          end: u.timestamp,
          instancesActive: new Set([u.instanceId]),
          divergeTime: null,
        };
        continue;
      }

      // Is this update within the idle threshold of the window's end?
      const gapFromWindowEnd = u.timestamp - currentWindow.end;
      if (gapFromWindowEnd > this.config.idleThresholdMs) {
        // The window has gone idle — close it and start a new one
        completedWindows.push(currentWindow);
        currentWindow = {
          start: u.timestamp,
          end: u.timestamp,
          instancesActive: new Set([u.instanceId]),
          divergeTime: null,
        };
        continue;
      }

      // Still within the same window — extend it
      currentWindow.end = Math.max(currentWindow.end, u.timestamp);

      if (!currentWindow.instancesActive.has(u.instanceId)) {
        // A new instance just joined this window — this is the diverge point
        currentWindow.instancesActive.add(u.instanceId);
        if (currentWindow.divergeTime === null) {
          currentWindow.divergeTime = u.timestamp;
        }
      }
    }

    if (currentWindow) {
      completedWindows.push(currentWindow);
    }

    // Only windows with 2+ instances are parallel branch groups
    const branchGroups: BranchGroup[] = [];

    for (const win of completedWindows) {
      if (win.instancesActive.size < 2 || win.divergeTime === null) continue;

      const branches: ParallelBranch[] = [];
      for (const instanceId of win.instancesActive) {
        const instUpdates = (byInstance.get(instanceId) ?? []).filter(
          (u) => u.timestamp >= win.start && u.timestamp <= win.end
        );
        if (instUpdates.length === 0) continue;
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
        const first = instUpdates[0]!;
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
        const last = instUpdates[instUpdates.length - 1]!;
        branches.push({
          instanceId,
          startTime: first.timestamp,
          endTime: last.timestamp,
          updates: instUpdates,
        });
      }

      branchGroups.push({
        divergeTime: win.divergeTime,
        branches,
      });
    }

    return branchGroups;
  }

  /**
   * Annotate sessions in-place with revision tags.
   *
   * Each tag is assigned to the session that was active when the tag was created,
   * determined by comparing tag.createdAt against session time ranges. If the tag
   * falls between sessions (e.g. created slightly after a session ended), it is
   * assigned to the nearest preceding session. If the tag predates all sessions it
   * is assigned to the first session. Tags after all sessions go to the last session.
   *
   * @param sessions - Sessions to annotate (mutated in-place)
   * @param tags - Revision tags to assign
   */
  annotateSessionsWithTags(sessions: ActivitySession[], tags: RevisionTag[]): void {
    if (sessions.length === 0 || tags.length === 0) return;

    for (const tag of tags) {
      // Use historyTimestamp (the historical point being tagged) if set; otherwise
      // fall back to createdAt (when the tag was created, for legacy tags).
      const tagTime = tag.historyTimestamp ?? tag.createdAt;

      // Find the session that contains tagTime
      let assigned: ActivitySession | undefined = sessions[0];
      for (const session of sessions) {
        if (tagTime >= session.startTime) {
          assigned = session;
        }
        // Stop once we've passed the tag's time
        if (session.startTime > tagTime) break;
      }
      if (assigned) assigned.tags.push(tag);
    }
  }

  /**
   * Get statistics about a note's history
   *
   * @param logsDir - Path to the note's logs directory
   * @param pendingUpdates - Optional peer_pending_updates rows, same as buildTimeline()
   */
  async getHistoryStats(
    logsDir: string,
    pendingUpdates?: HistoryUpdate[]
  ): Promise<{
    totalUpdates: number;
    totalSessions: number;
    firstEdit: number | null;
    lastEdit: number | null;
    instanceCount: number;
    instances: string[];
  }> {
    const sessions = await this.buildTimeline(logsDir, pendingUpdates);

    if (sessions.length === 0) {
      return {
        totalUpdates: 0,
        totalSessions: 0,
        firstEdit: null,
        lastEdit: null,
        instanceCount: 0,
        instances: [],
      };
    }

    const allInstanceIds = new Set<string>();
    let totalUpdates = 0;

    for (const session of sessions) {
      totalUpdates += session.updateCount;
      session.instanceIds.forEach((id) => allInstanceIds.add(id));
    }

    const firstSession = sessions[0];
    const lastSession = sessions[sessions.length - 1];

    return {
      totalUpdates,
      totalSessions: sessions.length,
      firstEdit: firstSession ? firstSession.startTime : null,
      lastEdit: lastSession ? lastSession.endTime : null,
      instanceCount: allInstanceIds.size,
      instances: Array.from(allInstanceIds),
    };
  }
}
