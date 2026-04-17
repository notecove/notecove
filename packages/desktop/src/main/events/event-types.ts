/**
 * NoteCove Event System — Type Definitions
 *
 * Defines the NotecoveEvent envelope and typed payload interfaces
 * for all event types in the dot-syntax taxonomy.
 */

// ---------------------------------------------------------------------------
// Core envelope
// ---------------------------------------------------------------------------

export interface NotecoveEventItem {
  type: 'note' | 'task' | 'folder' | 'project' | 'smart_folder';
  id: string;
  slug?: string;
}

/**
 * Universal event envelope emitted on the EventBus and delivered over SSE.
 *
 * `source` distinguishes mutations performed locally (CLI/UI) from mutations
 * that arrived via cross-instance activity-sync.
 */
/** Payload for note.opened / task.opened events */
export interface OpenedEventPayload {
  openSource: 'ui' | 'cli' | 'link';
}

export interface NotecoveEvent<T extends Record<string, unknown> = Record<string, unknown>> {
  /** UUID — idempotency key */
  id: string;
  /** Monotonic sequence number assigned by EventBus at emit time. Used as SSE id: cursor for replay. */
  seq?: number;
  /** Dot-syntax event type e.g. "task.state_changed" */
  type: string;
  /** ISO 8601 timestamp */
  timestamp: string;
  /** Origin: local mutation or arrived via sync */
  source: 'local' | 'sync';
  item: NotecoveEventItem;
  payload: T;
}
