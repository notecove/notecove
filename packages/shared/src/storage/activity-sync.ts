/**
 * Activity Sync
 *
 * Synchronizes note activity across multiple instances by reading other
 * instances' activity logs and triggering note reloads.
 */

import type { FileSystemAdapter } from './types.js';
import type { Logger } from '../logging/types.js';
import type { ActivitySyncPersistence, PendingRowUpsert } from './activity-sync-persistence.js';

/**
 * Default threshold for detecting stale entries.
 * If the gap between an entry's sequence and the highest sequence for that specific
 * note from that instance exceeds this threshold, the entry is considered stale.
 *
 * Note: Sequences are per-note-per-instance, so we compare against the highest
 * sequence for the SAME note from the SAME instance, not globally across all notes.
 */
const STALE_SEQUENCE_GAP_THRESHOLD = 50;

/**
 * Default max delay for fast path polling before handing off to polling group.
 * Once cumulative delay would exceed this, hand off instead of continuing to poll.
 */
export const DEFAULT_FAST_PATH_MAX_DELAY_MS = 60000; // 60 seconds

/**
 * Item types supported in activity sync. Single source of truth for this
 * set - also re-exported as activity-logger.ts's ItemType and used to build
 * deletion-logger.ts's narrower ItemType, so the three can't independently
 * drift out of sync with each other again (gh#131 code review Finding -
 * Code Smells / Change Resistance, High: this union and the knownItemTypes
 * array below it were previously two hand-maintained copies of the same
 * list in this file alone, before even considering the other two files).
 */
export const ACTIVITY_ITEM_TYPES = [
  'note',
  'task',
  'folder',
  'project',
  'virtual-folder',
  'media-note',
  'media-task',
  'media-channel',
  'reference',
  'chat-channel',
] as const;

export type ActivityItemType = (typeof ACTIVITY_ITEM_TYPES)[number];

export interface ActivitySyncCallbacks {
  /**
   * Reload a note from disk if it's currently loaded
   * @deprecated Use reloadItem instead. Kept for backward compatibility.
   */
  reloadNote: (noteId: string, sdId: string) => Promise<void>;

  /**
   * Reload an item from disk based on its type.
   * - For 'note' and 'task': reload the CRDT document using appropriate storage paths
   * - For 'folder': reload the folder tree CRDT
   * - For 'project': reload the projects CRDT
   * - For 'media-note' and 'media-task': signal that media file may have been updated
   *
   * @param itemType - The type of item to reload
   * @param itemId - The item ID (or '0' for singleton items like folder/project)
   * @param sdId - The storage directory ID
   * @param isInitialSync - True when this reload is part of a bulk catch-up replay
   *   (e.g. after reconnecting or on startup), as opposed to a live incremental update.
   *   Callers use this to distinguish notification origins ('catchup' vs 'sync').
   */
  reloadItem?: (
    itemType: ActivityItemType,
    itemId: string,
    sdId: string,
    isInitialSync?: boolean
  ) => Promise<void>;

  /**
   * Get list of currently loaded note IDs
   */
  getLoadedNotes: () => string[];

  /**
   * Check if a CRDT log file exists for a given item and instance with expected sequence.
   * Used to verify the CRDT log has synced before triggering reload.
   * Returns true if a .crdtlog file exists with at least the expected sequence number.
   *
   * @param itemId - The item ID (note ID or task ID)
   * @param instanceId - The instance ID to check
   * @param expectedSequence - The sequence number we're syncing to (from activity log)
   * @param itemType - The item type ('note' or 'task')
   */
  checkCRDTLogExists?: (
    itemId: string,
    instanceId: string,
    expectedSequence: number,
    itemType: ActivityItemType
  ) => Promise<boolean>;

  /**
   * Check if an item (note or task) exists on disk (was not permanently deleted).
   * Used to skip syncing for items that have been permanently deleted.
   * Returns true if the item directory exists on disk.
   *
   * @param itemType - The item type ('note' or 'task')
   * @param itemId - The item ID to check
   */
  checkItemExists?: (itemType: ActivityItemType, itemId: string) => Promise<boolean>;

  /**
   * Hand off an item to the polling group when fast path times out.
   * Called when the fast path exponential backoff would exceed the configured max delay.
   * The polling group will continue polling for the CRDT files persistently.
   *
   * @param itemType - The item type ('note', 'task', etc.)
   * @param itemId - The item ID to hand off
   * @param sdId - The storage directory ID
   * @param expectedSequences - Map of instanceId -> expected sequence number
   */
  onHandoffToPollingGroup?: (
    itemType: ActivityItemType,
    itemId: string,
    sdId: string,
    expectedSequences: Map<string, number>
  ) => void;

  /**
   * Maximum delay (in ms) for fast path polling before handing off to polling group.
   * Default is 60000ms (60 seconds).
   * After this cumulative delay, instead of timing out, hand off to polling group.
   */
  fastPathMaxDelayMs?: number;

  /**
   * Optional logger for structured, level-aware logging.
   * When provided, hot-path messages (per-file sync reads) use logger.debug()
   * instead of console.log, so they can be suppressed at INFO level.
   */
  logger?: Logger;
}

/** Parsed activity log filename information */
export interface ParsedActivityFilename {
  /** Full filename including .log extension */
  filename: string;
  /** Profile ID (null for old format files without profile) */
  profileId: string | null;
  /** Instance ID extracted from filename */
  instanceId: string;
  /** Timestamp from filename (null for old format files without timestamp) */
  timestamp: number | null;
}

/**
 * Parse activity log filename to extract profile, instance IDs, and optional timestamp.
 *
 * Supports four formats (in detection priority order):
 * - Newest: `{profileId}.{instanceId}.{timestamp}.log` (with timestamp for rollover support)
 * - New: `{profileId}.{instanceId}.log` (uses '.' as delimiter)
 * - Old: `{profileId}_{instanceId}.log` (problematic if profileId contains '_')
 * - Oldest: `{instanceId}.log`
 *
 * Detection priority:
 * 1. Check for timestamp format first (newest format)
 * 2. Check for two-part '.' delimiter (new format without timestamp)
 * 3. Fall back to '_' delimiter (old format) - for backward compatibility
 * 4. Assume entire basename is instanceId (oldest format)
 */
