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
  type: 'note' | 'task' | 'folder' | 'project' | 'smart_folder' | 'storage_dir';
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
  openSource: 'ui' | 'cli' | 'share';
  vectorClock?: VectorClock;
}

/** Payload for `task.opened`. Mirrors {@link NoteOpenedPayload} for the task side of the event taxonomy. */
export interface TaskOpenedPayload {
  openSource: 'ui' | 'cli';
  vectorClock?: VectorClock;
}

/** Payload for `note.created`. `sdId`/`folderId` are where the note was created. */
export interface NoteCreatedPayload {
  sdId: string;
  folderId: string | null;
  vectorClock?: VectorClock;
}

/**
 * Payload for `note.modified`. Each call site sets only the field(s) that actually changed
 * (e.g. a pin toggle sets `pinned`, a move sets `folderId`) — all fields are optional because
 * no single mutation touches all of them at once.
 */
export interface NoteModifiedPayload {
  pinned?: boolean;
  folderId?: string | null;
  title?: string;
  vectorClock?: VectorClock;
}

/**
 * Payload for `task.modified`. Each call site sets only the field(s) that actually
 * changed/are known at emit time — none is common to every site.
 */
export interface TaskModifiedPayload {
  title?: string;
  projectId?: string;
  folderId?: string | null;
  vectorClock?: VectorClock;
}

// ---------------------------------------------------------------------------
// Storage directory event payloads
// ---------------------------------------------------------------------------

/** Payload for `storage_dir.locked` / `storage_dir.unlocked`. */
export interface StorageDirLockStateChangedPayload {
  sdId: string;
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
