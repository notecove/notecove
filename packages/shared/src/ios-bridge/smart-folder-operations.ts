/**
 * iOS Bridge Smart Folder Operations
 *
 * Smart folder CRDT operations for the iOS bridge.
 * Follows the same pattern as project-operations.ts.
 */

import { isLogFileCoveredByClock } from '../storage/log-file-order.js';
import * as Y from 'yjs';
import { SmartFolderDoc } from '../crdt/index.js';
import type { SmartFolderInfo } from './types.js';
import { base64ToUint8Array, uint8ArrayToBase64, decodeVarintAt } from './utils.js';
import { parseLogFilenameHelper } from './file-utils.js';
import { openSmartFolderDocs, smartFolderVectorClocks } from './state.js';
import type { VectorClock } from './types.js';
import { buildFilterSQL, type FilterResult } from '../filters/sql-filter-builder.js';
import { buildSortSQL } from '../filters/sql-sort-builder.js';
import type { FilterConfig, SortConfig } from '../types/smart-folder-types.js';

/**
 * Create a new smart folders document for an SD.
 */
export function createSmartFoldersDoc(sdId: string): void {
  if (openSmartFolderDocs.has(sdId)) {
    return;
  }
  const doc = SmartFolderDoc.create(sdId);
  openSmartFolderDocs.set(sdId, doc);
}

/**
 * Load a smart folders document from state.
 */
export function loadSmartFoldersDoc(sdId: string, stateBase64: string): void {
  if (openSmartFolderDocs.has(sdId)) {
    throw new Error(`SmartFolderDoc for SD ${sdId} is already open`);
  }
  const stateBytes = base64ToUint8Array(stateBase64);
  const doc = SmartFolderDoc.fromUpdate(sdId, stateBytes);
  openSmartFolderDocs.set(sdId, doc);
}

/**
 * Apply a smart folders log file with vector clock tracking.
 * Uses the NCLG binary format: 5-byte header (magic + version) followed by
 * length-prefixed records (varint payload_len, 8-byte timestamp, varint seq, Yjs update).
 */
export function applySmartFoldersLogFile(
  sdId: string,
  logFileBase64: string,
  filename?: string
): number {
  let doc = openSmartFolderDocs.get(sdId);
  if (!doc) {
    doc = SmartFolderDoc.create(sdId);
    openSmartFolderDocs.set(sdId, doc);
  }

  const logFileBytes = base64ToUint8Array(logFileBase64);

  // Validate header (5 bytes minimum)
  if (logFileBytes.length < 5) {
    return 0;
  }

  // Parse 4-byte big-endian magic + 1-byte version
  const magic =
    (logFileBytes[0]! << 24) |
    (logFileBytes[1]! << 16) |
    (logFileBytes[2]! << 8) |
    logFileBytes[3]!;
  const version = logFileBytes[4]!;

  if (magic !== 0x4e434c47 /* "NCLG" */ || version !== 1) {
    return 0;
  }

  // Set up vector clock tracking
  let instanceId: string | null = null;
  let startSequence = 0;
  let clock: VectorClock | undefined;

  if (filename) {
    const parsed = parseLogFilenameHelper(filename);
    if (parsed) {
      instanceId = parsed.instanceId;
      clock = smartFolderVectorClocks.get(sdId);
      if (!clock) {
        clock = {};
        smartFolderVectorClocks.set(sdId, clock);
      }
      const existingEntry = clock[instanceId];
      if (existingEntry && existingEntry.file === filename) {
        startSequence = existingEntry.sequence;
      } else if (existingEntry && isLogFileCoveredByClock(filename, existingEntry.file)) {
        return 0; // Older file, skip
      }
    }
  }

  // Parse records starting after 5-byte header
  let offset = 5;
  let appliedCount = 0;
  let maxSequence = startSequence;

  while (offset < logFileBytes.length) {
    try {
      // Read payload length (varint); 0 = termination sentinel
      const lengthResult = decodeVarintAt(logFileBytes, offset);
      const payloadLength = lengthResult.value;
      offset += lengthResult.bytesRead;

      if (payloadLength === 0) break;

      if (offset + payloadLength > logFileBytes.length) break;

      // Skip 8-byte timestamp
      offset += 8;

      // Read sequence number (varint)
      const sequenceResult = decodeVarintAt(logFileBytes, offset);
      const sequence = sequenceResult.value;
      offset += sequenceResult.bytesRead;

      // Remaining payload bytes are the Yjs update
      const dataLength = payloadLength - 8 - sequenceResult.bytesRead;
      const updateData = logFileBytes.slice(offset, offset + dataLength);
      offset += dataLength;

      // Skip records already applied per vector clock
      if (instanceId && sequence <= startSequence) {
        continue;
      }

      Y.applyUpdate(doc.doc, updateData, 'remote');
      appliedCount++;

      if (sequence > maxSequence) {
        maxSequence = sequence;
      }
    } catch {
      break;
    }
  }

  // Update vector clock
  if (instanceId && clock && maxSequence > startSequence) {
    clock[instanceId] = {
      sequence: maxSequence,
      offset: logFileBytes.length,
      file: filename!,
    };
  }

  return appliedCount;
}

