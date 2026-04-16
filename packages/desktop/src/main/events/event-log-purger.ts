/**
 * EventLogPurger
 *
 * Background job that removes old rows from `event_log` according to the user's
 * `activityLogRetentionDays` setting. Runs once at startup and then on a fixed
 * interval (default: 24h). Re-reads the retention setting on every run so
 * changes in AdvancedSettings take effect at the next tick without restart.
 *
 * Never throws: insert/purge failures are logged and the timer keeps running.
 */

import type { EventLogRepository } from '../database/event-log-repository.js';
import { computePurgeCutoffMs, getRetention } from './event-log-retention.js';

interface StateReader {
  getState(key: string): Promise<string | null>;
}

interface Logger {
  info?(message: string, ...args: unknown[]): void;
  error?(message: string, ...args: unknown[]): void;
}

interface PurgerOptions {
  now?: () => number;
  logger?: Logger;
}

export class EventLogPurger {
  private interval: ReturnType<typeof setInterval> | null = null;
  private readonly now: () => number;
  private readonly logger: Logger | undefined;

  constructor(
    private readonly repo: EventLogRepository,
    private readonly db: StateReader,
    opts: PurgerOptions = {}
  ) {
    this.now = opts.now ?? (() => Date.now());
    this.logger = opts.logger;
  }

  async runOnce(): Promise<void> {
    try {
      const retention = await getRetention(this.db);
      if (retention.mode === 'infinite') return;
      const cutoff = computePurgeCutoffMs(retention, this.now());
      const { deleted } = await this.repo.purgeBefore(cutoff);
      if (deleted > 0) {
        this.logger?.info?.(
          '[EventLogPurger] purged',
          deleted,
          'events older than',
          new Date(cutoff).toISOString()
        );
      }
    } catch (err) {
      this.logger?.error?.('[EventLogPurger] run failed', err);
    }
  }

  start(intervalMs: number): void {
    if (this.interval !== null) return;
    // Fire immediately (async — errors swallowed by runOnce)
    void this.runOnce();
    this.interval = setInterval(() => {
      void this.runOnce();
    }, intervalMs);
  }

  stop(): void {
    if (this.interval !== null) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }
}