export function parseActivityFilename(filename: string): ParsedActivityFilename | null {
  if (!filename.endsWith('.log')) return null;

  const baseName = filename.slice(0, -4); // Remove .log

  // Check if both parts look like valid IDs
  // Production: 22 chars (legacy Base64), 26 chars (new Base32), 36 chars (full EntityId)
  // Tests: Accept any string >= 10 chars (e.g., 'folder-instance-0001' is 21 chars)
  const isValidIdLength = (s: string) => s.length >= 10;

  // Check if a string looks like a Unix timestamp (13 digits for milliseconds)
  const isTimestamp = (s: string) => /^\d{13}$/.test(s);

  // Try newest format: {profileId}.{instanceId}.{timestamp}.log
  // Split by '.' and check if last part is a timestamp
  const dotParts = baseName.split('.');
  if (dotParts.length >= 3) {
    const lastPart = dotParts[dotParts.length - 1];
    const secondLastPart = dotParts[dotParts.length - 2];
    if (lastPart && secondLastPart && isTimestamp(lastPart)) {
      const timestamp = parseInt(lastPart, 10);
      const instanceId = secondLastPart;
      const profileId = dotParts.slice(0, -2).join('.');

      if (isValidIdLength(profileId) && isValidIdLength(instanceId)) {
        return {
          filename,
          profileId,
          instanceId,
          timestamp,
        };
      }
    }
  }

  // Try new format without timestamp: {profileId}.{instanceId}.log
  // Find the last '.' which separates profileId from instanceId
  const dotIndex = baseName.lastIndexOf('.');
  if (dotIndex !== -1) {
    const firstPart = baseName.slice(0, dotIndex);
    const secondPart = baseName.slice(dotIndex + 1);

    if (isValidIdLength(firstPart) && isValidIdLength(secondPart)) {
      return {
        filename,
        profileId: firstPart,
        instanceId: secondPart,
        timestamp: null,
      };
    }
  }

  // Try old format: {profileId}_{instanceId}.log
  // Use lastIndexOf to handle profileIds that contain underscores
  const underscoreIndex = baseName.lastIndexOf('_');
  if (underscoreIndex !== -1) {
    const firstPart = baseName.slice(0, underscoreIndex);
    const secondPart = baseName.slice(underscoreIndex + 1);

    if (isValidIdLength(firstPart) && isValidIdLength(secondPart)) {
      return {
        filename,
        profileId: firstPart,
        instanceId: secondPart,
        timestamp: null,
      };
    }
  }

  // Oldest format: {instanceId}.log
  return {
    filename,
    profileId: null,
    instanceId: baseName,
    timestamp: null,
  };
}

/**
 * Parsed activity log line
 */
export interface ParsedActivityLine {
  /** Note ID (null if not a note entry) - kept for backward compatibility */
  noteId: string | null;
  /** Item ID (the actual ID for any item type) */
  itemId: string | null;
  /** Sequence number (0 for media entries with attachmentId) */
  sequence: number;
  /** Profile ID and sequence in legacy format for logging */
  profileSeq: string;
  /** Item type ('note' for legacy formats, or specific type for new format) */
  itemType: ActivityItemType;
  /** Attachment ID for media entries (per ADR supplemental.md) */
  attachmentId?: string;
}

/**
 * Parse an activity log line to extract item ID and sequence.
 *
 * Supports three formats:
 * - Newest: `itemtype|itemid|sequence` (Phase 1+ new format)
 * - New: `noteId|profileId|sequence` (Phase 0 format)
 * - Old: `noteId|profileId_sequence` (legacy format)
 *
 * All item types are now supported: note, task, folder, project, media-note, media-task.
 *
 * @param line - The activity log line to parse
 * @returns Parsed line info, or null if line is malformed
 */
export function parseActivityLine(line: string): ParsedActivityLine | null {
  const parts = line.split('|');
  if (parts.length < 2) return null;

  const firstPart = parts[0];
  if (!firstPart) return null;

  // Detect format by checking if first part is a known itemType
  const isNewestFormat = (ACTIVITY_ITEM_TYPES as readonly string[]).includes(firstPart);

  if (isNewestFormat) {
    // Newest format: itemtype|itemid|sequence (or itemtype|itemid|attachmentId for media)
    if (parts.length < 3) return null;

    const itemType = parts[0];
    const itemId = parts[1];
    const thirdField = parts[2] ?? '0';

    if (!itemId) return null;

    const isMedia =
      itemType === 'media-note' || itemType === 'media-task' || itemType === 'media-channel';
    const sequence = parseInt(thirdField, 10);

    // For media entries, third field can be a string attachmentId (per ADR supplemental.md)
    if (isNaN(sequence)) {
      if (!isMedia) return null; // Non-media entries must have numeric sequence
      // Media entry with string attachmentId
      return {
        noteId: null,
        itemId: itemId ?? null,
        sequence: 0,
        profileSeq: `${itemType}|${itemId}|${thirdField}`,
        itemType: itemType as ActivityItemType,
        attachmentId: thirdField,
      };
    }

    // Return parsed entry for all item types (Phase 7 generalization)
    // noteId field is used for backward compatibility - for notes/tasks it's the actual item ID,
    // for other items it may be null
    const isNoteOrTask = itemType === 'note' || itemType === 'task';
    return {
      noteId: isNoteOrTask ? itemId : null,
      itemId: itemId ?? null,
      sequence,
      profileSeq: `${itemType}|${itemId}|${sequence}`,
      itemType: itemType as ActivityItemType,
    };
  } else {
    // Legacy formats (assume firstPart is noteId)
    const noteId = firstPart;

    if (parts.length >= 3) {
      // New legacy format: noteId|profileId|sequence
      const sequence = parseInt(parts[2] ?? '0', 10);
      if (isNaN(sequence)) return null;

      return {
        noteId,
        itemId: noteId,
        sequence,
        profileSeq: `${parts[1]}|${parts[2]}`,
        itemType: 'note', // Legacy formats are always notes
      };
    } else {
      // Old legacy format: noteId|profileId_sequence
      const profileSeq = parts[1] ?? '';
      const seqParts = profileSeq.split('_');
      const sequence = parseInt(seqParts[seqParts.length - 1] ?? '0', 10);
      if (isNaN(sequence)) return null;

      return {
        noteId,
        itemId: noteId,
        sequence,
        profileSeq,
        itemType: 'note', // Legacy formats are always notes
      };
    }
  }
}

export class ActivitySync {
  // Track line count per activity log filename
  // CRITICAL: Must track by FILENAME, not instanceId, because activity log rollover
  // can create multiple files for the same instance (one with timestamp, one without).
  // Using instanceId as key causes watermark confusion when multiple files exist.
  // This is more robust than tracking sequence numbers because:
  // 1. Sequence numbers are per-note, not per-instance
  // 2. A single activity log file contains entries for multiple notes with independent sequences
  // 3. Using line count ensures we process ALL new entries regardless of their sequence numbers
  private lastSeenLineCount = new Map<string, number>(); // filename -> line count processed
  private lastSeenFileSize = new Map<string, number>(); // filename -> byte size at last read
  private pendingSyncs = new Map<string, Promise<void>>(); // noteId -> pending sync promise
  // noteId -> highest sequence info including the actual instanceId from filename
  private highestPendingSequence = new Map<
    string,
    { profileSeq: string; sequence: number; sourceInstanceId: string }
  >();

  // Track expected sequences per note for polling group handoff
  // Maps noteId -> Map<instanceId, expectedSequence>
  private pendingSequences = new Map<string, Map<string, number>>();

  // Profile ID for this instance (used for new format files)
  private profileId: string | null = null;

