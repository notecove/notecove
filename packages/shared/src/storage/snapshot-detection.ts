/**
 * Full-State Snapshot Detection
 *
 * Detects when a Yjs update contains a full-state snapshot rather than an
 * incremental update. A full-state snapshot carries state from multiple Yjs
 * clients, which should never be written to a CRDT log file — log files
 * should only contain incremental updates from a single client per record.
 *
 * Detection uses Y.parseUpdateMeta() to inspect the update's state vector.
 * If the "to" map has entries for more than one client, the update contains
 * multi-client state and is considered a full-state snapshot.
 */

import { parseUpdateMeta } from 'yjs';

/**
 * Error thrown when a full-state snapshot is detected in a write path
 * that should only receive incremental updates.
 */
export class FullStateSnapshotError extends Error {
  constructor(clientCount: number) {
    super(
      `Rejected full-state snapshot write: update contains state from ${clientCount} Yjs clients. ` +
        `Log files should only contain incremental updates from a single client. ` +
        `Use Y.encodeStateAsUpdate(doc, stateVector) to produce an incremental update.`
    );
    this.name = 'FullStateSnapshotError';
  }
}

/**
 * Check whether a Yjs update is a full-state snapshot (contains state from
 * multiple clients) rather than an incremental update from a single client.
 *
 * @param update - Raw Yjs update bytes
 * @returns true if the update contains state from more than one Yjs client
 */
export function isFullStateSnapshot(update: Uint8Array): boolean {
  const meta = parseUpdateMeta(update);
  return meta.to.size > 1;
}

/**
 * Guard that throws FullStateSnapshotError if the update is a full-state snapshot.
 * Call this before writing an update to a CRDT log file.
 */
export function assertNotFullStateSnapshot(update: Uint8Array): void {
  const meta = parseUpdateMeta(update);
  if (meta.to.size > 1) {
    throw new FullStateSnapshotError(meta.to.size);
  }
}
