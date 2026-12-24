/**
 * Deletion Sync
 *
 * Synchronizes permanent deletions across multiple instances by reading other
 * instances' deletion logs and triggering local permanent deletes.
 *
 * New log format (Phase 2): itemtype|itemid|timestamp|vectorclock
 * Old log format (deprecated): {noteId}|{timestamp}
 */

import type { FileSystemAdapter } from './types.js';
import {
  deserializeVectorClock,
  isNewerOrConcurrent,
  type VectorClock,
} from '../utils/vector-clock.js';

/** Parsed deletion log filename information */
interface ParsedDeletionFilename {
  /** Full filename including .log extension */
  filename: string;
  /** Profile ID (null for old format files without profile) */
  profileId: string | null;
  /** Instance ID extracted from filename */
  instanceId: string;
}

/** Parsed deletion log entry */
interface ParsedDeletionEntry {
  /** Item type ('note' for old format, specific type for new format) */
  itemType: string;
  /** Item ID */
  itemId: string;
  /** Timestamp (ms) */
  timestamp: number;
  /** Vector clock (null for old format) */
  vectorClock: VectorClock | null;
}

/**
 * Parse a deletion log line to extract item info and vector clock.
 *
 * Supports three formats:
 * - New (Phase 2): itemtype|itemid|timestamp|vectorclock (pipe-delimited)
 * - Old desktop (deprecated): noteId|timestamp (pipe-delimited)
 * - Legacy iOS: JSONL format {"itemType":"...","itemId":"...","timestamp":...,"vectorClock":{...}}
 *
 * @param line - The deletion log line to parse
 * @returns Parsed entry, or null if line is malformed
 */
function parseDeletionLine(line: string): ParsedDeletionEntry | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Check if this is JSONL format (legacy iOS format)
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        itemType?: string;
        itemId?: string;
        timestamp?: number;
        vectorClock?: Record<string, number>;
      };
      if (parsed.itemType && parsed.itemId && typeof parsed.timestamp === 'number') {
        return {
          itemType: parsed.itemType,
          itemId: parsed.itemId,
          timestamp: parsed.timestamp,
          vectorClock: parsed.vectorClock || null,
        };
      }
    } catch {
      // Not valid JSON, try pipe-delimited
    }
  }

  // Try pipe-delimited formats
  const parts = trimmed.split('|');
  if (parts.length < 2) return null;

  // Detect format by checking if we have 4 parts (new format)
  if (parts.length === 4) {
    // New format: itemtype|itemid|timestamp|vectorclock
    const itemType = parts[0];
    const itemId = parts[1];
    const timestampStr = parts[2];
    const vcJson = parts[3];

    if (!itemType || !itemId || !timestampStr || !vcJson) return null;

    const timestamp = parseInt(timestampStr, 10);
    if (isNaN(timestamp)) return null;

    const vectorClock = deserializeVectorClock(vcJson);

    return {
      itemType,
      itemId,
      timestamp,
      vectorClock,
    };
  } else if (parts.length === 2) {
    // Old format: noteId|timestamp
    const noteId = parts[0];
    const timestampStr = parts[1];

    if (!noteId || !timestampStr) return null;

    const timestamp = parseInt(timestampStr, 10);
    if (isNaN(timestamp)) return null;

    return {
      itemType: 'note', // Old format is always notes
      itemId: noteId,
      timestamp,
      vectorClock: null, // No vector clock in old format
    };
  }

  return null;
}

/**
 * Parse deletion log filename to extract profile and instance IDs.
 *
 * Supports multiple formats:
 * - Newest: `{profileId}.{instanceId}.log` (dot delimiter, standard)
 * - New: `{profileId}_{instanceId}.log` (underscore delimiter)
 * - Old: `{instanceId}.log`
 * - Legacy iOS: `{profileId}.{instanceId}.deletions` (JSONL format)
 */
