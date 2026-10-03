/**
 * Activity Logger
 *
 * Tracks editing activity for cross-instance synchronization.
 * Each instance maintains its own log file to avoid multi-writer conflicts.
 *
 * Format: itemtype|itemid|sequenceno
 * - itemtype: 'note' | 'task' | 'folder' | 'project' | 'virtual-folder' | 'media-note' | 'media-task'
 * - itemid: EntityId for notes/tasks, '0' for singletons (folder/project/virtual-folder), '{itemid}' for media
 * - sequenceno: Sequence number for this item type
 *
 * Compaction: When the log reaches COMPACTION_THRESHOLD entries (default 100,000),
 * it is automatically compacted by deduplicating entries and keeping the most recent
 * 10,000 unique items. See Storage Implementation Tenets for the algorithm.
 */

import type { FileSystemAdapter } from './types.js';

/**
 * Item types that can be tracked in activity log
 */
export type ItemType =
  | 'note'
  | 'task'
  | 'folder'
  | 'project'
  | 'virtual-folder'
  | 'media-note'
  | 'media-task'
  | 'reference';

/** Default compaction threshold: compact when log reaches this many entries */
const DEFAULT_COMPACTION_THRESHOLD = 100_000;

/** Default max entries to retain after compaction */
const DEFAULT_COMPACTION_MAX_ENTRIES = 10_000;

/**
 * Options for ActivityLogger construction
 */
interface ActivityLoggerOptions {
  /** Number of entries before auto-compaction triggers (default: 100,000) */
  compactionThreshold?: number;
  /** Max entries to retain after compaction (default: 10,000) */
  compactionMaxEntries?: number;
}

/**
 * Known item types for format detection during compaction
 */
const KNOWN_ITEM_TYPES = new Set([
  'note',
  'task',
  'folder',
  'project',
  'virtual-folder',
  'media-note',
  'media-task',
  'reference',
]);

/**
 * Compact activity log content using smart deduplication algorithm.
 *
 * This is a pure function that operates on string content, usable from both
 * the desktop ActivityLogger and the iOS JS bridge.
 *
 * Algorithm (from Storage Implementation Tenets):
 * 1. Parse entire log (format: itemtype|itemid|sequenceno)
 * 2. Keep only LAST entry per (itemtype, itemid) pair (deduplication)
 * 3. Sort deduplicated entries by original line number (preserve chronological order)
 * 4. Keep last maxEntries after deduplication
 *
 * @param content - Raw activity log content (newline-separated entries)
 * @param maxEntries - Maximum entries to retain (default: 10,000)
 * @returns Compacted content string, or null if no compaction needed
 */
export function compactActivityLogContent(
  content: string,
  maxEntries: number = DEFAULT_COMPACTION_MAX_ENTRIES
): { compacted: string; lineCount: number } | null {
  const lines = content.split('\n').filter((l) => l.length > 0);

  // If fewer lines than max, no compaction needed
  if (lines.length <= maxEntries) {
    return null;
  }

  // Deduplication: Keep only last occurrence of each (itemtype, itemid) pair
  const items = new Map<string, { lineNo: number; line: string }>();

  for (let lineNo = 0; lineNo < lines.length; lineNo++) {
    const line = lines[lineNo];
    if (!line) continue;
    const parts = line.split('|');

    // Handle both old format (noteId|profileId|seq) and new format (itemtype|itemid|seq)
    let key: string;
    if (parts.length === 3) {
      const possibleItemType = parts[0];
      if (possibleItemType && KNOWN_ITEM_TYPES.has(possibleItemType)) {
        // New format: itemtype|itemid|seq
        key = `${parts[0]}|${parts[1]}`;
      } else {
        // Old format: noteId|profileId|seq → treat as note|noteId
        key = `note|${parts[0]}`;
      }
    } else {
      // Malformed line, skip it
      continue;
    }

    // Keep only the LAST occurrence (overwrite previous)
    items.set(key, { lineNo, line });
  }

  // Convert map to array and sort by original line number (chronological order)
  const deduplicatedEntries = Array.from(items.values());
  deduplicatedEntries.sort((a, b) => a.lineNo - b.lineNo);

  // Keep last maxEntries
  const trimmed = deduplicatedEntries.slice(-maxEntries);

  // Build compacted content
  const compactedLines = trimmed.map((entry) => entry.line);
  const compacted = compactedLines.join('\n') + '\n';

  return { compacted, lineCount: trimmed.length };
}