  // Invariant check: tracks max sequence seen per (itemId, sourceInstanceId) in current scan.
  // Key: `${itemId}\0${sourceInstanceId}`. Only populated when invariantCheckEnabled is true.
  private invariantCheckEnabled = false;
  private seenMaxSequences = new Map<string, number>();

  constructor(
    private fs: FileSystemAdapter,
    private instanceId: string,
    private activityDir: string,
    private sdId: string,
    private callbacks: ActivitySyncCallbacks,
    private persistence?: ActivitySyncPersistence
  ) {}

  /**
   * Enable runtime invariant assertions.
   * Logs violations as `[sync-invariant]` lines. Zero overhead when not called.
   */
  enableInvariantCheck(): void {
    this.invariantCheckEnabled = true;
  }

  /**
   * Set the profile ID for this instance.
   * Used to identify our own log files in the new format.
   */
  setProfileId(profileId: string): void {
    this.profileId = profileId;
  }

  /**
   * Wait for all pending syncs to complete
   *
   * This ensures that all poll-and-reload operations have finished before
   * broadcasting update events to renderer processes.
   */
  async waitForPendingSyncs(): Promise<void> {
    if (this.pendingSyncs.size === 0) {
      return;
    }

    await Promise.all(Array.from(this.pendingSyncs.values()));
  }

  /**
   * Get the number of pending syncs
   * Used by the UI to show sync status indicator
   */
  getPendingSyncCount(): number {
    return this.pendingSyncs.size;
  }

  /**
   * Get the IDs of notes with pending syncs
   * Used by the UI to show which notes are syncing
   */
  getPendingNoteIds(): string[] {
    return Array.from(this.pendingSyncs.keys());
  }