/**
 * Apply a single update to the smart folders document.
 */
export function applySmartFoldersUpdate(sdId: string, updateBase64: string): void {
  const doc = openSmartFolderDocs.get(sdId);
  if (!doc) {
    throw new Error(`SmartFolderDoc for SD ${sdId} is not open`);
  }
  const updateBytes = base64ToUint8Array(updateBase64);
  Y.applyUpdate(doc.doc, updateBytes, 'remote');
}

/**
 * Get the full state of the smart folders document as base64.
 */
export function getSmartFoldersState(sdId: string): string {
  const doc = openSmartFolderDocs.get(sdId);
  if (!doc) {
    throw new Error(`SmartFolderDoc for SD ${sdId} is not open`);
  }
  const state = Y.encodeStateAsUpdate(doc.doc);
  return uint8ArrayToBase64(state);
}

/**
 * Extract all smart folders from the document.
 */
export function extractSmartFolders(sdId: string): SmartFolderInfo[] {
  const doc = openSmartFolderDocs.get(sdId);
  if (!doc) {
    throw new Error(`SmartFolderDoc for SD ${sdId} is not open`);
  }

  const folders = doc.getAllFolders();
  return folders.map((f) => ({
    id: f.id,
    name: f.name,
    icon: f.icon,
    filterJson: JSON.stringify(f.filter),
    sortJson: JSON.stringify(f.sort),
    sdId: f.sdId,
    created: f.created,
    modified: f.modified,
    deleted: f.deleted,
  }));
}

/**
 * Close the smart folders document for an SD.
 */
export function closeSmartFoldersDoc(sdId: string): void {
  const doc = openSmartFolderDocs.get(sdId);
  if (doc) {
    doc.destroy();
    openSmartFolderDocs.delete(sdId);
    smartFolderVectorClocks.delete(sdId);
  }
}

/**
 * Get the vector clock for the smart folders document.
 */
export function getSmartFoldersVectorClock(sdId: string): string | null {
  const vc = smartFolderVectorClocks.get(sdId);
  if (!vc || Object.keys(vc).length === 0) return null;
  return JSON.stringify(vc);
}

/**
 * Get the document state as base64 (for sync state persistence).
 */
export function getSmartFoldersStateBase64(sdId: string): string | null {
  const doc = openSmartFolderDocs.get(sdId);
  if (!doc) return null;
  const state = Y.encodeStateAsUpdate(doc.doc);
  return uint8ArrayToBase64(state);
}

/**
 * Create a new smart folder in the document.
 * Returns the folder ID and the Yjs update as base64.
 */
export function createSmartFolder(
  sdId: string,
  name: string,
  icon: string,
  filterJson: string,
  sortJson: string
): { folderId: string; updateBase64: string } {
  const doc = openSmartFolderDocs.get(sdId);
  if (!doc) {
    throw new Error(`SmartFolderDoc for SD ${sdId} is not open`);
  }

  let updateBytes: Uint8Array | null = null;
  const updateHandler = (update: Uint8Array) => {
    updateBytes = update;
  };
  doc.doc.on('update', updateHandler);

  try {
    const folder = doc.createFolder({
      name,
      icon: icon as import('../types/smart-folder-types.js').SmartFolderIcon,
      sdId,
      filter: JSON.parse(filterJson),
      sort: JSON.parse(sortJson),
    });

    if (!updateBytes) {
      throw new Error('No update captured from createFolder');
    }

    if (doc.hasEntryCountViolation()) {
      throw new Error(
        `[CRDT-INTEGRITY] SmartFolderDoc entry count violation after createFolder ` +
          `(${doc.getEntryCount()} < ${doc.getEntryCountHighWaterMark()}). ` +
          `Refusing to persist to prevent data loss.`
      );
    }

    return {
      folderId: folder.id,
      updateBase64: uint8ArrayToBase64(updateBytes),
    };
  } finally {
    doc.doc.off('update', updateHandler);
  }
}

/**
 * Update an existing smart folder in the document.
 * Returns the Yjs update as base64.
 */
export function updateSmartFolder(
  sdId: string,
  folderId: string,
  name: string | null,
  icon: string | null,
  filterJson: string | null,
  sortJson: string | null
): string {
  const doc = openSmartFolderDocs.get(sdId);
  if (!doc) {
    throw new Error(`SmartFolderDoc for SD ${sdId} is not open`);
  }

  let updateBytes: Uint8Array | null = null;
  const updateHandler = (update: Uint8Array) => {
    updateBytes = update;
  };
  doc.doc.on('update', updateHandler);

  try {
    const updates: import('../types/smart-folder-types.js').UpdateSmartFolderInput = {};
    if (name !== null) updates.name = name;
    if (icon !== null)
      updates.icon = icon as import('../types/smart-folder-types.js').SmartFolderIcon;
    if (filterJson !== null) updates.filter = JSON.parse(filterJson);
    if (sortJson !== null) updates.sort = JSON.parse(sortJson);

    doc.updateFolder(folderId, updates);

    if (!updateBytes) {
      throw new Error('No update captured from updateFolder');
    }

    if (doc.hasEntryCountViolation()) {
      throw new Error(
        `[CRDT-INTEGRITY] SmartFolderDoc entry count violation after updateFolder ` +
          `(${doc.getEntryCount()} < ${doc.getEntryCountHighWaterMark()}). ` +
          `Refusing to persist to prevent data loss.`
      );
    }

    return uint8ArrayToBase64(updateBytes);
  } finally {
    doc.doc.off('update', updateHandler);
  }
}

