/**
 * EventLogRepository
 *
 * Persists NotecoveEvent records in the local `event_log` SQLite table for
 * the Activity Log feature. Writes are driven by EventLogSink which subscribes
 * to the in-process EventBus.
 *
 * Not synced across devices: each device keeps its own view of what happened.
 * The `source` column (`local` vs `sync`) distinguishes locally-originated
 * mutations from those that arrived via activity-sync from another device.
 */

import type { DatabaseAdapter } from '@notecove/shared';
import type { NotecoveEvent } from '../events/event-types';

export interface EventLogFilter {
  /** Exact item type match (e.g. 'note', 'task'). */
  itemType?: string;
  /** Filter to a specific item id (usually combined with itemType). */
  itemId?: string;
  /** Exact event type match (e.g. 'task.created'). Mutually exclusive with typePattern. */
  type?: string;
  /** Domain wildcard: e.g. 'task.*' matches 'task.created', 'task.modified', ... */
  typePattern?: string;
  /** Filter by origin: local mutation or sync-arrived. */
  source?: 'local' | 'sync';
  /** Inclusive lower bound on timestamp_ms. */
  since?: number;
  /** Exclusive upper bound on timestamp_ms. */
  until?: number;
  limit?: number;
  offset?: number;
}

export interface EventLogStats {
  totalCount: number;
  byType: Record<string, number>;
  oldestTimestampMs: number | null;
  newestTimestampMs: number | null;
}

interface Row {
  id: string;
  seq: number | null;
  type: string;
  item_type: string;
  item_id: string;
  item_slug: string | null;
  timestamp_ms: number;
  source: 'local' | 'sync';
  payload_json: string;
}

export class EventLogRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async insert(event: NotecoveEvent): Promise<void> {
    const timestampMs = Date.parse(event.timestamp);
    await this.adapter.exec(
      `INSERT OR IGNORE INTO event_log
         (id, seq, type, item_type, item_id, item_slug, timestamp_ms, source, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        event.id,
        event.seq ?? null,
        event.type,
        event.item.type,
        event.item.id,
        event.item.slug ?? null,
        Number.isFinite(timestampMs) ? timestampMs : Date.now(),
        event.source,
        JSON.stringify(event.payload ?? {}),
      ]
    );
  }

  async query(filter: EventLogFilter): Promise<NotecoveEvent[]> {
    const where: string[] = [];
    const params: unknown[] = [];

    if (filter.itemType) {
      where.push('item_type = ?');
      params.push(filter.itemType);
    }
    if (filter.itemId) {
      where.push('item_id = ?');
      params.push(filter.itemId);
    }
    if (filter.type) {
      where.push('type = ?');
      params.push(filter.type);
    } else if (filter.typePattern) {
      if (filter.typePattern === '*') {
        // no filter
      } else if (filter.typePattern.endsWith('.*')) {
        const prefix = filter.typePattern.slice(0, -1); // 'task.*' → 'task.'
        where.push('type LIKE ?');
        params.push(`${prefix}%`);
      } else {
        where.push('type = ?');
        params.push(filter.typePattern);
      }
    }
    if (filter.source) {
      where.push('source = ?');
      params.push(filter.source);
    }
    if (filter.since !== undefined) {
      where.push('timestamp_ms >= ?');
      params.push(filter.since);
    }
    if (filter.until !== undefined) {
      where.push('timestamp_ms < ?');
      params.push(filter.until);
    }

    let sql = `SELECT id, seq, type, item_type, item_id, item_slug, timestamp_ms, source, payload_json
               FROM event_log`;
    if (where.length > 0) sql += ` WHERE ${where.join(' AND ')}`;
    sql += ` ORDER BY timestamp_ms DESC, id DESC`;
    if (filter.limit !== undefined) {
      sql += ` LIMIT ?`;
      params.push(filter.limit);
      if (filter.offset !== undefined) {
        sql += ` OFFSET ?`;
        params.push(filter.offset);
      }
    }

    const rows = await this.adapter.all<Row>(sql, params);
    return rows.map(rowToEvent);
  }

  async purgeBefore(timestampMs: number): Promise<{ deleted: number }> {
    const result = await this.adapter.run('DELETE FROM event_log WHERE timestamp_ms < ?', [
      timestampMs,
    ]);
    return { deleted: result.changes };
  }

  async getStats(): Promise<EventLogStats> {
    const byType = await this.adapter.all<{ type: string; c: number }>(
      'SELECT type, COUNT(*) as c FROM event_log GROUP BY type'
    );
    const bounds = await this.adapter.get<{
      total: number;
      oldest: number | null;
      newest: number | null;
    }>(
      'SELECT COUNT(*) as total, MIN(timestamp_ms) as oldest, MAX(timestamp_ms) as newest FROM event_log'
    );

    const byTypeMap: Record<string, number> = {};
    for (const row of byType) byTypeMap[row.type] = row.c;

    return {
      totalCount: bounds?.total ?? 0,
      byType: byTypeMap,
      oldestTimestampMs: bounds?.oldest ?? null,
      newestTimestampMs: bounds?.newest ?? null,
    };
  }
}

function rowToEvent(row: Row): NotecoveEvent {
  let payload: Record<string, unknown> = {};
  try {
    payload = row.payload_json ? (JSON.parse(row.payload_json) as Record<string, unknown>) : {};
  } catch {
    payload = {};
  }
  const event: NotecoveEvent = {
    id: row.id,
    type: row.type,
    timestamp: new Date(row.timestamp_ms).toISOString(),
    source: row.source,
    item: {
      type: row.item_type as NotecoveEvent['item']['type'],
      id: row.item_id,
      ...(row.item_slug ? { slug: row.item_slug } : {}),
    },
    payload,
    ...(row.seq !== null ? { seq: row.seq } : {}),
  };
  return event;
}