function parseDeletionFilename(filename: string): ParsedDeletionFilename | null {
  // Accept both .log and .deletions (legacy iOS) extensions
  let baseName: string;
  if (filename.endsWith('.log')) {
    baseName = filename.slice(0, -4); // Remove .log
  } else if (filename.endsWith('.deletions')) {
    baseName = filename.slice(0, -10); // Remove .deletions
  } else {
    return null;
  }

  // Try newest format first: {profileId}.{instanceId}.log
  const dotIndex = baseName.indexOf('.');
  if (dotIndex !== -1) {
    const firstPart = baseName.slice(0, dotIndex);
    const secondPart = baseName.slice(dotIndex + 1);

    // Check if both parts look like valid IDs (22/26 chars compact, or 36 chars full EntityId) and no more dots
    // 22 = legacy Base64, 26 = new Base32, 36 = full EntityId
    const isValidIdLength = (s: string) => s.length === 22 || s.length === 26 || s.length === 36;

    if (isValidIdLength(firstPart) && isValidIdLength(secondPart) && !secondPart.includes('.')) {
      // Newest format: {profileId}.{instanceId}.log
      return {
        filename,
        profileId: firstPart,
        instanceId: secondPart,
      };
    }
  }

  // Try new format with underscore: {profileId}_{instanceId}.log
  const underscoreIndex = baseName.indexOf('_');
  if (underscoreIndex !== -1) {
    const firstPart = baseName.slice(0, underscoreIndex);
    const secondPart = baseName.slice(underscoreIndex + 1);

    // Check if both parts look like valid IDs (22/26 chars compact, or 36 chars full EntityId)
    // 22 = legacy Base64, 26 = new Base32, 36 = full EntityId
    const isValidIdLength = (s: string) => s.length === 22 || s.length === 26 || s.length === 36;

    if (isValidIdLength(firstPart) && isValidIdLength(secondPart) && !secondPart.includes('_')) {
      // New format: {profileId}_{instanceId}.log
      return {
        filename,
        profileId: firstPart,
        instanceId: secondPart,
      };
    }
  }

  // Old format: {instanceId}.log
  return {
    filename,
    profileId: null,
    instanceId: baseName,
  };
}

export interface DeletionSyncCallbacks {
  /**
   * Permanently delete an item from the local database and CRDT manager.
   * This should NOT re-log the deletion (to avoid infinite loops).
   * Returns true if the item existed and was deleted, false if already gone.
   *
   * @param itemType - The type of item ('note', 'task', 'folder', 'project')
   * @param itemId - The item ID
   */
  processRemoteDeletion: (itemType: string, itemId: string) => Promise<boolean>;

  /**
   * Check if an item exists (hasn't been permanently deleted locally)
   *
   * @param itemType - The type of item ('note', 'task', 'folder', 'project')
   * @param itemId - The item ID
   */
  checkItemExists?: (itemType: string, itemId: string) => Promise<boolean>;

  /**
   * Get the current vector clock for an item (for resurrection detection).
   * Returns null if the item doesn't exist or doesn't have a vector clock yet.
   *
   * @param itemType - The type of item ('note', 'task', 'folder', 'project')
   * @param itemId - The item ID
   */
  getItemVectorClock?: (itemType: string, itemId: string) => Promise<VectorClock | null>;
}

export class DeletionSync {
  // Track which deletion entries we've already processed
  // Key: instanceId, Value: set of noteIds already processed from that instance
  private processedDeletions = new Map<string, Set<string>>();

  // Profile ID for this instance (used for new format files)
  private profileId: string | null = null;

  // Stat-size optimization: cache last-seen file sizes to avoid re-reading unchanged files.
  // Deletion logs are append-only, so unchanged byte count means no new entries.
  // Key: filename (not full path), Value: last observed byte count
  private lastSeenFileSize = new Map<string, number>();

  constructor(
    private fs: FileSystemAdapter,
    private instanceId: string,
    private deletionDir: string,
    private callbacks: DeletionSyncCallbacks
  ) {}

  /**
   * Set the profile ID for this instance.
   * Used to identify our own log files in the new format.
   */
  setProfileId(profileId: string): void {
    this.profileId = profileId;
  }

  /**
   * Get the legacy deletion directory path (deletion/ instead of deleted/)
   * Used for backward compatibility with old iOS format
   */
  private getLegacyDeletionDir(): string {
    // Replace 'deleted' with 'deletion' in the path
    if (this.deletionDir.endsWith('/deleted')) {
      return this.deletionDir.slice(0, -7) + 'deletion';
    } else if (this.deletionDir.endsWith('/deleted/')) {
      return this.deletionDir.slice(0, -8) + 'deletion/';
    }
    // If the path doesn't end with 'deleted', try appending sibling path
    const parts = this.deletionDir.split('/');
    if (parts.length > 1) {
      parts[parts.length - 1] = 'deletion';
      return parts.join('/');
    }
    return this.deletionDir.replace('/deleted', '/deletion');
  }

  /**
   * Sync deletions from other instances' deletion logs
   *
   * Checks both the standard directory (deleted/) and legacy directory (deletion/)
   * for backward compatibility with old iOS format.
   *
   * Returns a set of note IDs that were deleted during this sync.
   */
  async syncFromOtherInstances(): Promise<Set<string>> {
    const deletedNotes = new Set<string>();

    // Check both standard and legacy directories
    const directories = [this.deletionDir, this.getLegacyDeletionDir()];

    for (const dir of directories) {
      const dirDeletedNotes = await this.syncFromDirectory(dir);
      for (const noteId of dirDeletedNotes) {
        deletedNotes.add(noteId);
      }
    }

    return deletedNotes;
  }