/**
 * Delete a smart folder (soft delete) in the document.
 * Returns the Yjs update as base64.
 */
export function deleteSmartFolder(sdId: string, folderId: string): string {
  const doc = openSmartFolderDocs.get(sdId);
  if (!doc) {
    throw new Error(`SmartFolderDoc for SD ${sdId} is not open`);
  }

  let updateBytes: Uint8Array | null = null;
  const updateHandler = (update: Uint8Array) => {
    updateBytes = update;
  };
  doc.doc.on('update', updateHandler);

  try {
    doc.deleteFolder(folderId);

    if (!updateBytes) {
      throw new Error('No update captured from deleteFolder');
    }

    if (doc.hasEntryCountViolation()) {
      throw new Error(
        `[CRDT-INTEGRITY] SmartFolderDoc entry count violation after deleteFolder ` +
          `(${doc.getEntryCount()} < ${doc.getEntryCountHighWaterMark()}). ` +
          `Refusing to persist to prevent data loss.`
      );
    }

    return uint8ArrayToBase64(updateBytes);
  } finally {
    doc.doc.off('update', updateHandler);
  }
}

// iOS NoteRecord columns — must match the Swift NoteRecord struct
const IOS_NOTE_COLUMNS =
  'n.id, n.title, n.sd_id, n.folder_id, n.created, n.modified, n.deleted, n.pinned, n.content_preview, n.content_text';

function getCteParamsIOS(filter: FilterResult): (string | number)[] {
  if (!filter.cte) return [];
  const placeholderCount = (filter.cte.match(/\?/g) || []).length;
  return filter.params.slice(0, placeholderCount);
}

function getNonCteParamsIOS(filter: FilterResult): (string | number)[] {
  if (!filter.cte) return [...filter.params];
  const placeholderCount = (filter.cte.match(/\?/g) || []).length;
  return filter.params.slice(placeholderCount);
}

/**
 * Build a SQL query for a smart folder that returns iOS NoteRecord-compatible rows.
 *
 * Uses the shared filter/sort builders so all filter logic (tag names, task
 * conditions, FTS5, etc.) is maintained in one place.
 *
 * Returns a JSON string: { sql: string, params: (string | number)[] }
 */
export function buildSmartFolderQueryForIOS(
  filterJson: string,
  sortJson: string,
  sdId: string
): string {
  const filter = JSON.parse(filterJson) as FilterConfig;
  const sort = JSON.parse(sortJson) as SortConfig;

  const filterResult = buildFilterSQL(filter);
  const sortResult = buildSortSQL(sort);

  const hasNotes = filter.itemTypes.includes('note');
  const hasTasks = filter.itemTypes.includes('task');

  const parts: string[] = [];
  const params: (string | number)[] = [];

  // CTE (recursive subfolder traversal)
  if (filterResult.cte) {
    parts.push(filterResult.cte);
    params.push(...getCteParamsIOS(filterResult));
  }

  parts.push(`SELECT ${IOS_NOTE_COLUMNS}`);

  // FROM clause — FTS5 requires notes_fts as the primary table
  if (filterResult.ftsRequired) {
    parts.push('FROM notes_fts');
    parts.push('INNER JOIN notes n ON notes_fts.note_id = n.id');
  } else {
    parts.push('FROM notes n');
    if (filterResult.joins) {
      parts.push(filterResult.joins);
    }
  }

  // WHERE clause: SD scope + item type + filter conditions
  const whereParts: string[] = [`n.sd_id = ?`];
  params.push(sdId);

  // Item type scoping
  if (hasNotes && !hasTasks) {
    whereParts.push('NOT EXISTS (SELECT 1 FROM tasks _t WHERE _t.note_id = n.id)');
  } else if (hasTasks && !hasNotes) {
    whereParts.push('EXISTS (SELECT 1 FROM tasks _t WHERE _t.note_id = n.id)');
  }

  // Filter conditions from shared builder (already includes n.deleted = 0)
  whereParts.push(filterResult.where);
  params.push(...getNonCteParamsIOS(filterResult));

  parts.push(`WHERE ${whereParts.join(' AND ')}`);

  // ORDER BY (sort joins for manual sort not supported on iOS)
  parts.push(`ORDER BY ${sortResult.orderBy}`);

  const sql = parts.join(' ');
  return JSON.stringify({ sql, params });
}