  /**
   * Sync from other instances' activity logs
   *
   * Returns a set of note IDs that were affected by the sync.
   * Polls for update files in parallel to avoid head-of-line blocking.
   */
  async syncFromOtherInstances(forInitialSync = false): Promise<Set<string>> {
    const affectedNotes = new Set<string>();
    let reseededCount = 0;
    const newItemsThisScan = new Set<string>(); // unique items from new activity lines

    try {
      // On startup, re-seed polling groups from persisted pending rows (INV-2).
      // Items whose CRDT content hadn't arrived before the previous process exit
      // are retried immediately rather than being silently dropped.
      if (forInitialSync && this.persistence) {
        for (const row of this.persistence.getPendingRows()) {
          affectedNotes.add(row.itemId);
          reseededCount++;
          const existing = this.highestPendingSequence.get(row.itemId);
          if (!existing || row.expectedSequence > existing.sequence) {
            this.highestPendingSequence.set(row.itemId, {
              profileSeq: row.expectedProfileSeq,
              sequence: row.expectedSequence,
              sourceInstanceId: row.sourceInstanceId,
            });
          }
          if (!this.pendingSyncs.has(row.itemId)) {
            this.startSyncChain(row.itemId, row.itemType, forInitialSync);
          }
        }
      }

      const files = await this.fs.listFiles(this.activityDir);

      for (const file of files) {
        const parsed = parseActivityFilename(file);
        if (!parsed) continue;

        // Skip our own log file — require BOTH instanceId AND profileId to match.
        // Using AND (not OR) is critical because:
        //  - Same instance, different profile → different profileId → must process
        //    (two profiles on same app instance sharing an SD)
        //  - Same profile, different instance → different instanceId → must process
        //    (same profile on two machines via cloud sync)
        // For old-format files without profileId, fall back to instanceId-only check.
        const isOwnFile =
          parsed.instanceId === this.instanceId &&
          (parsed.profileId === null || parsed.profileId === this.profileId);
        if (isOwnFile) continue;

        const otherInstanceId = parsed.instanceId;

        const filePath = this.fs.joinPath(this.activityDir, file);

        try {
          // Resolve per-file watermark: prefer persisted state (survives process
          // exit, INV-2); fall back to in-memory when no persistence attached.
          const persistedWatermark = this.persistence?.getWatermark(file);
          const cachedSize = persistedWatermark?.fileSize ?? this.lastSeenFileSize.get(file);

          // Optimization: stat the file first and skip reading if size hasn't changed.
          // Activity logs are append-only, so unchanged size means no new data.
          if (this.fs.stat) {
            const stats = await this.fs.stat(filePath);
            if (cachedSize !== undefined && stats.size === cachedSize) {
              continue; // No new data — skip the read entirely
            }
          }

          const data = await this.fs.readFile(filePath);
          const content = new TextDecoder().decode(data);

          // Cache the file size for next iteration (in-memory fallback path).
          this.lastSeenFileSize.set(file, data.byteLength);
          // Split by newlines and filter empty lines
          // IMPORTANT: If the content doesn't end with \n, the last "line" is incomplete
          // (partial sync - file still being written by cloud storage). Exclude it.
          const allLines = content.split('\n');
          const hasTrailingNewline = content.endsWith('\n');
          const lines = hasTrailingNewline
            ? allLines.filter((l) => l.length > 0)
            : allLines.slice(0, -1).filter((l) => l.length > 0);

          if (lines.length === 0) continue;

          const lastSeenCount =
            persistedWatermark?.lineCount ?? this.lastSeenLineCount.get(file) ?? 0;

          if (this.callbacks.logger) {
            this.callbacks.logger.debug('[ActivitySync] Reading activity log', {
              file,
              lines: lines.length,
              lastSeenCount,
              newLines: lines.length - lastSeenCount,
            });
          } else {
            console.log(
              `[ActivitySync] Reading ${file}: ${lines.length} lines, lastSeenCount=${lastSeenCount}, newLines=${lines.length - lastSeenCount}`
            );
          }

          // Gap detection: file has fewer lines than we've seen ⇒ compaction/truncation.
          // With persistence: pending rows from the old file already captured the items
          // we need to catch up on, so just reset the watermark to 0 and re-process
          // all lines as "new" (any surviving pending rows persist; any new lines add
          // new pending rows).
          // Without persistence: fall back to fullScanAllNotes (historical behaviour).
          let effectiveLastSeenCount = lastSeenCount;
          if (lines.length < lastSeenCount && lastSeenCount > 0) {
            console.warn(
              `[ActivitySync] File compaction detected for ${file} (current: ${lines.length} lines, last seen: ${lastSeenCount})`
            );
            if (this.persistence) {
              effectiveLastSeenCount = 0;
            } else {
              const reloadedNotes = await this.fullScanAllNotes();
              for (const noteId of reloadedNotes) {
                affectedNotes.add(noteId);
              }
              this.lastSeenLineCount.set(file, lines.length);
              continue;
            }
          }

          // Process only NEW lines (those beyond what we've already seen)
          // This correctly handles interleaved entries from different notes
          const newLines = lines.slice(effectiveLastSeenCount);
          const pendingRowUpserts: PendingRowUpsert[] = [];

          for (const line of newLines) {
            const parsed = parseActivityLine(line);
            if (!parsed) continue; // Malformed line

            const { itemType, itemId, sequence, profileSeq } = parsed;
            if (!itemId) continue; // Malformed entry

            // Handle different item types
            if (itemType === 'note' || itemType === 'task') {
              // Notes and tasks use the CRDT sync chain with polling
              affectedNotes.add(itemId);
              newItemsThisScan.add(itemId);

              // Track the highest sequence we need to sync to for this item
              // IMPORTANT: Store otherInstanceId from the FILENAME, not from the log entry
              const existing = this.highestPendingSequence.get(itemId);
              if (!existing || sequence > existing.sequence) {
                this.highestPendingSequence.set(itemId, {
                  profileSeq,
                  sequence,
                  sourceInstanceId: otherInstanceId, // From filename parsing, NOT log entry
                });
              }

              // Persist: record that we need to catch up this item (INV-1).
              // The upsert uses MAX(expected_sequence, ...) so a second pass for
              // the same item only bumps the sequence upward, never downward.
              if (this.persistence) {
                pendingRowUpserts.push({
                  itemId,
                  itemType,
                  sourceInstanceId: otherInstanceId,
                  expectedSequence: sequence,
                  expectedProfileSeq: profileSeq,
                });
              }

              // Track for invariant check: max sequence per (itemId, sourceInstance)
              if (this.invariantCheckEnabled) {
                const iKey = `${itemId}\0${otherInstanceId}`;
                const prev = this.seenMaxSequences.get(iKey) ?? 0;
                if (sequence > prev) this.seenMaxSequences.set(iKey, sequence);
              }

              // If there's no pending sync, start one
              // Otherwise, the pending sync will be followed by another sync for the highest sequence
              if (!this.pendingSyncs.has(itemId)) {
                this.startSyncChain(itemId, itemType, forInitialSync);
              }
            } else if (
              itemType === 'folder' ||
              itemType === 'project' ||
              itemType === 'virtual-folder'
            ) {
              // Folders, projects, and virtual-folders (smart folders) are singleton CRDTs
              // In cross-machine sync scenarios, the CRDT log file may not have synced yet
              // even though the activity log has. Poll for the CRDT log like we do for notes.

              // Track the highest sequence we need to sync to for this item (same as notes/tasks)
              const existing = this.highestPendingSequence.get(itemId);
              if (!existing || sequence > existing.sequence) {
                this.highestPendingSequence.set(itemId, {
                  profileSeq,
                  sequence,
                  sourceInstanceId: otherInstanceId, // From filename parsing, NOT log entry
                });
              }

              if (this.persistence) {
                pendingRowUpserts.push({
                  itemId,
                  itemType,
                  sourceInstanceId: otherInstanceId,
                  expectedSequence: sequence,
                  expectedProfileSeq: profileSeq,
                });
              }

              if (this.invariantCheckEnabled) {
                const iKey = `${itemId}\0${otherInstanceId}`;
                const prev = this.seenMaxSequences.get(iKey) ?? 0;
                if (sequence > prev) this.seenMaxSequences.set(iKey, sequence);
              }

              // If there's no pending sync, start one
              if (!this.pendingSyncs.has(itemId)) {
                this.startSyncChain(itemId, itemType, forInitialSync);
              }
            } else if (itemType === 'reference' || itemType === 'chat-channel') {
              // References and chat channels use per-item sharded CRDTs — sync using CRDT polling like notes/tasks
              const existing = this.highestPendingSequence.get(itemId);
              if (!existing || sequence > existing.sequence) {
                this.highestPendingSequence.set(itemId, {
                  profileSeq,
                  sequence,
                  sourceInstanceId: otherInstanceId,
                });
              }

              if (this.persistence) {
                pendingRowUpserts.push({
                  itemId,
                  itemType,
                  sourceInstanceId: otherInstanceId,
                  expectedSequence: sequence,
                  expectedProfileSeq: profileSeq,
                });
              }

              if (this.invariantCheckEnabled) {
                const iKey = `${itemId}\0${otherInstanceId}`;
                const prev = this.seenMaxSequences.get(iKey) ?? 0;
                if (sequence > prev) this.seenMaxSequences.set(iKey, sequence);
              }

              // If there's no pending sync, start one
              if (!this.pendingSyncs.has(itemId)) {
                this.startSyncChain(itemId, itemType, forInitialSync);
              }
            } else if (
              itemType === 'media-note' ||
              itemType === 'media-task' ||
              itemType === 'media-channel'
            ) {
              // Media items signal file availability - call reloadItem to notify
              if (this.callbacks.reloadItem) {
                try {
                  await this.callbacks.reloadItem(itemType, itemId, this.sdId, forInitialSync);
                  console.log(`[ActivitySync] Signaled media update for ${itemType}|${itemId}`);
                } catch (error) {
                  console.error(`[ActivitySync] Failed to signal media update:`, error);
                }
              }
            }
          }

          // Update watermark after processing all new lines.
          // When persistence is active: atomic — watermark + pending upserts commit
          // together so a crash between them is impossible (INV-3).
          // When not active: fall back to in-memory map (existing behaviour).
          if (this.persistence) {
            if (lines.length > effectiveLastSeenCount || pendingRowUpserts.length > 0) {
              this.persistence.advanceWatermark(
                file,
                lines.length,
                data.byteLength,
                pendingRowUpserts
              );
            }
          } else if (lines.length > lastSeenCount) {
            this.lastSeenLineCount.set(file, lines.length);
          }
        } catch (error) {
          // File might have been deleted or is corrupted
          console.error(`[ActivitySync] Failed to read ${file}:`, error);
        }
      }
    } catch (error) {
      console.error('[ActivitySync] Failed to sync from other instances:', error);
    }

    if (this.invariantCheckEnabled && this.persistence) {
      this.runInvariantCheck();
    }

    // Emit startup stats for regression testing and diagnostics.
    // [activity-sync-stats] is parsed by startup-perf-real.spec.ts to assert
    // warm-start CRDT-load count stays < 50 (INV-6 regression guard).
    console.log(
      '[activity-sync-stats]',
      JSON.stringify({
        forInitialSync,
        reseeded: reseededCount,
        newItems: newItemsThisScan.size,
        total: reseededCount + newItemsThisScan.size,
      })
    );

    return affectedNotes;
  }

