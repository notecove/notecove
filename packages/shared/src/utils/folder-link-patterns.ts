/**
 * Folder Link Pattern Utilities
 *
 * Implements parsing and formatting for folder link syntax in the editor.
 * Folder links use the format: [[F:folderId|path]]
 *
 * Examples:
 * - [[F:7zjn42r72k7cgzy589m7jy7f7f|Invoices]] - simple folder name
 * - [[F:7zjn42r72k7cgzy589m7jy7f7f|My SD / Work / Projects]] - full path with SD context
 *
 * The F: prefix distinguishes folder links from inter-note links ([[noteId|title]])
 * and task links ([[T:taskId|title]]).
 * The path after the pipe is a snapshot at insertion time, used as fallback for deleted folders.
 */

import { sanitizeLinkTitle } from './link-title.js';

/**
 * Parsed folder link components
 */
export interface ParsedFolderLink {
  /** Full folder ID (26-char Base32) */
  folderId: string;
  /** Folder path at time of link insertion (fallback for deleted folders) */
  path: string;
}

/**
 * Regex pattern for matching folder links in text.
 *
 * Pattern: [[F:folderId|path]] or [[f:folderId|path]] (case-insensitive F)
 * - F: or f: - required prefix to distinguish from note and task links
 * - folderId: Base32 (26 chars, lowercase alphanumeric)
 * - |: pipe separator
 * - path: one or more characters (the folder path, may contain pipes or slashes)
 *
 * Capture groups:
 * - Group 1: Folder ID
 * - Group 2: Path text
 */
export const FOLDER_LINK_PATTERN = /\[\[[Ff]:([a-z0-9]{26})\|([^\]]+(?:\][^\]]+)*)\]\]/g;

/**
 * Parse a folder link string into its components.
 *
 * @param linkText The full link text including brackets, e.g., "[[F:folderId|path]]"
 * @returns ParsedFolderLink with folderId and path, or null if invalid
 */
export function parseFolderLink(linkText: string): ParsedFolderLink | null {
  if (!linkText || typeof linkText !== 'string') {
    return null;
  }

  const regex = /\[\[[Ff]:([a-z0-9]{26})\|([^\]]+(?:\][^\]]+)*)\]\]/;
  const match = regex.exec(linkText);

  if (!match) {
    return null;
  }

  const [, folderId, path] = match;

  if (!folderId || !path) {
    return null;
  }

  return { folderId, path };
}

/**
 * Check if a string is a valid folder link syntax.
 *
 * @param str String to check
 * @returns true if it matches the folder link pattern
 */
export function isFolderLink(str: string): boolean {
  if (!str || typeof str !== 'string') {
    return false;
  }

  const regex = /^\s*\[\[[Ff]:([a-z0-9]{26})\|([^\]]+(?:\][^\]]+)*)\]\]\s*$/;
  return regex.test(str);
}

/**
 * Format a folder link syntax string from components.
 *
 * @param folderId The full folder ID (26-char Base32)
 * @param path The folder path to embed (typically "SD / Parent / Folder")
 * @returns Formatted folder link string, e.g., "[[F:folderId|path]]"
 */
export function formatFolderLinkSyntax(folderId: string, path: string): string {
  return `[[F:${folderId}|${sanitizeLinkTitle(path)}]]`;
}

/**
 * Extract all folder link folder IDs from text.
 *
 * @param text Plain text content
 * @returns Array of unique folder IDs that are linked to
 */
export function extractFolderLinks(text: string): string[] {
  if (text === null || text === undefined || typeof text !== 'string') {
    return [];
  }

  const folderIds = new Set<string>();
  const regex = new RegExp(FOLDER_LINK_PATTERN.source, FOLDER_LINK_PATTERN.flags);

  let match;
  while ((match = regex.exec(text)) !== null) {
    const id = match[1];
    if (!id) continue;
    folderIds.add(id);
  }

  return Array.from(folderIds);
}