export class ActivityLogger {
  private activityLogPath: string;
  private profileId = '';
  private instanceId = '';
  private timestamp: number | null = null;
  private lineCount = 0;
  private compacting = false;
  private readonly compactionThreshold: number;
  private readonly compactionMaxEntries: number;

  constructor(
    private fs: FileSystemAdapter,
    private activityDir: string,
    options?: ActivityLoggerOptions
  ) {
    // IDs will be passed via setIds() after construction
    this.activityLogPath = '';
    this.compactionThreshold = options?.compactionThreshold ?? DEFAULT_COMPACTION_THRESHOLD;
    this.compactionMaxEntries = options?.compactionMaxEntries ?? DEFAULT_COMPACTION_MAX_ENTRIES;
  }

  /**
   * Set profile and instance IDs and initialize log path
   *
   * Filename format: {profileId}.{instanceId}.{timestamp}.log
   * Uses '.' as delimiter since profileId can contain '_' (base64url alphabet).
   * The timestamp is when this activity log file was created.
   *
   * Old formats ({instanceId}.log, {profileId}_{instanceId}.log, or
   * {profileId}.{instanceId}.log without timestamp) are still readable
   * for backward compatibility in activity-sync.ts.
   *
   * Note: Call findOrCreateLogFile() after setIds() to actually initialize
   * the log path with proper timestamp handling.
   */
  setIds(profileId: string, instanceId: string): void {
    this.profileId = profileId;
    this.instanceId = instanceId;
    // For backward compatibility, default to non-timestamped format
    // Call findOrCreateLogFile() to use timestamped format
    this.activityLogPath = this.fs.joinPath(this.activityDir, `${profileId}.${instanceId}.log`);
  }

  /**
   * Find existing activity log file or create new one with timestamp.
   *
   * This method:
   * 1. Scans for existing activity log files for this profile/instance
   * 2. If found, uses the most recent one (by timestamp)
   * 3. If not found, creates new file with current timestamp
   * 4. Counts existing lines to initialize lineCount for auto-compaction
   *
   * Call this after setIds() to enable timestamped filenames.
   */
  async findOrCreateLogFile(): Promise<void> {
    const prefix = `${this.profileId}.${this.instanceId}.`;

    try {
      const files = await this.fs.listFiles(this.activityDir);

      // Find all activity log files for this profile/instance
      const matchingFiles: { filename: string; timestamp: number }[] = [];

      for (const file of files) {
        if (!file.endsWith('.log')) continue;

        // Check for timestamped format: {profileId}.{instanceId}.{timestamp}.log
        if (file.startsWith(prefix)) {
          const remainder = file.slice(prefix.length, -4); // Remove prefix and .log
          if (/^\d{13}$/.test(remainder)) {
            matchingFiles.push({
              filename: file,
              timestamp: parseInt(remainder, 10),
            });
          }
        }

        // Also check for non-timestamped format for migration
        const nonTimestamped = `${this.profileId}.${this.instanceId}.log`;
        if (file === nonTimestamped && !matchingFiles.some((f) => f.filename === file)) {
          // Non-timestamped file exists - continue using it for backward compat
          this.activityLogPath = this.fs.joinPath(this.activityDir, file);
          this.timestamp = null;
          await this.rotateIfTorn(0);
          await this.initializeLineCount();
          return;
        }
      }

      if (matchingFiles.length > 0) {
        // Use the most recent timestamped file
        matchingFiles.sort((a, b) => b.timestamp - a.timestamp);
        const [mostRecent] = matchingFiles;
        if (mostRecent) {
          this.activityLogPath = this.fs.joinPath(this.activityDir, mostRecent.filename);
          this.timestamp = mostRecent.timestamp;
          await this.rotateIfTorn(mostRecent.timestamp);
        }
      } else {
        // Create new file with current timestamp
        this.timestamp = Date.now();
        const filename = `${this.profileId}.${this.instanceId}.${this.timestamp}.log`;
        this.activityLogPath = this.fs.joinPath(this.activityDir, filename);
      }
    } catch {
      // Directory might not exist yet, create new file with timestamp
      this.timestamp = Date.now();
      const filename = `${this.profileId}.${this.instanceId}.${this.timestamp}.log`;
      this.activityLogPath = this.fs.joinPath(this.activityDir, filename);
    }

    await this.initializeLineCount();
  }