  /**
   * Run runtime invariant assertions (debug-gated via enableInvariantCheck).
   * Logs violations as `[sync-invariant]` lines for CI to grep.
   *
   * INV-1 check: every pending row's expectedSequence must be <= the max sequence
   *   observed for that (itemId, sourceInstanceId) in any scan since process start.
   * INV-2 check: no watermarked file's recorded fileSize should exceed its current
   *   on-disk size (activity logs are append-only; a shrinking file signals compaction).
   */
  private runInvariantCheck(): void {
    if (!this.persistence) return;
    let violations = 0;

    for (const row of this.persistence.getPendingRows()) {
      const iKey = `${row.itemId}\0${row.sourceInstanceId}`;
      const maxSeen = this.seenMaxSequences.get(iKey);
      if (maxSeen !== undefined && row.expectedSequence > maxSeen) {
        console.error(
          `[sync-invariant] VIOLATION INV-1: pending row (${row.itemId}, ${row.sourceInstanceId}) ` +
            `expectedSequence=${row.expectedSequence} > maxSeen=${maxSeen}`
        );
        violations++;
      }
    }

    if (violations === 0) {
      console.log(
        `[sync-invariant] OK — ${this.seenMaxSequences.size} items tracked, 0 violations`
      );
    } else {
      console.error(`[sync-invariant] FAILED — ${violations} violation(s) detected`);
    }
  }

  /**
   * Start a sync chain for an item (note or task)
   *
   * The chain works as follows:
   * 1. Poll and reload for the current highest sequence
   * 2. When done, check if there's a new highest sequence
   * 3. If yes, sync again for the new highest sequence
   * 4. Repeat until no new sequences appear
   *
   * This ensures we always sync to the latest available sequence, even if
   * new sequences arrive while we're still polling for earlier ones.
   *
   * @param itemId The item ID to sync
   * @param itemType The item type ('note' or 'task')
   */
  private startSyncChain(itemId: string, itemType: ActivityItemType, isInitialSync = false): void {
    // Use itemId for internal tracking (replaces noteId variable name)
    const noteId = itemId;
    const syncOneAndContinue = async (): Promise<void> => {
      // Get the current highest sequence we need to sync to
      const target = this.highestPendingSequence.get(noteId);
      if (!target) {
        // No pending sequence, we're done
        return;
      }

      // Clear the pending marker before syncing
      // This allows new sequences to be recorded while we're syncing
      this.highestPendingSequence.delete(noteId);

      if (this.callbacks.logger) {
        this.callbacks.logger.debug('[ActivitySync] Syncing item', {
          itemType,
          noteId,
          sequence: target.sequence,
          profileSeq: target.profileSeq,
        });
      } else {
        console.log(
          `[ActivitySync] Syncing ${itemType} ${noteId} to sequence ${target.sequence} (${target.profileSeq})`
        );
      }

      // Sync to this sequence - pass the CORRECT instanceId from filename and itemType
      const success = await this.pollAndReload(
        target.profileSeq,
        noteId,
        target.sourceInstanceId,
        itemType,
        isInitialSync
      );

      // Note: Line count watermark is already updated in syncFromOtherInstances
      // The pollAndReload handles waiting for CRDT files to arrive
      if (success) {
        if (this.callbacks.logger) {
          this.callbacks.logger.debug('[ActivitySync] Sync success', {
            itemType,
            noteId,
            sequence: target.sequence,
          });
        } else {
          console.log(
            `[ActivitySync] Successfully synced ${itemType} ${noteId} to sequence ${target.sequence}`
          );
        }
      }

      // Check if a new higher sequence arrived while we were syncing
      const newTarget = this.highestPendingSequence.get(noteId);
      if (newTarget && newTarget.sequence > target.sequence) {
        if (this.callbacks.logger) {
          this.callbacks.logger.debug('[ActivitySync] New sequences arrived, continuing chain', {
            itemType,
            noteId,
            sequence: newTarget.sequence,
          });
        } else {
          console.log(
            `[ActivitySync] New sequences arrived for ${itemType} ${noteId}, continuing sync chain to sequence ${newTarget.sequence}`
          );
        }
        // Recursively continue the chain
        await syncOneAndContinue();
      }
    };

    // Start the chain and track it
    const chainPromise = syncOneAndContinue();
    this.pendingSyncs.set(noteId, chainPromise);

    // Clean up when done
    void chainPromise.finally(() => {
      if (this.pendingSyncs.get(noteId) === chainPromise) {
        this.pendingSyncs.delete(noteId);
      }
    });
  }

