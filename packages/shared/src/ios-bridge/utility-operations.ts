/**
 * iOS Bridge Utility Operations
 *
 * General utility functions for the iOS bridge.
 */

import { generateCompactId } from '../utils/uuid-encoding.js';
import { LOG_HEADER_SIZE } from '../storage/binary-format.js';
import type { FolderInfo } from './types.js';
import {
  openNotes,
  openFolderTrees,
  openProjectsDocs,
  noteVectorClocks,
  noteRefCounts,
} from './state.js';

// Helper function to extract tags from text
function _extractTags(text: string): string[] {
  const tagRegex = /#([a-zA-Z0-9_-]+)/g;
  const tags: string[] = [];
  let match;
  while ((match = tagRegex.exec(text)) !== null) {
    if (match[1]) {
      tags.push(match[1]);
    }
  }
  return tags;
}

// Helper function to build folder path
function _buildFolderPath(folderId: string, folders: FolderInfo[]): string {
  const pathParts: string[] = [];
  let currentId: string | null = folderId;

  while (currentId) {
    const folder = folders.find((f) => f.id === currentId);
    if (!folder) break;

    pathParts.unshift(folder.name);
    currentId = folder.parentId;
  }

  return pathParts.join(' / ');
}

// Helper function to get folder path for a note
function _getFolderPathForNote(
  folderId: string | null,
  sdName: string | undefined,
  folders: FolderInfo[]
): string | null {
  const parts: string[] = [];

  // Add SD name if present
  if (sdName) {
    parts.push(sdName);
  }

  // Add folder path if present
  if (folderId) {
    const folderPath = _buildFolderPath(folderId, folders);
    if (folderPath) {
      parts.push(folderPath);
    }
  }

  return parts.length > 0 ? parts.join(' / ') : null;
}

// Helper function to get recently deleted folder ID
function _getRecentlyDeletedFolderId(sdId: string | undefined): string {
  if (sdId) {
    return `recently-deleted:${sdId}`;
  }
  return 'recently-deleted';
}

// Helper function to check if folder ID is recently deleted
function _isRecentlyDeletedFolder(folderId: string): boolean {
  return folderId === 'recently-deleted' || folderId.startsWith('recently-deleted:');
}

/**
 * Get the size of the log file header in bytes.
 * Used to determine append offset in existing files.
 *
 * @returns Header size (5 bytes)
 */
export function getLogHeaderSize(): number {
  return LOG_HEADER_SIZE;
}

/**
 * Generate a log filename for a note update.
 *
 * Format: {profileId}.{instanceId}.{timestamp}.crdtlog
 * This matches the desktop format for cross-platform sync compatibility.
 * See ADR/Storage_Implementation_Tenets.md for the specification.
 *
 * @param profileId - The profile ID (26-char Crockford base32)
 * @param instanceId - The instance ID (26-char Crockford base32)
 * @param timestamp - Timestamp in milliseconds
 * @returns Filename like "profileId.instanceId.timestamp.crdtlog"
 */
export function generateLogFilename(
  profileId: string,
  instanceId: string,
  timestamp: number
): string {
  return `${profileId}.${instanceId}.${timestamp}.crdtlog`;
}

/**
 * Generate a new note ID.
 */
export function generateNoteId(): string {
  return generateCompactId();
}

/**
 * Clear all cached documents from memory.
 */
export function clearDocumentCache(): void {
  // Close all open notes
  for (const doc of openNotes.values()) {
    doc.destroy();
  }
  openNotes.clear();
  noteRefCounts.clear();
  noteVectorClocks.clear();

  // Close all open folder trees
  for (const folderTree of openFolderTrees.values()) {
    folderTree.destroy();
  }
  openFolderTrees.clear();

  // Close all open projects docs
  for (const projectsDoc of openProjectsDocs.values()) {
    projectsDoc.destroy();
  }
  openProjectsDocs.clear();
}

/**
 * Get the count of open documents.
 */
export function getOpenDocumentCount(): number {
  return openNotes.size + openFolderTrees.size + openProjectsDocs.size;
}

/**
 * Extract tags from text content.
 * Tags are words prefixed with # (e.g., #project, #work)
 *
 * @param text - The text content to extract tags from
 * @returns Array of tag strings (without the # prefix)
 */
export function extractTags(text: string): string[] {
  return _extractTags(text);
}

/**
 * Build a folder path from a folder ID and folder list.
 * Returns the path as a string with folders separated by " / "
 *
 * @param folderId - The ID of the folder
 * @param folders - Array of folder info objects
 * @returns Folder path string (e.g., "Work / Projects / 2024")
 */
export function buildFolderPath(folderId: string, folders: FolderInfo[]): string {
  return _buildFolderPath(folderId, folders);
}

/**
 * Get the full folder path for a note, including the storage directory name.
 * Returns null if there's no path to display.
 *
 * @param folderId - The folder ID for the note (or null for root)
 * @param sdName - The storage directory name (or undefined)
 * @param folders - Array of folder info objects
 * @returns Full path string or null (e.g., "My Notes / Work / Projects")
 */
export function getFolderPathForNote(
  folderId: string | null,
  sdName: string | undefined,
  folders: FolderInfo[]
): string | null {
  return _getFolderPathForNote(folderId, sdName, folders);
}

/**
 * Get the folder ID for the Recently Deleted virtual folder.
 * In single SD mode, returns "recently-deleted".
 * In multi-SD mode, returns "recently-deleted:{sdId}".
 *
 * @param sdId - Optional Storage Directory ID for multi-SD mode
 * @returns The folder ID for the Recently Deleted folder
 */
export function getRecentlyDeletedFolderId(sdId: string | undefined): string {
  console.log('[ios-bridge] getRecentlyDeletedFolderId called with sdId:', sdId);
  const result = _getRecentlyDeletedFolderId(sdId);
  console.log('[ios-bridge] getRecentlyDeletedFolderId returning:', result);
  return result;
}

/**
 * Check if a folder ID represents a Recently Deleted virtual folder.
 *
 * @param folderId - The folder ID to check
 * @returns True if this is a Recently Deleted folder ID
 */
export function isRecentlyDeletedFolder(folderId: string): boolean {
  return _isRecentlyDeletedFolder(folderId);
}
