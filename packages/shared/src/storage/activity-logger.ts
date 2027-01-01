/**
 * Activity Logger
 *
 * Tracks editing activity for cross-instance synchronization.
 * Each instance maintains its own log file to avoid multi-writer conflicts.
 *
 * Format: itemtype|itemid|sequenceno
 * - itemtype: 'note' | 'task' | 'folder' | 'project' | 'virtual-folder' | 'media-note' | 'media-task'
 *   | 'media-channel' | 'reference' | 'chat-channel'
 * - itemid: EntityId for notes/tasks, '0' for singletons (folder/project/virtual-folder), '{itemid}' for media
 * - sequenceno: Sequence number for this item type
 *
 * Compaction: When the log reaches COMPACTION_THRESHOLD entries (default 100,000),
 * it is automatically compacted by deduplicating entries and keeping the most recent
 * 10,000 unique items. See Storage Implementation Tenets for the algorithm.
 */

import type { FileSystemAdapter } from './types.js';
import { ACTIVITY_ITEM_TYPES, type ActivityItemType } from './activity-sync.js';

/**
 * Item types that can be tracked in activity log. Re-exports
 * activity-sync.ts's ActivityItemType rather than re-declaring the same
 * union (gh#131 code review Finding - Code Smells / Change Resistance,
 * High: this type and the KNOWN_ITEM_TYPES Set below it were previously two
 * hand-maintained copies of the same list in this file alone).
 */
export type ItemType = ActivityItemType;

/** A dropped-entry record, as persisted to the sidecar file (see getDroppedLogPath()). */
export interface DroppedActivityRecord {
  itemType: ItemType;
  itemId: string;
  sequenceNumber: number;
  instanceId: string;
  profileId: string;
  timestamp: number;
  error: string;
}

/** Max dropped-activity records kept in memory when even the sidecar write fails (gh#92). */
const MAX_UNPERSISTED_DROPPED_ENTRIES = 100;

/** Characters that would let profileId/instanceId escape activityDir when building a file path. */
const UNSAFE_ACTIVITY_LOGGER_ID_CHARS = /[\\/\0]/;

/**
 * profileId/instanceId are interpolated directly into file paths (getLogPath(),
 * getDroppedLogPath()); reject values that could escape activityDir or otherwise
 * produce an unexpected path (gh#92 review).
 */
function assertSafeActivityLoggerId(label: 'profileId' | 'instanceId', id: string): void {
  if (id.length === 0 || UNSAFE_ACTIVITY_LOGGER_ID_CHARS.test(id) || id.includes('..')) {
    throw new Error(
      `ActivityLogger.setIds: invalid ${label} ${JSON.stringify(id)} ` +
        `(must be non-empty and must not contain path separators, null bytes, or "..")`
    );
  }
}

/** Default compaction threshold: compact when log reaches this many entries */
const DEFAULT_COMPACTION_THRESHOLD = 100_000;

/** Default max entries to retain after compaction */
const DEFAULT_COMPACTION_MAX_ENTRIES = 10_000;

/** Default number of attempts recordActivityWithRetry makes before giving up (gh#92) */
const DEFAULT_MAX_RETRIES = 3;

/** Default backoff multiplier (ms) between recordActivityWithRetry attempts (gh#92) */
const DEFAULT_RETRY_BACKOFF_MS = 200;

/**
 * Options for ActivityLogger construction
 */
interface ActivityLoggerOptions {
  /** Number of entries before auto-compaction triggers (default: 100,000) */
  compactionThreshold?: number;
  /** Max entries to retain after compaction (default: 10,000) */
  compactionMaxEntries?: number;
  /** Attempts recordActivityWithRetry makes before giving up (default: 3) */
  maxRetries?: number;
  /** Backoff multiplier in ms between recordActivityWithRetry attempts (default: 200) */
  retryBackoffMs?: number;
}

/**
 * Known item types for format detection during compaction, derived from
 * ACTIVITY_ITEM_TYPES (see the ItemType comment above).
 */