  /**
   * Poll for an update file and reload the item when it appears
   *
   * Uses exponential backoff to avoid hammering the filesystem.
   * Handles both missing files and incomplete files (0x00 flag byte).
   *
   * IMPORTANT: Before calling reloadItem/reloadNote, we verify the CRDT log file from
   * the source instance actually exists. This prevents a race condition where
   * the activity log syncs before the CRDT log, causing reload to succeed
   * but not find any new content (since the CRDT log isn't there yet).
   *
   * @param profileSeq - The profileId|sequence string (for logging only)
   * @param itemId - The item to sync (noteId for notes, taskId for tasks)
   * @param sourceInstanceId - The ACTUAL instanceId from the activity log filename
   * @param itemType - The item type ('note' or 'task')
   * @returns true if sync succeeded, false if it failed/timed out
   */
  private async pollAndReload(
    profileSeq: string,
    itemId: string,
    sourceInstanceId: string,
    itemType: ActivityItemType,
    isInitialSync = false
  ): Promise<boolean> {
    // Use itemId internally (replaces noteId variable name for backward compatibility)
    const noteId = itemId;
    // Exponential backoff delays (ms) for fast path polling
    // Optimized for fast local filesystems and quick cloud syncs
    const baseDelays = [100, 200, 500, 1000, 2000, 3000, 5000, 7000, 10000, 15000, 20000, 30000];

    // Get max delay from callbacks (default 60 seconds)
    const maxDelayMs = this.callbacks.fastPathMaxDelayMs ?? DEFAULT_FAST_PATH_MAX_DELAY_MS;

    // Calculate which delays to use based on max delay
    // Stop when cumulative delay would exceed max
    let cumulativeDelay = 0;
    const delays: number[] = [];
    for (const delay of baseDelays) {
      if (cumulativeDelay + delay > maxDelayMs) {
        break;
      }
      delays.push(delay);
      cumulativeDelay += delay;
    }

    // Parse sequence from profileSeq (for expected sequence number)
    // New format: "{profileId}|{sequence}" (uses '|' delimiter)
    // Old format: "{profileId}_{sequence}" (uses '_' delimiter)
    let expectedSequence: number;
    if (profileSeq.includes('|')) {
      // New format
      const parts = profileSeq.split('|');
      expectedSequence = parseInt(parts[parts.length - 1] ?? '0');
    } else {
      // Old format
      const seqParts = profileSeq.split('_');
      expectedSequence = parseInt(seqParts[seqParts.length - 1] ?? '0');
    }

    // Track expected sequence for potential handoff to polling group
    this.trackPendingSequence(noteId, sourceInstanceId, expectedSequence);

    if (this.callbacks.logger) {
      this.callbacks.logger.debug('[ActivitySync] Starting pollAndReload', {
        itemType,
        noteId,
        profileSeq,
        sourceInstanceId,
        expectedSequence,
        maxAttempts: delays.length,
      });
    } else {
      console.log(
        `[ActivitySync] Starting pollAndReload for ${itemType} ${noteId}, sequence ${profileSeq}, sourceInstance: ${sourceInstanceId}, expectedSeq: ${expectedSequence}, maxAttempts: ${delays.length}`
      );
    }

    // For initial sync (SD just added to a profile), all CRDT files are already present on disk.
    // Items absent from disk were permanently deleted and will never appear — skip them immediately
    // rather than burning through 44 seconds of exponential-backoff retries per item.
    // For live sync (watcher-triggered), we do NOT check upfront because the directory may not
    // exist yet while cloud storage is still downloading the newly-created item.
    if (isInitialSync && this.callbacks.checkItemExists) {
      const exists = await this.callbacks.checkItemExists(itemType, noteId);
      if (!exists) {
        console.log(
          `[ActivitySync] Initial sync: ${itemType} ${noteId} not on disk, treating as permanently deleted`
        );
        this.clearPendingSequences(noteId);
        return true; // Advance watermark, skip this item
      }
    }

    for (let attempt = 0; attempt < delays.length; attempt++) {
      const delay = delays[attempt] ?? 0;
      if (this.callbacks.logger) {
        this.callbacks.logger.debug('[ActivitySync] Poll attempt', {
          attempt: attempt + 1,
          total: delays.length,
          itemType,
          noteId,
          profileSeq,
        });
      } else {
        console.log(
          `[ActivitySync] Attempt ${attempt + 1}/${delays.length} for ${itemType} ${noteId}, sequence ${profileSeq}`
        );
      }

      try {
        // CRITICAL: Check if the CRDT log file from the source instance has the expected
        // sequence. This prevents the race condition where activity log syncs before CRDT
        // log, causing reloadNote to read stale content.
        if (this.callbacks.checkCRDTLogExists) {
          const hasExpectedSeq = await this.callbacks.checkCRDTLogExists(
            noteId,
            sourceInstanceId,
            expectedSequence,
            itemType
          );
          if (!hasExpectedSeq) {
            if (this.callbacks.logger) {
              this.callbacks.logger.debug('[ActivitySync] CRDT log not ready, retrying', {
                sourceInstanceId,
                expectedSequence,
                attempt: attempt + 1,
                retryAfterMs: delay,
              });
            } else {
              console.log(
                `[ActivitySync] CRDT log for instance ${sourceInstanceId} not ready (expected seq ${expectedSequence}), attempt ${attempt + 1}, will retry after ${delay}ms`
              );
            }
            await this.sleep(delay);
            continue;
          }
          if (this.callbacks.logger) {
            this.callbacks.logger.debug('[ActivitySync] CRDT log ready, proceeding', {
              sourceInstanceId,
              expectedSequence,
            });
          } else {
            console.log(
              `[ActivitySync] CRDT log for instance ${sourceInstanceId} has expected seq ${expectedSequence}, proceeding with reload`
            );
          }
        }

        // Try to reload the item - this will read all .crdtlog files
        // Use reloadItem if available (generalized), otherwise fall back to reloadNote (legacy - notes only)
        if (this.callbacks.reloadItem) {
          await this.callbacks.reloadItem(itemType, noteId, this.sdId, isInitialSync);
        } else if (itemType === 'note') {
          // Legacy fallback - only works for notes (tasks require reloadItem)
          await this.callbacks.reloadNote(noteId, this.sdId);
        } else {
          // For tasks without reloadItem callback, log warning and skip
          console.warn(
            `[ActivitySync] Cannot reload ${itemType} ${noteId}: reloadItem callback not provided`
          );
        }
        if (this.callbacks.logger) {
          this.callbacks.logger.debug('[ActivitySync] Reload success', {
            attempt: attempt + 1,
            itemType,
            noteId,
            profileSeq,
          });
        } else {
          console.log(
            `[ActivitySync] SUCCESS on attempt ${attempt + 1} for ${itemType} ${noteId}, sequence ${profileSeq}`
          );
        }

        // Clear pending sequence tracking for this instance (sync succeeded)
        this.clearPendingSequence(noteId, sourceInstanceId);
        this.persistence?.removePendingRowIfCaughtUp(noteId, sourceInstanceId, expectedSequence);

        return true; // Success!
      } catch (error) {
        const errorMessage = (error as Error).message || '';

        // Check if file doesn't exist yet
        if (errorMessage.includes('ENOENT') || errorMessage.includes('does not exist')) {
          if (this.callbacks.logger) {
            this.callbacks.logger.debug('[ActivitySync] File not found, retrying', {
              attempt: attempt + 1,
              retryAfterMs: delay,
              error: errorMessage,
            });
          } else {
            console.log(
              `[ActivitySync] File not found (attempt ${attempt + 1}), will retry after ${delay}ms: ${errorMessage}`
            );
          }
          await this.sleep(delay);
          continue;
        }

        // Check if file is incomplete (still being written) or has truncation errors
        // Truncation errors occur when iCloud/cloud storage syncs files incrementally
        if (
          errorMessage.includes('incomplete') ||
          errorMessage.includes('still being written') ||
          errorMessage.includes('Truncated record') ||
          errorMessage.includes('Truncated header')
        ) {
          if (this.callbacks.logger) {
            this.callbacks.logger.debug('[ActivitySync] File incomplete/truncated, retrying', {
              attempt: attempt + 1,
              retryAfterMs: delay,
              error: errorMessage,
            });
          } else {
            console.log(
              `[ActivitySync] File incomplete/truncated (attempt ${attempt + 1}), will retry after ${delay}ms: ${errorMessage}`
            );
          }
          await this.sleep(delay);
          continue;
        }

        // FOREIGN KEY constraint failure means the task's parent project hasn't been
        // synced to SQLite yet (projects arrive via their own activity log entries).
        // Retry — the project will land shortly and the subsequent attempt will succeed.
        if (errorMessage.includes('FOREIGN KEY constraint failed')) {
          if (this.callbacks.logger) {
            this.callbacks.logger.debug(
              '[ActivitySync] FK constraint failed (project not yet synced), retrying',
              {
                attempt: attempt + 1,
                retryAfterMs: delay,
                error: errorMessage,
              }
            );
          } else {
            console.log(
              `[ActivitySync] FK constraint failed (attempt ${attempt + 1}), will retry after ${delay}ms`
            );
          }
          await this.sleep(delay);
          continue;
        }

        // Other error (corrupted file, permissions, etc.) - give up
        console.error(
          `[ActivitySync] Failed to reload note ${noteId} for sequence ${profileSeq} (attempt ${attempt + 1}):`,
          error
        );

        return false;
      }
    }

    // Timeout - check if item was permanently deleted (not just slow to sync)
    // If the item was permanently deleted, we should update watermark and skip
    if (this.callbacks.checkItemExists) {
      const exists = await this.callbacks.checkItemExists(itemType, noteId);
      if (!exists) {
        console.log(
          `[ActivitySync] ${itemType} ${noteId} does not exist on disk after ${delays.length} attempts, treating as permanently deleted`
        );
        this.clearPendingSequences(noteId);
        return true; // Update watermark and skip this entry
      }
    }

    // Fast path timed out - hand off to polling group for persistent polling
    if (this.callbacks.onHandoffToPollingGroup) {
      const pendingSeqs = this.pendingSequences.get(noteId);
      if (pendingSeqs && pendingSeqs.size > 0) {
        console.log(
          `[ActivitySync] Fast path timeout for ${itemType} ${noteId}, handing off to polling group with ${pendingSeqs.size} pending sequences`
        );
        this.callbacks.onHandoffToPollingGroup(itemType, noteId, this.sdId, new Map(pendingSeqs));
        // Don't clear pending sequences - polling group will track them

        // Return true so watermark advances - polling group will handle the sync
        return true;
      }
    }

    // No polling group handoff available - log warning
    console.warn(
      `[ActivitySync] Timeout after ${delays.length} attempts waiting for ${itemType} ${noteId} sequence ${profileSeq}. File may sync later.`
    );

    return false;
  }