  /**
   * Sync deletions from a specific directory
   */
  private async syncFromDirectory(directory: string): Promise<Set<string>> {
    const deletedNotes = new Set<string>();

    try {
      const files = await this.fs.listFiles(directory);

      for (const file of files) {
        const parsed = parseDeletionFilename(file);
        if (!parsed) continue;

        // Skip our own log file - check both instance ID and profile ID
        const isOwnFile =
          parsed.instanceId === this.instanceId ||
          (parsed.profileId !== null && parsed.profileId === this.profileId);
        if (isOwnFile) continue;

        const otherInstanceId = parsed.instanceId;

        const filePath = this.fs.joinPath(directory, file);

        try {
          // Optimization: stat the file first and skip reading if size hasn't changed.
          // Deletion logs are append-only, so unchanged size means no new entries.
          if (this.fs.stat) {
            const stats = await this.fs.stat(filePath);
            const cachedSize = this.lastSeenFileSize.get(file);
            if (cachedSize !== undefined && stats.size === cachedSize) {
              continue; // No new data — skip the read entirely
            }
          }

          const data = await this.fs.readFile(filePath);

          // Cache file size after reading so next call can skip if unchanged
          this.lastSeenFileSize.set(file, data.byteLength);

          const content = new TextDecoder().decode(data);

          // IMPORTANT: Handle partial sync - ignore lines without trailing \n
          const allLines = content.split('\n');
          const hasTrailingNewline = content.endsWith('\n');
          const lines = hasTrailingNewline
            ? allLines.filter((l) => l.length > 0)
            : allLines.slice(0, -1).filter((l) => l.length > 0);

          if (lines.length === 0) continue;

          // Get or create the processed set for this instance
          let processed = this.processedDeletions.get(otherInstanceId);
          if (!processed) {
            processed = new Set<string>();
            this.processedDeletions.set(otherInstanceId, processed);
          }

          // Process new deletion entries
          for (const line of lines) {
            const parsed = parseDeletionLine(line);
            if (!parsed) continue; // Invalid line

            const { itemType, itemId, timestamp, vectorClock } = parsed;

            // Skip if we've already processed this deletion
            const trackingKey = `${itemType}:${itemId}`;
            if (processed.has(trackingKey)) continue;

            // Resurrection detection: Check if the item was recreated after deletion
            if (vectorClock && this.callbacks.getItemVectorClock) {
              try {
                const currentVc = await this.callbacks.getItemVectorClock(itemType, itemId);
                if (currentVc) {
                  // Item exists locally with a vector clock - check if it's a resurrection
                  if (isNewerOrConcurrent(currentVc, vectorClock)) {
                    // Current item is newer than or concurrent with the deletion
                    // This means it was recreated after deletion (e.g., via cross-SD move)
                    console.log(
                      `[DeletionSync] Resurrection detected: ${itemType} ${itemId} ` +
                        `(deletion VC: ${JSON.stringify(vectorClock)}, ` +
                        `current VC: ${JSON.stringify(currentVc)})`
                    );
                    processed.add(trackingKey);
                    continue; // Don't delete
                  }
                }
              } catch (error) {
                console.error(
                  `[DeletionSync] Failed to get vector clock for ${itemType} ${itemId}:`,
                  error
                );
              }
            }

            // Check if item still exists locally
            if (this.callbacks.checkItemExists) {
              const exists = await this.callbacks.checkItemExists(itemType, itemId);
              if (!exists) {
                // Item already deleted locally, just mark as processed
                processed.add(trackingKey);
                continue;
              }
            }

            console.log(
              `[DeletionSync] Processing remote deletion: ${itemType} ${itemId} from instance ${otherInstanceId} ` +
                `(timestamp: ${timestamp}${vectorClock ? `, VC: ${JSON.stringify(vectorClock)}` : ''})`
            );

            // Process the deletion
            try {
              const wasDeleted = await this.callbacks.processRemoteDeletion(itemType, itemId);
              if (wasDeleted) {
                deletedNotes.add(itemId);
                console.log(`[DeletionSync] Successfully deleted ${itemType} ${itemId}`);
              }
            } catch (error) {
              console.error(`[DeletionSync] Failed to delete ${itemType} ${itemId}:`, error);
            }

            // Mark as processed regardless of success/failure to avoid retrying
            processed.add(trackingKey);
          }
        } catch (error) {
          // File might have been deleted or is corrupted
          console.error(`[DeletionSync] Failed to read ${file}:`, error);
        }
      }
    } catch (error) {
      // Directory might not exist yet
      if (!String(error).includes('ENOENT')) {
        console.error('[DeletionSync] Failed to sync from other instances:', error);
      }
    }

    return deletedNotes;
  }

  /**
   * Reset processed deletions tracking (useful for testing)
   */
  resetProcessed(): void {
    this.processedDeletions.clear();
  }

  /**
   * Get processed deletions (useful for debugging)
   */
  getProcessedDeletions(): Map<string, Set<string>> {
    return new Map(Array.from(this.processedDeletions.entries()).map(([k, v]) => [k, new Set(v)]));
  }
}
