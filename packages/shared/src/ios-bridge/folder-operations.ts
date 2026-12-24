/**
 * iOS Bridge Folder Operations
 *
 * Folder tree CRDT operations for the iOS bridge.
 */

import { isLogFileCoveredByClock } from '../storage/log-file-order.js';
import { FolderTreeDoc } from '../crdt/index.js';
import { parseLogFile } from '../storage/binary-format.js';
import { generateBase32Id } from '../utils/id-generation.js';
import type { FolderInfo } from './types.js';
import { base64ToUint8Array, uint8ArrayToBase64 } from './utils.js';
import { parseLogFilenameHelper } from './file-utils.js';
import { openFolderTrees, folderVectorClocks } from './state.js';

/**
 * Create a new folder tree document.
 */
export function createFolderTree(sdId: string): void {
  // If already open, just return (idempotent)
  if (openFolderTrees.has(sdId)) {
    return;
  }

  const folderTree = new FolderTreeDoc(sdId);
  openFolderTrees.set(sdId, folderTree);
}

/**
 * Load a folder tree from state.
 */
export function loadFolderTree(sdId: string, stateBase64: string): void {
  if (openFolderTrees.has(sdId)) {
    throw new Error(`Folder tree for SD ${sdId} is already open`);
  }

  const folderTree = new FolderTreeDoc(sdId);
  const stateBytes = base64ToUint8Array(stateBase64);
  folderTree.applyUpdate(stateBytes);

  openFolderTrees.set(sdId, folderTree);
}

/**
 * Apply an update to a folder tree.
 */
export function applyFolderTreeUpdate(sdId: string, updateBase64: string): void {
  const folderTree = openFolderTrees.get(sdId);
  if (!folderTree) {
    throw new Error(`Folder tree for SD ${sdId} is not open`);
  }

  const updateBytes = base64ToUint8Array(updateBase64);
  folderTree.applyUpdate(updateBytes);
}

/**
 * Apply a log file to a folder tree with vector clock tracking.
 * Parses the filename to extract instanceId and tracks sequence numbers
 * so vector clocks can be persisted to the DB for startup verification.
 */
export function applyFolderTreeLogFile(
  sdId: string,
  logFileBase64: string,
  filename?: string
): number {
  const folderTree = openFolderTrees.get(sdId);
  if (!folderTree) {
    throw new Error(`Folder tree for SD ${sdId} is not open`);
  }

  const fileBytes = base64ToUint8Array(logFileBase64);
  const parsed = parseLogFile(fileBytes);

  // If no filename provided, apply without tracking (backward compat)
  if (!filename) {
    let applied = 0;
    for (const record of parsed.records) {
      folderTree.applyUpdate(record.data);
      applied++;
    }
    return applied;
  }

  // Parse filename to get instanceId for vector clock tracking
  const parsedFilename = parseLogFilenameHelper(filename);
  if (!parsedFilename) {
    // Invalid filename format, apply without tracking
    let applied = 0;
    for (const record of parsed.records) {
      folderTree.applyUpdate(record.data);
      applied++;
    }
    return applied;
  }

  const { instanceId } = parsedFilename;

  // Get or create vector clock for this SD's folder tree
  let clock = folderVectorClocks.get(sdId);
  if (!clock) {
    clock = {};
    folderVectorClocks.set(sdId, clock);
  }

  const existingEntry = clock[instanceId];

  // Determine what to skip based on vector clock
  let startSequence = 0;
  if (existingEntry && existingEntry.file === filename) {
    startSequence = existingEntry.sequence;
  } else if (existingEntry) {
    if (isLogFileCoveredByClock(filename, existingEntry.file)) {
      return 0; // Older file, skip entirely
    }
    startSequence = 0; // Newer file, read from beginning
  }

  let applied = 0;
  let maxSequence = startSequence;

  for (const record of parsed.records) {
    if (record.sequence <= startSequence) {
      continue;
    }
    folderTree.applyUpdate(record.data);
    applied++;
    if (record.sequence > maxSequence) {
      maxSequence = record.sequence;
    }
  }

  // Update vector clock
  if (maxSequence > startSequence) {
    clock[instanceId] = {
      sequence: maxSequence,
      offset: fileBytes.length,
      file: filename,
    };
  }

  return applied;
}