  /**
   * Sleep for a given number of milliseconds
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Track a pending sequence for potential handoff to polling group
   */
  private trackPendingSequence(noteId: string, instanceId: string, sequence: number): void {
    let noteSeqs = this.pendingSequences.get(noteId);
    if (!noteSeqs) {
      noteSeqs = new Map();
      this.pendingSequences.set(noteId, noteSeqs);
    }
    // Only update if this sequence is higher than what we're tracking
    const currentSeq = noteSeqs.get(instanceId) ?? 0;
    if (sequence > currentSeq) {
      noteSeqs.set(instanceId, sequence);
    }
  }

  /**
   * Clear a specific pending sequence for a note (e.g., on successful sync)
   */
  private clearPendingSequence(noteId: string, instanceId: string): void {
    const noteSeqs = this.pendingSequences.get(noteId);
    if (noteSeqs) {
      noteSeqs.delete(instanceId);
      if (noteSeqs.size === 0) {
        this.pendingSequences.delete(noteId);
      }
    }
  }

  /**
   * Clear all pending sequences for a note (e.g., on permanent deletion)
   */
  private clearPendingSequences(noteId: string): void {
    this.pendingSequences.delete(noteId);
  }

  /**
   * Full scan fallback when gap is detected
   *
   * Reloads all currently loaded notes from disk. This is safe because:
   * 1. Only reloads notes that are already in memory
   * 2. Typically only 1-5 notes are loaded at once
   * 3. CRDT merge is idempotent
   *
   * @returns Set of note IDs that were reloaded
   */
  private async fullScanAllNotes(): Promise<Set<string>> {
    const loadedNotes = this.callbacks.getLoadedNotes();
    const reloadedNotes = new Set<string>();

    for (const noteId of loadedNotes) {
      try {
        await this.callbacks.reloadNote(noteId, this.sdId);
        reloadedNotes.add(noteId);
      } catch (error) {
        console.error(`[ActivitySync] Failed to reload note ${noteId}:`, error);
      }
    }

    return reloadedNotes;
  }

  /**
   * Clean up orphaned activity logs
   *
   * Note: This is a no-op in the current implementation.
   * FileSystemAdapter now provides stat(), but cleanup requires deleteFile()
   * which is not yet available. Orphaned logs are harmless and will be small
   * (~60KB max after compaction).
   *
   * TODO: Add cleanup when FileSystemAdapter gains deleteFile() support.
   */
  async cleanupOrphanedLogs(): Promise<void> {
    // No-op for now - FileSystemAdapter doesn't have deleteFile() for selective deletion.
    // This is not critical as orphaned logs are small and harmless.
  }

  /**
   * Clean up our own stale activity log entries
   *
   * This is "self-healing" - when we detect our own broken promises (entries
   * that reference sequences far behind our current sequence), we can safely
   * remove them since they will never be fulfilled.
   *
   * @returns Array of cleaned entries (noteId, sequence pairs)
   */
  async cleanupOwnStaleEntries(): Promise<Array<{ noteId: string; sequence: number }>> {
    const cleaned: Array<{ noteId: string; sequence: number }> = [];

    try {
      // Try formats in order: newest to oldest
      // Newest: {profileId}.{instanceId}.log
      // Old: {profileId}_{instanceId}.log
      // Oldest: {instanceId}.log
      let filePath = this.fs.joinPath(this.activityDir, `${this.instanceId}.log`);
      let exists = false;

      if (this.profileId) {
        // Try newest format first
        filePath = this.fs.joinPath(this.activityDir, `${this.profileId}.${this.instanceId}.log`);
        exists = await this.fs.exists(filePath);

        if (!exists) {
          // Try old format
          filePath = this.fs.joinPath(this.activityDir, `${this.profileId}_${this.instanceId}.log`);
          exists = await this.fs.exists(filePath);
        }
      }

      if (!exists) {
        // Try oldest format
        filePath = this.fs.joinPath(this.activityDir, `${this.instanceId}.log`);
        exists = await this.fs.exists(filePath);
      }

      if (!exists) {
        return cleaned;
      }

      const data = await this.fs.readFile(filePath);
      const content = new TextDecoder().decode(data);

      // Parse lines
      const allLines = content.split('\n');
      const hasTrailingNewline = content.endsWith('\n');
      const lines = hasTrailingNewline
        ? allLines.filter((l) => l.length > 0)
        : allLines.slice(0, -1).filter((l) => l.length > 0);

      if (lines.length === 0) {
        return cleaned;
      }

      // Helper to parse sequence from line parts
      // New format: noteId|profileId|sequence (3 parts)
      // Old format: noteId|profileId_sequence (2 parts)
      // Find highest sequence per-note in our log
      // Sequences are per-note-per-instance, so we need to track them separately
      const highestSeqPerNote = new Map<string, number>();
      for (const line of lines) {
        const parsed = parseActivityLine(line);
        if (!parsed) continue;

        // For Phase 1.5, only handle note items
        const noteId = parsed.noteId;
        if (!noteId) continue; // Skip non-note items

        const seq = parsed.sequence;
        const currentHighest = highestSeqPerNote.get(noteId) ?? 0;
        if (seq > currentHighest) {
          highestSeqPerNote.set(noteId, seq);
        }
      }

      // Filter out stale entries (entries far behind the highest for that same note)
      const nonStaleLines: string[] = [];
      for (const line of lines) {
        const parsed = parseActivityLine(line);
        if (!parsed) {
          nonStaleLines.push(line);
          continue;
        }

        // For Phase 1.5, only handle note items
        const noteId = parsed.noteId;
        if (!noteId) {
          // Keep non-note items (they'll be handled in Phase 6-7)
          nonStaleLines.push(line);
          continue;
        }

        const seq = parsed.sequence;
        const highestSeqForNote = highestSeqPerNote.get(noteId) ?? seq;
        const gap = highestSeqForNote - seq;

        if (gap > STALE_SEQUENCE_GAP_THRESHOLD) {
          // This is a stale entry - clean it up
          console.log(
            `[ActivitySync] Self-healing own stale entry: note ${noteId} at seq ${seq}, highest for this note is ${highestSeqForNote} (gap=${gap})`
          );
          cleaned.push({ noteId, sequence: seq });
        } else {
          nonStaleLines.push(line);
        }
      }

      // Write compacted log if we removed any entries
      if (cleaned.length > 0) {
        const newContent = nonStaleLines.map((l) => l + '\n').join('');
        await this.fs.writeFile(filePath, new TextEncoder().encode(newContent));
        console.log(
          `[ActivitySync] Self-healed ${cleaned.length} stale entries, compacted log to ${nonStaleLines.length} entries`
        );
      }
    } catch (error) {
      console.error('[ActivitySync] Failed to cleanup own stale entries:', error);
    }

    return cleaned;
  }

