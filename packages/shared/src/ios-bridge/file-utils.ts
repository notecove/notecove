/**
 * iOS Bridge File Utilities
 *
 * File I/O wrappers and filename parsing utilities.
 */

import { base64ToUint8Array, uint8ArrayToBase64 } from './utils.js';

// Declare global Swift file I/O functions
declare global {
  function _swiftReadFile(path: string): string | null;
  function _swiftWriteFile(path: string, base64Data: string): boolean;
  function _swiftDeleteFile(path: string): boolean;
  function _swiftListFiles(directory: string, pattern: string | null): string[];
  function _swiftFileExists(path: string): boolean;
  function _swiftCreateDirectory(path: string): boolean;
}

/**
 * Parse a log filename to extract components.
 * Supports both formats:
 * - New dot format: {profileId}.{instanceId}.{timestamp}.crdtlog
 * - Old underscore format: {profileId}_{instanceId}_{timestamp}.crdtlog
 */
export function parseLogFilenameHelper(
  filename: string
): { profileId: string | null; instanceId: string; timestamp: number } | null {
  // Strip .zst suffix if present (compressed log files)
  const baseName = filename.endsWith('.zst') ? filename.slice(0, -4) : filename;

  // Try new dot format first: {profileId}.{instanceId}.{timestamp}.crdtlog
  const dotMatch = baseName.match(/^(.+)\.([^.]+)\.(\d+)\.crdtlog$/);
  if (dotMatch && dotMatch[1] && dotMatch[2] && dotMatch[3]) {
    return {
      profileId: dotMatch[1],
      instanceId: dotMatch[2],
      timestamp: parseInt(dotMatch[3], 10),
    };
  }

  // Try old underscore format: {instanceId}_{timestamp}.crdtlog (no profileId)
  // or {profileId}_{instanceId}_{timestamp}.crdtlog
  const underscoreMatch = baseName.match(/^(.+)_(\d+)\.crdtlog$/);
  if (underscoreMatch && underscoreMatch[1] && underscoreMatch[2]) {
    const prefix = underscoreMatch[1];
    const timestamp = parseInt(underscoreMatch[2], 10);

    // Check if prefix contains underscore (has profileId)
    const lastUnderscore = prefix.lastIndexOf('_');
    if (lastUnderscore > 0) {
      return {
        profileId: prefix.substring(0, lastUnderscore),
        instanceId: prefix.substring(lastUnderscore + 1),
        timestamp,
      };
    }

    // No underscore in prefix, entire prefix is instanceId
    return {
      profileId: null,
      instanceId: prefix,
      timestamp,
    };
  }

  return null;
}

/**
 * Read a file from the file system
 * @param path Absolute path to the file
 * @returns File contents as Uint8Array, or null if file doesn't exist
 */
export function readFile(path: string): Uint8Array | null {
  const base64 = _swiftReadFile(path);
  if (!base64) {
    return null;
  }
  return base64ToUint8Array(base64);
}

/**
 * Write a file to the file system (atomic write)
 * @param path Absolute path to the file
 * @param data File contents
 * @returns true on success, false on failure
 */
export function writeFile(path: string, data: Uint8Array): boolean {
  const base64 = uint8ArrayToBase64(data);
  return _swiftWriteFile(path, base64);
}

/**
 * Delete a file from the file system
 * @param path Absolute path to the file
 * @returns true on success, false on failure
 */
export function deleteFile(path: string): boolean {
  return _swiftDeleteFile(path);
}

/**
 * List files in a directory, optionally filtered by pattern
 * @param directory Absolute path to the directory
 * @param pattern Optional glob pattern (e.g., "*.yjson")
 * @returns Array of absolute file paths
 */
export function listFiles(directory: string, pattern?: string): string[] {
  return _swiftListFiles(directory, pattern ?? null);
}

/**
 * Check if a file exists
 * @param path Absolute path to check
 * @returns true if file exists, false otherwise
 */
export function fileExists(path: string): boolean {
  return _swiftFileExists(path);
}

/**
 * Create a directory (with intermediate directories)
 * @param path Absolute path to the directory
 * @returns true on success, false on failure
 */
export function createDirectory(path: string): boolean {
  return _swiftCreateDirectory(path);
}
