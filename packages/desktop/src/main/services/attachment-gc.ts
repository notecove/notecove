/**
 * Attachment Garbage Collector
 *
 * Periodically removes attachments that have been marked for deletion beyond
 * the retention period. This supports undo operations by keeping deleted
 * attachments around temporarily.
 *
 * @see plans/task-attachments/PLAN.md Phase 3.7.1
 */

import type { Database } from '@notecove/shared';

/**
 * Configuration for garbage collection
 */
export interface AttachmentGCConfig {
  /** Number of days to retain deleted attachments before permanent deletion */
  retentionDays: number;
  /** Whether to run GC automatically on startup */
  runOnStartup: boolean;
  /** Interval in hours between automatic GC runs (0 = disabled) */
  intervalHours: number;
}

/**
 * Default GC configuration
 */
export const DEFAULT_GC_CONFIG: AttachmentGCConfig = {
  retentionDays: 30,
  runOnStartup: true,
  intervalHours: 24,
};

/**
 * Result of a garbage collection run
 */
export interface GCResult {
  /** Number of attachments permanently deleted */
  deletedCount: number;
  /** IDs of deleted attachments */
  deletedIds: string[];
  /** Timestamp when GC ran */
  timestamp: number;
  /** Errors encountered during deletion */
  errors: Array<{ attachmentId: string; error: string }>;
}

/**
 * Attachment Garbage Collector Service
 */
export class AttachmentGarbageCollector {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;
  private config: AttachmentGCConfig;

  constructor(
    private readonly database: Database,
    config: AttachmentGCConfig = DEFAULT_GC_CONFIG
  ) {
    this.config = { ...config };
  }

  /**
   * Start the garbage collector
   * Optionally runs immediately if configured
   */
  async start(): Promise<void> {
    if (this.timer) {
      console.log('[AttachmentGC] Already running');
      return;
    }

    console.log('[AttachmentGC] Starting garbage collector', {
      retentionDays: this.config.retentionDays,
      intervalHours: this.config.intervalHours,
      runOnStartup: this.config.runOnStartup,
    });

    // Run immediately if configured
    if (this.config.runOnStartup) {
      await this.runGarbageCollection();
    }

    // Set up periodic runs
    if (this.config.intervalHours > 0) {
      const intervalMs = this.config.intervalHours * 60 * 60 * 1000;
      this.timer = setInterval(() => {
        void this.runGarbageCollection();
      }, intervalMs);

      console.log(`[AttachmentGC] Scheduled to run every ${this.config.intervalHours} hours`);
    }
  }

  /**
   * Stop the garbage collector
   */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      console.log('[AttachmentGC] Stopped');
    }
  }

  /**
   * Run garbage collection manually
   * Finds all attachments marked for deletion beyond the retention period
   * and permanently deletes them (files + database records)
   */
  async runGarbageCollection(): Promise<GCResult> {
    if (this.isRunning) {
      console.log('[AttachmentGC] Already running, skipping this cycle');
      return {
        deletedCount: 0,
        deletedIds: [],
        timestamp: Date.now(),
        errors: [],
      };
    }

    this.isRunning = true;
    const startTime = Date.now();

    console.log('[AttachmentGC] Starting garbage collection run', {
      retentionDays: this.config.retentionDays,
    });

    const result: GCResult = {
      deletedCount: 0,
      deletedIds: [],
      timestamp: startTime,
      errors: [],
    };

    try {
      // Get all deleted attachments older than retention period
      const deletedAttachments = await this.database.getDeletedAttachments(
        undefined,
        this.config.retentionDays
      );

      console.log(
        `[AttachmentGC] Found ${deletedAttachments.length} attachments to permanently delete`
      );

      if (deletedAttachments.length === 0) {
        return result;
      }

      // Delete each attachment from the database
      // Note: We only delete database records, not files
      // Physical file cleanup happens when parent note/task is deleted
      for (const attachment of deletedAttachments) {
        try {
          await this.database.deleteAttachment(attachment.id);

          result.deletedIds.push(attachment.id);
          result.deletedCount++;

          console.log(
            `[AttachmentGC] Deleted ${attachment.type} attachment: ${attachment.id} (${attachment.filename})`
          );
        } catch (error) {
          const errorMsg = error instanceof Error ? error.message : String(error);
          result.errors.push({ attachmentId: attachment.id, error: errorMsg });
          console.error(
            `[AttachmentGC] Failed to delete ${attachment.type} ${attachment.id}:`,
            error
          );
        }
      }

      const elapsed = Date.now() - startTime;
      console.log('[AttachmentGC] Garbage collection complete', {
        deletedCount: result.deletedCount,
        errorCount: result.errors.length,
        elapsedMs: elapsed,
      });
    } catch (error) {
      console.error('[AttachmentGC] Garbage collection failed:', error);
    } finally {
      this.isRunning = false;
    }

    return result;
  }

  /**
   * Check if garbage collector is currently running
   */
  isGCRunning(): boolean {
    return this.isRunning;
  }

  /**
   * Get current configuration
   */
  getConfig(): AttachmentGCConfig {
    return { ...this.config };
  }

  /**
   * Update configuration
   * Restarts the timer if interval changed
   */
  updateConfig(newConfig: Partial<AttachmentGCConfig>): void {
    const oldIntervalHours = this.config.intervalHours;

    this.config = {
      ...this.config,
      ...newConfig,
    };

    console.log('[AttachmentGC] Configuration updated', this.config);

    // Restart timer if interval changed
    if (newConfig.intervalHours !== undefined && newConfig.intervalHours !== oldIntervalHours) {
      if (this.timer) {
        this.stop();
        void this.start();
      }
    }
  }
}
