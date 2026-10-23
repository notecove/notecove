/**
 * Stable local identity for a `notecove sync-agent` process.
 *
 * Per the "two independent writers" design (ADR, "Local-fs Transport"), the sync-agent
 * side of a link writes its own CRDT/activity/deletion log files tagged with its own
 * `instanceId` — distinct from any desktop/mobile instance, and never registered in
 * `InstanceRegistry` (sync-agent has no app process). That id must survive restarts,
 * since it is also the key other peers use (`link_watermarks.peer_instance_id`) to track
 * how far they've gotten consuming this side's logs; a new id each run would reset that
 * bookkeeping to zero every time.
 *
 * Persisted in the same sqlite db as `link_watermarks`, so a sync-agent invocation needs
 * only the one `--db-path` file to stay stable across restarts.
 */

import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

const TABLE = 'sync_agent_identity';

export function getOrCreateInstanceId(db: InstanceType<typeof Database>): string {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${TABLE} (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const row = db.prepare(`SELECT value FROM ${TABLE} WHERE key = 'instanceId'`).get() as
    { value: string } | undefined;
  if (row) return row.value;

  const instanceId = randomUUID();
  db.prepare(`INSERT INTO ${TABLE} (key, value) VALUES ('instanceId', ?)`).run(instanceId);
  return instanceId;
}