  /**
   * If the current activity file ends mid-line (crash during append), switch to a new
   * timestamped file instead of appending to it. Otherwise the next append joins onto the
   * partial line (`note|abc|1note|def|2`) and readers lose both entries.
   *
   * The new file's timestamp is strictly greater than the torn file's, so it sorts as the
   * newest. The torn file is left untouched (single-writer: we never rewrite it).
   */
  private async rotateIfTorn(currentTimestamp: number): Promise<void> {
    let data: Uint8Array;
    try {
      data = await this.fs.readFile(this.activityLogPath);
    } catch {
      return; // File doesn't exist yet, nothing to be torn
    }
    if (data.length === 0 || data[data.length - 1] === 0x0a) return;

    this.timestamp = Math.max(Date.now(), currentTimestamp + 1);
    this.activityLogPath = this.fs.joinPath(
      this.activityDir,
      `${this.profileId}.${this.instanceId}.${this.timestamp}.log`
    );
  }

  /**
   * Count existing lines in the current log file to initialize lineCount.
   * This ensures auto-compaction works correctly even if the app restarts
   * with an existing log file.
   */
  private async initializeLineCount(): Promise<void> {
    try {
      const data = await this.fs.readFile(this.activityLogPath);
      const content = new TextDecoder().decode(data);
      if (content.length === 0) {
        this.lineCount = 0;
      } else {
        this.lineCount = content.split('\n').filter((l) => l.length > 0).length;
      }
    } catch {
      // File doesn't exist yet, that's fine
      this.lineCount = 0;
    }
  }

  /**
   * Get the timestamp of the current log file (null if using non-timestamped format)
   */
  getTimestamp(): number | null {
    return this.timestamp;
  }

  /**
   * Get the current line count (for testing and diagnostics)
   */
  getLineCount(): number {
    return this.lineCount;
  }

  /**
   * @deprecated Use setIds() instead
   */
  setInstanceId(instanceId: string): void {
    // Legacy support - uses instanceId as both profile and instance
    this.setIds(instanceId, instanceId);
  }

  /**
   * Initialize activity logger (ensure directory exists)
   */
  async initialize(): Promise<void> {
    await this.fs.mkdir(this.activityDir);
  }

  /**
   * Record activity for any item type
   *
   * Always appends a new line for each update to ensure other instances
   * see all intermediate sequence numbers during incremental sync.
   *
   * Format: itemtype|itemid|sequenceno
   * - For notes/tasks: itemtype='note'|'task', itemid=EntityId
   * - For singletons: itemtype='folder'|'project', itemid='0'
   * - For media: itemtype='media-note'|'media-task', itemid=parentItemId
   *
   * Auto-compaction: When lineCount reaches compactionThreshold (default 100,000),
   * compact() is called automatically.
   */
  async recordActivity(itemType: ItemType, itemId: string, sequenceNumber: number): Promise<void> {
    const line = `${itemType}|${itemId}|${sequenceNumber}`;

    // Always append (per ADR format-design.md Write Behavior).
    // Replace-last-line was considered but rejected: append-only avoids
    // read-modify-write complexity, and compaction handles log growth.
    await this.appendLine(line);
  }

