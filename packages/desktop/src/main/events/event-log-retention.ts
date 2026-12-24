/**
 * Activity-log retention setting
 *
 * Retention is stored as a single string in the `app_state` table under the
 * key `activityLogRetentionDays`:
 *   'off'       → purge everything (no logging retained)
 *   'infinite'  → keep forever
 *   '<N>'       → keep N days (N > 0)
 *
 * Unset / invalid values default to 90 days.
 */

import { AppStateKey } from '@notecove/shared';

export type Retention = { mode: 'off' } | { mode: 'infinite' } | { mode: 'days'; days: number };

export const DEFAULT_RETENTION: Retention = { mode: 'days', days: 90 };

interface StateReader {
  getState(key: string): Promise<string | null>;
}
interface StateWriter {
  setState(key: string, value: string): Promise<void>;
}

export function parseRetention(value: string | null | undefined): Retention {
  if (value === null || value === undefined) return DEFAULT_RETENTION;
  if (value === 'off') return { mode: 'off' };
  if (value === 'infinite') return { mode: 'infinite' };
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n)) return DEFAULT_RETENTION;
  return { mode: 'days', days: n };
}

export function serializeRetention(retention: Retention): string {
  switch (retention.mode) {
    case 'off':
      return 'off';
    case 'infinite':
      return 'infinite';
    case 'days':
      return String(retention.days);
  }
}

export async function getRetention(db: StateReader): Promise<Retention> {
  const raw = await db.getState(AppStateKey.ActivityLogRetentionDays);
  return parseRetention(raw);
}

export async function setRetention(db: StateWriter, retention: Retention): Promise<void> {
  await db.setState(AppStateKey.ActivityLogRetentionDays, serializeRetention(retention));
}

/**
 * Compute the purge cutoff timestamp (ms since epoch). Rows with
 * `timestamp_ms < cutoff` are deleted.
 *   off       → cutoff = now (everything in the past is older → delete all)
 *   infinite  → cutoff = -Infinity (nothing is older → no-op)
 *   days=N    → cutoff = now - N*24h
 */
export function computePurgeCutoffMs(retention: Retention, nowMs: number): number {
  switch (retention.mode) {
    case 'off':
      return nowMs;
    case 'infinite':
      return -Infinity;
    case 'days':
      return nowMs - retention.days * 24 * 60 * 60 * 1000;
  }
}