/**
 * Get the vector clock for a folder tree as JSON.
 */
export function getFolderVectorClock(sdId: string): string {
  const clock = folderVectorClocks.get(sdId);
  if (!clock) {
    return '{}';
  }
  return JSON.stringify(clock);
}

/**
 * Get folder tree state as base64.
 */
export function getFolderTreeState(sdId: string): string {
  const folderTree = openFolderTrees.get(sdId);
  if (!folderTree) {
    throw new Error(`Folder tree for SD ${sdId} is not open`);
  }

  const stateBytes = folderTree.encodeStateAsUpdate();
  return uint8ArrayToBase64(stateBytes);
}

/**
 * Close a folder tree.
 */
export function closeFolderTree(sdId: string): void {
  const folderTree = openFolderTrees.get(sdId);
  if (!folderTree) {
    return; // Already closed
  }

  folderTree.destroy();
  openFolderTrees.delete(sdId);
  folderVectorClocks.delete(sdId);
}

/**
 * Extract all folders from a folder tree, including soft-deleted ones.
 *
 * Returns ALL folders (deleted and non-deleted) so that the iOS sync layer can
 * upsert the full folder state — including deleted=true — into the local DB.
 * Callers that need only visible folders should filter on `deleted === false`.
 */
export function extractFolders(sdId: string): FolderInfo[] {
  const folderTree = openFolderTrees.get(sdId);
  if (!folderTree) {
    throw new Error(`Folder tree for SD ${sdId} is not open`);
  }

  const folders = folderTree.getAllFolders();
  return folders.map((f) => ({
    id: f.id,
    name: f.name,
    parentId: f.parentId,
    sdId: f.sdId,
    order: f.order,
    deleted: f.deleted,
  }));
}

// ==================== Folder Manipulation Operations ====================

/**
 * Create a new folder.
 */
export function createFolder(
  sdId: string,
  parentId: string | null,
  name: string
): { folderId: string; updateBase64: string } {
  const folderTree = openFolderTrees.get(sdId);
  if (!folderTree) {
    throw new Error(`Folder tree for SD ${sdId} is not open`);
  }

  // Generate new folder ID
  const folderId = generateBase32Id();

  // Determine order: place at end of siblings
  const siblings = parentId ? folderTree.getChildFolders(parentId) : folderTree.getRootFolders();
  const maxOrder = siblings.length > 0 ? Math.max(...siblings.map((f) => f.order)) : -1;
  const order = maxOrder + 1;

  // Capture the update from the operation
  let updateBytes: Uint8Array | null = null;
  const updateHandler = (update: Uint8Array) => {
    updateBytes = update;
  };
  folderTree.doc.on('update', updateHandler);

  try {
    // Create the folder
    folderTree.createFolder({
      id: folderId,
      name,
      parentId,
      sdId,
      order,
      deleted: false,
    });
  } finally {
    folderTree.doc.off('update', updateHandler);
  }

  if (!updateBytes) {
    throw new Error('No update generated from createFolder');
  }

  // Write-ahead validation: refuse to return update if entry count dropped
  if (folderTree.hasEntryCountViolation()) {
    throw new Error(
      `[CRDT-INTEGRITY] FolderTreeDoc entry count violation after createFolder ` +
        `(${folderTree.getEntryCount()} < ${folderTree.getEntryCountHighWaterMark()}). ` +
        `Refusing to persist to prevent data loss.`
    );
  }

  return {
    folderId,
    updateBase64: uint8ArrayToBase64(updateBytes),
  };
}

/**
 * Rename a folder.
 */
export function renameFolder(sdId: string, folderId: string, newName: string): string {
  const folderTree = openFolderTrees.get(sdId);
  if (!folderTree) {
    throw new Error(`Folder tree for SD ${sdId} is not open`);
  }

  let updateBytes: Uint8Array | null = null;
  const updateHandler = (update: Uint8Array) => {
    updateBytes = update;
  };
  folderTree.doc.on('update', updateHandler);

  try {
    folderTree.updateFolder(folderId, { name: newName });
  } finally {
    folderTree.doc.off('update', updateHandler);
  }

  if (!updateBytes) {
    throw new Error('No update generated from renameFolder');
  }

  if (folderTree.hasEntryCountViolation()) {
    throw new Error(
      `[CRDT-INTEGRITY] FolderTreeDoc entry count violation after renameFolder ` +
        `(${folderTree.getEntryCount()} < ${folderTree.getEntryCountHighWaterMark()}). ` +
        `Refusing to persist to prevent data loss.`
    );
  }

  return uint8ArrayToBase64(updateBytes);
}