  /**
   * Record media activity with attachment ID per ADR supplemental.md
   *
   * Format: media-note|{noteId}|{attachmentId} or media-task|{taskId}|{attachmentId}
   * The third field is the attachment ID (string), not a sequence number.
   */
  async recordMediaActivity(
    itemType: 'media-note' | 'media-task',
    itemId: string,
    attachmentId: string
  ): Promise<void> {
    const line = `${itemType}|${itemId}|${attachmentId}`;
    await this.appendLine(line);
  }

  /**
   * Record note activity
   *
   * @deprecated Use recordActivity('note', noteId, sequenceNumber) instead
   *
   * Legacy method for backward compatibility. New code should use recordActivity().
   *
   * Format: noteId|profileId|sequenceNumber (OLD FORMAT)
   * Uses '|' as delimiter for all fields since profileId can contain '_'.
   *
   * Old formats (with '_' delimiter) are still readable in activity-sync.ts.
   */
  async recordNoteActivity(noteId: string, sequenceNumber: number): Promise<void> {
    const line = `${noteId}|${this.profileId}|${sequenceNumber}`;

    // Always append (per ADR format-design.md Write Behavior).
    // Replace-last-line was considered but rejected: append-only avoids
    // read-modify-write complexity, and compaction handles log growth.
    await this.appendLine(line);
  }

  /**
   * Append a line to the activity log and check for compaction trigger
   */
  private async appendLine(line: string): Promise<void> {
    const newData = new TextEncoder().encode(line + '\n');
    // Use append mode to avoid reading and rewriting the entire file
    await this.fs.appendFile(this.activityLogPath, newData);
    this.lineCount++;

    // Auto-compact when threshold reached
    if (this.lineCount >= this.compactionThreshold && !this.compacting) {
      await this.compact(this.compactionMaxEntries);
    }
  }

  /**
   * Compact activity log using smart deduplication algorithm
   *
   * Algorithm (from Storage Implementation Tenets):
   * 1. Parse entire log (format: itemtype|itemid|sequenceno)
   * 2. Keep only LAST entry per (itemtype, itemid) pair (deduplication)
   * 3. Sort deduplicated entries by original line number (preserve chronological order)
   * 4. Keep last maxEntries after deduplication
   * 5. Write compacted log atomically (temp file + rename)
   *
   * Benefits:
   * - Removes redundant updates to same item
   * - Prevents one frequently-updated item from dominating log
   * - If 50,000 entries but only 3,000 unique items → keeps all 3,000
   * - If 50,000 entries for 15,000 unique items → keeps most recent 10,000
   *
   * Safe to call from any instance because each instance only modifies its own log file.
   */
  async compact(maxEntries = this.compactionMaxEntries): Promise<void> {
    this.compacting = true;
    try {
      const data = await this.fs.readFile(this.activityLogPath);
      const content = new TextDecoder().decode(data);

      const result = compactActivityLogContent(content, maxEntries);
      if (result === null) {
        // No compaction needed, but sync lineCount with actual file
        this.lineCount = content.split('\n').filter((l) => l.length > 0).length;
        return;
      }

      const newData = new TextEncoder().encode(result.compacted);

      // Atomic write: write to temp file, then rename
      const tempPath = `${this.activityLogPath}.compact.tmp`;
      await this.fs.writeFile(tempPath, newData);
      await this.fs.rename(tempPath, this.activityLogPath);

      // Update lineCount to reflect compacted size
      this.lineCount = result.lineCount;
    } catch (error) {
      // File might not exist yet, that's fine
      console.error('[ActivityLogger] Failed to compact:', error);
    } finally {
      this.compacting = false;
    }
  }

  /**
   * Get the path to this instance's activity log
   */
  getLogPath(): string {
    return this.activityLogPath;
  }
}
