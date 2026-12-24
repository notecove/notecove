/**
 * Match Coalescing Buffer
 *
 * Collects NotificationMatch results from NotificationEvaluator and groups the ones that
 * land close together in time into a single batch, so a burst of mutations (e.g. a CLI
 * script updating many tasks at once) produces one OS notification instead of one per
 * match. Also keeps a small bounded "recent matches" buffer, independent of batching, for
 * a future Settings UI to show what fired recently.
 */

import type { Logger } from '@notecove/shared';
import type { NotificationMatch } from './notification-evaluator';

export interface CoalescedBatch {
  matches: NotificationMatch[];
}

/** A NotificationMatch plus when it was added to the recent-matches buffer. */
export interface RecentNotificationMatch extends NotificationMatch {
  matchedAt: number;
}

export interface MatchCoalescingBufferOptions {
  logger: Logger;
  /** How long to accumulate matches into one batch before firing it. */
  windowMs: number;
  /** Maximum entries kept in the recent-matches buffer. Default 50. */
  maxRecentMatches?: number;
}

const DEFAULT_MAX_RECENT_MATCHES = 50;

export class MatchCoalescingBuffer {
  private readonly logger: Logger;
  private readonly windowMs: number;
  private readonly maxRecentMatches: number;
  private pending: NotificationMatch[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private recentMatches: RecentNotificationMatch[] = [];

  constructor(
    private readonly onBatchReady: (batch: CoalescedBatch) => void,
    options: MatchCoalescingBufferOptions
  ) {
    this.logger = options.logger;
    this.windowMs = options.windowMs;
    this.maxRecentMatches = options.maxRecentMatches ?? DEFAULT_MAX_RECENT_MATCHES;
  }

  /** Add a match. Starts a new coalescing window if one isn't already running. */
  add(match: NotificationMatch): void {
    this.pending.push(match);

    this.recentMatches.unshift({ ...match, matchedAt: Date.now() });
    if (this.recentMatches.length > this.maxRecentMatches) {
      this.recentMatches.length = this.maxRecentMatches;
    }

    if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), this.windowMs);
    }
  }

  /** Most recent matches first, regardless of whether they've been batched yet. */
  getRecentMatches(): RecentNotificationMatch[] {
    return [...this.recentMatches];
  }

  /** Cancels any pending timer without firing a batch. Call on shutdown. */
  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private flush(): void {
    this.timer = null;
    const matches = this.pending;
    this.pending = [];
    try {
      this.onBatchReady({ matches });
    } catch (err) {
      this.logger.error(
        '[MatchCoalescingBuffer] onBatchReady threw while delivering a batch',
        err instanceof Error ? err : undefined
      );
    }
  }
}
