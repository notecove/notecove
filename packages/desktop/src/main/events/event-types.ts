/**
 * NoteCove Event System — Type Definitions
 *
 * Defines the NotecoveEvent envelope and typed payload interfaces
 * for all event types in the dot-syntax taxonomy.
 */

import type { StorageVectorClock as VectorClock } from '@shared/storage';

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

// ---------------------------------------------------------------------------
// Attachment event payloads
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Note/task event payloads
// ---------------------------------------------------------------------------

/**
 * Vector clock of the note/task's CRDT doc at emit time, when the doc happens
 * to be loaded. Absent (not `undefined`-filled) when the doc wasn't loaded.
 */
export interface NoteOpenedPayload {
  openSource: 'ui' | 'cli';
  vectorClock?: VectorClock;
}

export interface TaskOpenedPayload {
  openSource: 'ui' | 'cli';
  vectorClock?: VectorClock;
}

export interface NoteCreatedPayload {
  sdId: string;
  folderId: string | null;
  vectorClock?: VectorClock;
}

export interface NoteModifiedPayload {
  pinned?: boolean;
  folderId?: string | null;
  title?: string;
  vectorClock?: VectorClock;
}

export interface TaskModifiedPayload {
  vectorClock?: VectorClock;
}

export interface AttachmentOcrCompletedPayload {
  noteId: string;
  sdId: string;
  attachmentId: string;
  /** True if text was extracted successfully (even if empty) */
  success: boolean;
  /** Error message if success is false */
  error?: string;
  /** DOIs extracted from the PDF text (only present when success is true and DOIs were found) */
  dois?: string[];
}
