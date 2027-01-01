/**
 * Deletion Logger
 *
 * Tracks permanent deletions for cross-instance synchronization.
 * Each instance maintains its own log file to avoid multi-writer conflicts.
 *
 * New log format (Phase 2): itemtype|itemid|timestamp|vectorclock
 * - itemtype: 'note' | 'task' | 'reference' | 'chat-channel' (singleton items like
 *             folder/project/virtual-folder encode deletions in their CRDT and do
 *             not use this log)
 * - itemid: The EntityId of the deleted note or task
 * - timestamp: Unix timestamp (ms) when the deletion occurred
 * - vectorclock: JSON-serialized vector clock (for resurrection detection)
 *
 * Example: note|abc123-def456|1234567890|{"desktop-1":42,"ios-1":17}
 *
 * Old format (deprecated): {noteId}|{timestamp}
 */

import type { FileSystemAdapter } from './types.js';
import { serializeVectorClock, type VectorClock } from '../utils/vector-clock.js';
import type { ActivityItemType } from './activity-sync.js';

/**
 * Item types recorded in the deletion log.
 *
 * Only non-singleton items are logged here. Singleton items (folder, project,
 * virtual-folder) encode deletions inside their CRDT documents and propagate
 * via the activity log — they do NOT write deletion log entries.
 *
 * Expressed as a subset of ActivityItemType, the activity log's single
 * source of truth for item types, rather than a third independent literal
 * union (gh#131 code review Finding - Code Smells / Change Resistance,
 * High), so this list can't silently drift from the activity log's.
 */
export type ItemType = Extract<ActivityItemType, 'note' | 'task' | 'reference' | 'chat-channel'>;

export class DeletionLogger {
  private deletionLogPath: string;

  constructor(
    private fs: FileSystemAdapter,
    private deletionDir: string
  ) {
    // IDs will be passed via setIds() after construction
    this.deletionLogPath = '';
  }

  /**
   * Set profile and instance IDs and initialize log path
   *
   * Filename format: {profileId}.{instanceId}.log
   * Uses '.' as delimiter since profileId can contain '_' (base64url alphabet).
   *
   * Old formats ({instanceId}.log or {profileId}_{instanceId}.log) are still
   * readable for backward compatibility.
   */
  setIds(profileId: string, instanceId: string): void {
    this.deletionLogPath = this.fs.joinPath(this.deletionDir, `${profileId}.${instanceId}.log`);
  }

  /**
   * @deprecated Use setIds() instead
   */
  setInstanceId(instanceId: string): void {
    // Legacy support - uses instanceId as both profile and instance
    this.setIds(instanceId, instanceId);
  }

  /**
   * Initialize deletion logger (ensure directory exists)
   */
  async initialize(): Promise<void> {
    await this.fs.mkdir(this.deletionDir);
  }

  /**
   * Record a permanent deletion (new format with vector clocks)
   *
   * IMPORTANT: This must be called BEFORE deleting the item files from disk.
   * The deletion entry ensures other instances can discover and replicate
   * the deletion even if cloud sync delivers files out of order.
   *
   * Format: itemtype|itemid|timestamp|vectorclock
   *
   * @param itemType - The type of item being deleted ('note' or 'task' only — singleton items
   *   like folder, project, and virtual-folder encode deletions in their CRDT and do not use
   *   this log)
   * @param itemId - The EntityId of the deleted note or task
   * @param timestamp - Unix timestamp (ms) when the deletion occurred
   * @param vectorClock - Vector clock for resurrection detection
   *
   * @example
   * await logger.recordDeletionWithVectorClock(
   *   'note',
   *   'abc123-def456',
   *   Date.now(),
   *   { 'desktop-1': 42, 'ios-1': 17 }
   * );
   */
  async recordDeletionWithVectorClock(
    itemType: ItemType,
    itemId: string,
    timestamp: number,
    vectorClock: VectorClock
  ): Promise<void> {
    const vcJson = serializeVectorClock(vectorClock);
    const line = `${itemType}|${itemId}|${timestamp}|${vcJson}`;
    await this.appendLine(line);
  }

  /**
   * Record a permanent deletion (legacy format)
   *
   * @deprecated Use recordDeletionWithVectorClock() instead for new deletions.
   * This method is kept for backward compatibility only.
   *
   * Format: noteId|timestamp
   */
  async recordDeletion(noteId: string): Promise<void> {
    const timestamp = Date.now();
    const line = `${noteId}|${timestamp}`;
    await this.appendLine(line);
  }

  /**
   * Append a line to the deletion log
   */
  private async appendLine(line: string): Promise<void> {
    const data = new TextEncoder().encode(line + '\n');
    try {
      await this.fs.appendFile(this.deletionLogPath, data);
    } catch {
      // File doesn't exist, create it
      await this.fs.writeFile(this.deletionLogPath, data);
    }
  }

  /**
   * Get the path to this instance's deletion log
   */
  getLogPath(): string {
    return this.deletionLogPath;
  }

  /**
   * Get the deletion directory path
   */
  getDeletionDir(): string {
    return this.deletionDir;
  }
}