export const KNOWN_ITEM_TYPES: ReadonlySet<string> = new Set<string>(ACTIVITY_ITEM_TYPES);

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
  private readonly maxRetries: number;
  private readonly retryBackoffMs: number;
  private readonly unpersistedDroppedEntries: DroppedActivityRecord[] = [];

  constructor(
    private fs: FileSystemAdapter,
    private activityDir: string,
    options?: ActivityLoggerOptions
  ) {
    // IDs will be passed via setIds() after construction
    this.activityLogPath = '';
    this.compactionThreshold = options?.compactionThreshold ?? DEFAULT_COMPACTION_THRESHOLD;
    this.compactionMaxEntries = options?.compactionMaxEntries ?? DEFAULT_COMPACTION_MAX_ENTRIES;
    this.maxRetries = options?.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.retryBackoffMs = options?.retryBackoffMs ?? DEFAULT_RETRY_BACKOFF_MS;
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
    assertSafeActivityLoggerId('profileId', profileId);
    assertSafeActivityLoggerId('instanceId', instanceId);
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
   * Record activity, retrying transient failures so a fs glitch doesn't silently
   * drop the entry (gh#92). If every attempt fails, the failure is logged at error
   * level and persisted to a sidecar file (see getDroppedLogPath()) so a crdt-health
   * run can surface it later, rather than vanishing with no trace. Never throws.
   */
  async recordActivityWithRetry(
    itemType: ItemType,
    itemId: string,
    sequenceNumber: number
  ): Promise<void> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        await this.recordActivity(itemType, itemId, sequenceNumber);
        return;
      } catch (error) {
        lastError = error;
        if (attempt < this.maxRetries) {
          await this.sleep(this.retryBackoffMs * attempt);
        }
      }
    }
    console.error(
      `[ActivityLogger] Giving up recording activity for ${itemType} ${itemId} ` +
        `(sequence ${sequenceNumber}) after ${this.maxRetries} attempts:`,
      lastError
    );
    await this.recordDroppedEntry(itemType, itemId, sequenceNumber, lastError);
  }

  /**
   * Path to the sidecar file that persistent recordActivityWithRetry failures are
   * appended to, so they survive the crash/restart that likely caused them and can
   * be found by a crdt-health check instead of only living in a log line.
   */
  getDroppedLogPath(): string {
    return this.fs.joinPath(this.activityDir, `${this.profileId}.${this.instanceId}.dropped.jsonl`);
  }

  /**
   * Dropped-activity records that could not be persisted even to the sidecar file
   * (gh#92 double-failure case: the original activity write AND the sidecar append
   * both failed, e.g. the disk holding the SD went away entirely). Capped in memory
   * so a sustained outage can't grow this unbounded; exposed so a caller still has a
   * way to observe and act on the loss instead of it vanishing with only a log line.
   */
  getUnpersistedDroppedEntries(): readonly DroppedActivityRecord[] {
    return this.unpersistedDroppedEntries;
  }

  private async recordDroppedEntry(
    itemType: ItemType,
    itemId: string,
    sequenceNumber: number,
    error: unknown
  ): Promise<void> {
    const entry: DroppedActivityRecord = {
      itemType,
      itemId,
      sequenceNumber,
      instanceId: this.instanceId,
      profileId: this.profileId,
      timestamp: Date.now(),
      error: error instanceof Error ? error.message : String(error),
    };
    const line = new TextEncoder().encode(JSON.stringify(entry) + '\n');

    // Retry the sidecar write itself: the condition that made the original activity
    // write fail (e.g. a transient fs glitch) may also hit this append.
    const sidecarWriteAttempts = 2;
    let writeError: unknown;
    for (let attempt = 1; attempt <= sidecarWriteAttempts; attempt++) {
      try {
        await this.terminateDanglingDroppedLogLine();
        await this.fs.appendFile(this.getDroppedLogPath(), line);
        return;
      } catch (err) {
        writeError = err;
        if (attempt < sidecarWriteAttempts) {
          await this.sleep(this.retryBackoffMs);
        }
      }
    }

    // Double failure: neither the activity log nor the dropped-entry sidecar could
    // record this change. Keep it in memory rather than letting it vanish silently.
    console.error(
      '[ActivityLogger] Failed to persist dropped-activity record; keeping it in memory ' +
        `only (${this.unpersistedDroppedEntries.length + 1} currently unpersisted):`,
      writeError
    );
    this.unpersistedDroppedEntries.push(entry);
    if (this.unpersistedDroppedEntries.length > MAX_UNPERSISTED_DROPPED_ENTRIES) {
      this.unpersistedDroppedEntries.shift();
    }
  }

  /**
   * If a prior process crash tore a write to the dropped-entry sidecar mid-line
   * (leaving content with no trailing newline), terminate that dangling line with
   * a newline before appending a new record. Without this, the new record's bytes
   * would land on the same line as the old fragment, producing one combined line
   * that fails to parse — silently losing the new (fully-written) record along
   * with the old torn one (gh#92). The reader already tolerates a lone unparseable
   * line; this just keeps each write isolated to its own line.
   */
  private async terminateDanglingDroppedLogLine(): Promise<void> {
    const path = this.getDroppedLogPath();
    if (!(await this.fs.exists(path))) {
      return;
    }
    const existing = await this.fs.readFile(path);
    if (existing.length > 0 && existing[existing.length - 1] !== 0x0a) {
      await this.fs.appendFile(path, new TextEncoder().encode('\n'));
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Record media activity with attachment ID per ADR supplemental.md
   *
   * Format: media-note|{noteId}|{attachmentId}, media-task|{taskId}|{attachmentId},
   * or media-channel|{channelId}|{attachmentId}
   * The third field is the attachment ID (string), not a sequence number.
   */
  async recordMediaActivity(
    itemType: 'media-note' | 'media-task' | 'media-channel',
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
