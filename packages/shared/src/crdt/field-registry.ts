/**
 * NoteMetadata Field Registry
 *
 * Single source of truth for all metadata fields on notes/tasks.
 * Drives getMetadata(), updateMetadata(), and initializeNote() in NoteDoc.
 *
 * To add a new metadata field:
 * 1. Add the field to the NoteMetadata interface in types.ts
 * 2. Add an entry to NOTE_METADATA_FIELDS below
 * 3. That's it for the CRDT layer — get/set/init are automatic
 */

import type { NoteMetadata } from '../types.js';
import type { Map as YMap } from 'yjs';

// ---------------------------------------------------------------------------
// Field descriptor types
// ---------------------------------------------------------------------------

interface FieldDescriptorBase<K extends keyof NoteMetadata> {
  /** Property key in NoteMetadata */
  key: K;
  /** If true, field cannot be updated via updateMetadata (id, created) */
  immutable?: boolean;
}

interface RequiredFieldDescriptor<K extends keyof NoteMetadata> extends FieldDescriptorBase<K> {
  defaultKind: 'required';
}

interface TimestampFieldDescriptor<K extends keyof NoteMetadata> extends FieldDescriptorBase<K> {
  defaultKind: 'timestamp';
}

interface ValueFieldDescriptor<K extends keyof NoteMetadata> extends FieldDescriptorBase<K> {
  defaultKind: 'value';
  defaultValue: NoteMetadata[K];
}

type MetadataFieldDescriptor<K extends keyof NoteMetadata = keyof NoteMetadata> =
  | RequiredFieldDescriptor<K>
  | TimestampFieldDescriptor<K>
  | ValueFieldDescriptor<K>;

// ---------------------------------------------------------------------------
// The registry — one entry per NoteMetadata field
// ---------------------------------------------------------------------------

export const NOTE_METADATA_FIELDS: MetadataFieldDescriptor[] = [
  // Core required fields (no default — must be set during init)
  { key: 'id', defaultKind: 'required', immutable: true },
  { key: 'sdId', defaultKind: 'required' },

  // Timestamp fields (fallback to Date.now() for cross-instance sync)
  { key: 'created', defaultKind: 'timestamp', immutable: true },
  { key: 'modified', defaultKind: 'timestamp' },

  // Boolean fields (default false)
  { key: 'deleted', defaultKind: 'value', defaultValue: false },
  { key: 'pinned', defaultKind: 'value', defaultValue: false },
  { key: 'isTask', defaultKind: 'value', defaultValue: false },

  // Nullable fields (default null)
  { key: 'folderId', defaultKind: 'value', defaultValue: null },
  { key: 'title', defaultKind: 'value', defaultValue: null },
  { key: 'projectId', defaultKind: 'value', defaultValue: null },
  { key: 'stateId', defaultKind: 'value', defaultValue: null },
  { key: 'priority', defaultKind: 'value', defaultValue: null },
  { key: 'typeId', defaultKind: 'value', defaultValue: null },
  { key: 'typeIds', defaultKind: 'value', defaultValue: [] },
  { key: 'parentTaskId', defaultKind: 'value', defaultValue: null },
  { key: 'boardPositions', defaultKind: 'value', defaultValue: null },
  { key: 'listPosition', defaultKind: 'value', defaultValue: null },
  { key: 'folderListPosition', defaultKind: 'value', defaultValue: null },
  { key: 'assigneeId', defaultKind: 'value', defaultValue: null },
];

// ---------------------------------------------------------------------------
// Derived constants
// ---------------------------------------------------------------------------

/** Keys of mutable fields (everything except id and created) */
export const MUTABLE_FIELD_KEYS: ReadonlyArray<keyof NoteMetadata> = NOTE_METADATA_FIELDS.filter(
  (f) => !f.immutable
).map((f) => f.key);

// ---------------------------------------------------------------------------
// CRDT helper functions
// ---------------------------------------------------------------------------

/**
 * Read all metadata fields from a Y.Map, applying defaults for missing fields.
 * This replaces the hand-written getMetadata() in NoteDoc.
 */
export function getMetadataFromMap(map: YMap<unknown>): NoteMetadata {
  const now = Date.now();
  const result: Record<string, unknown> = {};

  for (const field of NOTE_METADATA_FIELDS) {
    const raw = map.get(field.key);

    switch (field.defaultKind) {
      case 'required':
        // No fallback — cast directly
        result[field.key] = raw;
        break;
      case 'timestamp':
        // Fallback to current time if undefined (cross-instance sync)
        result[field.key] = raw ?? now;
        break;
      case 'value':
        // Fallback to static default
        result[field.key] = raw ?? field.defaultValue;
        break;
    }
  }

  return result as unknown as NoteMetadata;
}

/**
 * Write all metadata fields to a Y.Map.
 * This replaces the hand-written initializeNote() metadata section in NoteDoc.
 * Must be called inside a Y.Doc transaction.
 */
export function setMetadataToMap(map: YMap<unknown>, meta: NoteMetadata): void {
  for (const field of NOTE_METADATA_FIELDS) {
    map.set(field.key, meta[field.key]);
  }
}

/**
 * Update only the provided fields on a Y.Map.
 * Skips undefined values and immutable fields (id, created).
 * This replaces the hand-written updateMetadata() in NoteDoc.
 * Must be called inside a Y.Doc transaction.
 */
export function updateMetadataInMap(
  map: YMap<unknown>,
  updates: Partial<Omit<NoteMetadata, 'id' | 'created'>>
): void {
  for (const field of NOTE_METADATA_FIELDS) {
    if (field.immutable) continue;

    const value = (updates as Record<string, unknown>)[field.key];
    if (value !== undefined) {
      map.set(field.key, value);
    }
  }
}