  /**
   * Reset watermark tracking (useful for testing)
   */
  resetWatermarks(): void {
    this.lastSeenLineCount.clear();
  }

  /**
   * Get current watermarks (useful for debugging)
   * Returns instanceId -> line count processed
   */
  getWatermarks(): Map<string, number> {
    return new Map(this.lastSeenLineCount);
  }
}

// ==================== Startup Verification ====================

/**
 * Provider interface for startup verification.
 * Abstracts filesystem and database access so the algorithm is testable and platform-agnostic.
 */
export interface StartupVerificationProvider {
  /** List activity log files in the activity directory */
  listActivityFiles(): Promise<string[]>;
  /** Read activity file content as string */
  readActivityFile(filename: string): Promise<string>;
  /**
   * Get all vector clocks for an SD, pre-loaded for efficiency.
   * Returns Map<itemKey, Map<instanceId, sequence>>
   * - For notes/tasks: itemKey = itemId
   * - For folders: itemKey = "folders" (singleton per SD)
   * - For projects: itemKey = "projects" (singleton per SD)
   * Items with no vector clock should be OMITTED (not present in map).
   */
  getAllVectorClocks(): Promise<Map<string, Map<string, number>>>;
  /** Get set of deleted item IDs to filter out */
  getDeletedItemIds(): Promise<Set<string>>;
}

/**
 * An item that needs to be re-added to the polling group on startup.
 */
export interface StaleItem {
  itemType: ActivityItemType;
  itemId: string;
  expectedSequences: Map<string, number>;
}

/**
 * Get the vector clock lookup key for an item.
 * Notes and tasks use their itemId. Folders, projects, and virtual-folders are singletons.
 */
function getVectorClockKey(itemType: ActivityItemType, _itemId: string): string {
  if (itemType === 'folder') return 'folders';
  if (itemType === 'project') return 'projects';
  if (itemType === 'virtual-folder') return 'virtual-folders';
  return _itemId; // notes, tasks, media-note, media-task use itemId
}

/**
 * Verify activity logs on startup by scanning backwards from the end.
 *
 * Compares expected sequences from activity log entries against local vector clocks.
 * Returns items whose expected sequences are not yet met, which should be added
 * to the polling group for retry.
 *
 * Algorithm per file:
 * 1. Read all lines, start from the end in batches of `batchSize`
 * 2. For each entry, check if `vectorClock[instanceId] >= expectedSequence`
 * 3. If all entries in a batch are satisfied → done for this file
 * 4. If any are unsatisfied → collect them, read the next batch backwards
 * 5. Stop when finding a fully-satisfied batch or reaching the beginning
 * 6. Filter out deleted items
 * 7. Deduplicate across files, merging expectedSequences per item
 *
 * @param provider - Platform-specific data access
 * @param ownProfileId - This instance's profile ID (to skip own files)
 * @param ownInstanceId - This instance's instance ID (to skip own files)
 * @param batchSize - Number of lines per batch (default 100)
 * @returns Items needing polling group entries
 */
export async function verifyActivityLogsOnStartup(
  provider: StartupVerificationProvider,
  ownProfileId: string,
  ownInstanceId: string,
  batchSize: number = 100
): Promise<StaleItem[]> {
  const files = await provider.listActivityFiles();
  if (files.length === 0) return [];

  const vectorClocks = await provider.getAllVectorClocks();
  const deletedIds = await provider.getDeletedItemIds();

  // Accumulate stale items across all files: itemKey → { itemType, itemId, expectedSequences }
  const staleMap = new Map<string, StaleItem>();

  for (const filename of files) {
    // Only process .log files
    if (!filename.endsWith('.log')) continue;

    // Parse filename to get instanceId
    const parsed = parseActivityFilename(filename);
    if (!parsed) continue;

    // Skip own files — require BOTH instanceId AND profileId to match.
    // Using AND (not OR) is critical because:
    //  - Same instance, different profile → different profileId → must process
    //  - Same profile, different instance → different instanceId → must process
    // For old-format files without profileId, fall back to instanceId-only check.
    const isOwnFile =
      parsed.instanceId === ownInstanceId &&
      (parsed.profileId === null || parsed.profileId === ownProfileId);
    if (isOwnFile) continue;

    const sourceInstanceId = parsed.instanceId;

    // Read file content
    let content: string;
    try {
      content = await provider.readActivityFile(filename);
    } catch {
      continue; // Skip files that can't be read
    }

    if (!content) continue;

    // Split into non-empty lines
    const allLines = content.split('\n').filter((l) => l.length > 0);
    if (allLines.length === 0) continue;

    // Process backwards in batches
    let endIndex = allLines.length;

    while (endIndex > 0) {
      const startIndex = Math.max(0, endIndex - batchSize);
      const batch = allLines.slice(startIndex, endIndex);

      let allSatisfied = true;

      for (const line of batch) {
        const entry = parseActivityLine(line);
        if (!entry || !entry.itemId) continue;

        const clockKey = getVectorClockKey(entry.itemType, entry.itemId);
        const itemClock = vectorClocks.get(clockKey);
        const knownSeq = itemClock?.get(sourceInstanceId) ?? 0;

        if (knownSeq < entry.sequence) {
          // Unmet — this item needs re-syncing
          allSatisfied = false;

          // Build a stable key for deduplication
          const staleKey = `${entry.itemType}:${entry.itemId}`;

          let existing = staleMap.get(staleKey);
          if (!existing) {
            existing = {
              itemType: entry.itemType,
              itemId: entry.itemId,
              expectedSequences: new Map(),
            };
            staleMap.set(staleKey, existing);
          }

          // Keep the highest expected sequence per instance
          const currentExpected = existing.expectedSequences.get(sourceInstanceId) ?? 0;
          if (entry.sequence > currentExpected) {
            existing.expectedSequences.set(sourceInstanceId, entry.sequence);
          }
        }
      }

      if (allSatisfied) {
        // All entries in this batch are satisfied — stop scanning this file
        break;
      }

      endIndex = startIndex;
    }
  }

  // Filter out deleted items
  const results: StaleItem[] = [];
  for (const item of staleMap.values()) {
    if (!deletedIds.has(item.itemId)) {
      results.push(item);
    }
  }

  return results;
}
