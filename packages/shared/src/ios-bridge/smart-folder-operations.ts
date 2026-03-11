/**
 * iOS Bridge Smart Folder Operations
 *
 * Smart folder CRDT operations for the iOS bridge.
 * Follows the same pattern as project-operations.ts.
 */

import * as Y from 'yjs';
import { SmartFolderDoc } from '../crdt/index.js';
import type { SmartFolderInfo } from './types.js';
import { base64ToUint8Array, uint8ArrayToBase64, decodeVarintAt } from './utils.js';
import { parseLogFilenameHelper } from './file-utils.js';
import { openSmartFolderDocs, smartFolderVectorClocks } from './state.js';
import type { VectorClock } from './types.js';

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
  let appliedCount = 0;
  let offset = 0;

  while (offset < logFileBytes.length) {
    const result = decodeVarintAt(logFileBytes, offset);
    if (!result) break;
    const recordLen = result.value;
    offset = result.offset;

    if (offset + recordLen > logFileBytes.length) break;

    const recordBytes = logFileBytes.slice(offset, offset + recordLen);
    offset += recordLen;

    try {
      Y.applyUpdate(doc.doc, recordBytes, 'remote');
      appliedCount++;
    } catch {
      // Skip corrupted records
    }
  }

  // Track vector clock if filename provided
  if (filename) {
    const parsed = parseLogFilenameHelper(filename);
    if (parsed) {
      const vc: VectorClock = smartFolderVectorClocks.get(sdId) ?? {};
      const instanceId = parsed.instanceId;
      const existing = vc[instanceId];
      if (!existing || parsed.sequence > existing.sequence) {
        vc[instanceId] = {
          sequence: parsed.sequence,
          offset: 0,
          file: filename,
        };
      }
      smartFolderVectorClocks.set(sdId, vc);
    }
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