/**
 * Delete a folder.
 */
export function deleteFolder(
  sdId: string,
  folderId: string
): { updateBase64: string; parentId: string | null } {
  const folderTree = openFolderTrees.get(sdId);
  if (!folderTree) {
    throw new Error(`Folder tree for SD ${sdId} is not open`);
  }

  // Get the folder's parent before deleting (for note migration)
  const folder = folderTree.getFolder(folderId);
  const parentId = folder?.parentId ?? null;

  let updateBytes: Uint8Array | null = null;
  const updateHandler = (update: Uint8Array) => {
    updateBytes = update;
  };
  folderTree.doc.on('update', updateHandler);

  try {
    folderTree.deleteFolder(folderId);
  } finally {
    folderTree.doc.off('update', updateHandler);
  }

  if (!updateBytes) {
    throw new Error('No update generated from deleteFolder');
  }

  if (folderTree.hasEntryCountViolation()) {
    throw new Error(
      `[CRDT-INTEGRITY] FolderTreeDoc entry count violation after deleteFolder ` +
        `(${folderTree.getEntryCount()} < ${folderTree.getEntryCountHighWaterMark()}). ` +
        `Refusing to persist to prevent data loss.`
    );
  }

  return {
    updateBase64: uint8ArrayToBase64(updateBytes),
    parentId,
  };
}

/**
 * Move a folder to a new parent.
 */
export function moveFolder(sdId: string, folderId: string, newParentId: string | null): string {
  const folderTree = openFolderTrees.get(sdId);
  if (!folderTree) {
    throw new Error(`Folder tree for SD ${sdId} is not open`);
  }

  // Get order for new location (place at end of new siblings)
  const newSiblings = newParentId
    ? folderTree.getChildFolders(newParentId)
    : folderTree.getRootFolders();
  const maxOrder = newSiblings.length > 0 ? Math.max(...newSiblings.map((f) => f.order)) : -1;

  let updateBytes: Uint8Array | null = null;
  const updateHandler = (update: Uint8Array) => {
    updateBytes = update;
  };
  folderTree.doc.on('update', updateHandler);

  try {
    folderTree.updateFolder(folderId, {
      parentId: newParentId,
      order: maxOrder + 1,
    });
  } finally {
    folderTree.doc.off('update', updateHandler);
  }

  if (!updateBytes) {
    throw new Error('No update generated from moveFolder');
  }

  if (folderTree.hasEntryCountViolation()) {
    throw new Error(
      `[CRDT-INTEGRITY] FolderTreeDoc entry count violation after moveFolder ` +
        `(${folderTree.getEntryCount()} < ${folderTree.getEntryCountHighWaterMark()}). ` +
        `Refusing to persist to prevent data loss.`
    );
  }

  return uint8ArrayToBase64(updateBytes);
}

/**
 * Reorder a folder within its siblings.
 */
export function reorderFolder(sdId: string, folderId: string, newIndex: number): string {
  const folderTree = openFolderTrees.get(sdId);
  if (!folderTree) {
    throw new Error(`Folder tree for SD ${sdId} is not open`);
  }

  let updateBytes: Uint8Array | null = null;
  const updateHandler = (update: Uint8Array) => {
    updateBytes = update;
  };
  folderTree.doc.on('update', updateHandler);

  try {
    folderTree.reorderFolder(folderId, newIndex);
  } finally {
    folderTree.doc.off('update', updateHandler);
  }

  if (!updateBytes) {
    throw new Error('No update generated from reorderFolder');
  }

  if (folderTree.hasEntryCountViolation()) {
    throw new Error(
      `[CRDT-INTEGRITY] FolderTreeDoc entry count violation after reorderFolder ` +
        `(${folderTree.getEntryCount()} < ${folderTree.getEntryCountHighWaterMark()}). ` +
        `Refusing to persist to prevent data loss.`
    );
  }

  return uint8ArrayToBase64(updateBytes);
}

/**
 * Generate a new folder ID.
 */
export function generateFolderId(): string {
  return generateBase32Id();
}
