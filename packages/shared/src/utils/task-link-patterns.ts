/**
 * Task Link Pattern Utilities
 *
 * Implements parsing and formatting for task link syntax in the editor.
 * Task links use the format: [[T:taskId|Title Text]]
 *
 * Examples:
 * - [[T:7zjn42r72k7cgzy589m7jy7f7f|Fix login bug]] - Base32 ID with title
 * - [[T:VQ6EAOKbQdSnFkRmVUQAAA|Update dashboard]] - Legacy Base64 ID with title
 *
 * The T: prefix distinguishes task links from inter-note links which use [[note-id|title]].
 * The title after the pipe is a snapshot at insertion time, used as fallback for deleted tasks.
 */

import type { EntityId } from '../types.js';
import { sanitizeLinkTitle } from './link-title.js';

/**
 * Parsed task link components
 */
export interface ParsedTaskLink {
  /** Full task ID (26-char Base32 or 22-char legacy Base64) */
  taskId: string;
  /** Task title at time of link insertion (fallback for deleted tasks) */
  title: string;
}

/**
 * Regex pattern for matching task links in text.
 *
 * Pattern: [[T:taskId|title]] or [[t:taskId|title]] (case-insensitive T)
 * - T: or t: - required prefix to distinguish from note links
 * - taskId: Base32 (26 chars, lowercase alphanumeric) or Base64url (22 chars) task ID
 * - |: pipe separator
 * - title: one or more characters (the task title, may contain pipes)
 *
 * Capture groups:
 * - Group 1: Task ID
 * - Group 2: Title text
 */
export const TASK_LINK_PATTERN = /\[\[[Tt]:([A-Za-z0-9_-]{22,26})\|([^\]]+(?:\][^\]]+)*)\]\]/g;

/**
 * Parse a task link string into its components.
 *
 * @param linkText The full link text including brackets, e.g., "[[T:taskId|Title]]"
 * @returns ParsedTaskLink with taskId and title, or null if invalid
 */
export function parseTaskLink(linkText: string): ParsedTaskLink | null {
  // Input validation
  if (!linkText || typeof linkText !== 'string') {
    return null;
  }

  // Create a non-global regex for single match
  const regex = /\[\[[Tt]:([A-Za-z0-9_-]{22,26})\|([^\]]+(?:\][^\]]+)*)\]\]/;
  const match = regex.exec(linkText);

  if (!match) {
    return null;
  }

  const [, taskId, title] = match;

  if (!taskId || !title) {
    return null;
  }

  return {
    taskId,
    title,
  };
}

/**
 * Check if a string is a valid task link syntax.
 *
 * @param str String to check
 * @returns true if it matches the task link pattern
 */
export function isTaskLink(str: string): boolean {
  if (!str || typeof str !== 'string') {
    return false;
  }

  const regex = /^\s*\[\[[Tt]:([A-Za-z0-9_-]{22,26})\|([^\]]+(?:\][^\]]+)*)\]\]\s*$/;
  return regex.test(str);
}

/**
 * Format a task link syntax string from components.
 *
 * @param taskId The full task ID (Base32 or legacy Base64)
 * @param title The task title to embed
 * @returns Formatted task link string, e.g., "[[T:taskId|Title]]"
 */
export function formatTaskLinkSyntax(taskId: string, title: string): string {
  return `[[T:${taskId}|${sanitizeLinkTitle(title)}]]`;
}

/**
 * Regex pattern for matching near-miss task links — structurally valid [[T:id|title]]
 * patterns where the ID is NOT a valid length (not 22 or 26 chars).
 *
 * These are links that look like they were meant to be task links but have a
 * malformed ID (e.g., 27 chars due to a slug processing error).
 *
 * Uses a negative lookahead to exclude IDs that are exactly 22 or 26 chars
 * (which would be valid Base64 or Base32 IDs).
 *
 * Capture groups:
 * - Group 1: The malformed task ID
 * - Group 2: Title text
 */
export const TASK_LINK_NEAR_MISS_PATTERN =
  /\[\[[Tt]:(?=[A-Za-z0-9_-])([A-Za-z0-9_-]{1,21}|[A-Za-z0-9_-]{23,25}|[A-Za-z0-9_-]{27,})\|([^\]]+(?:\][^\]]+)*)\]\]/g;

/**
 * Check if a string looks like a task link but has an invalid ID length.
 *
 * @param str String to check
 * @returns true if it matches the near-miss pattern (structurally valid but wrong ID length)
 */
export function isNearMissTaskLink(str: string): boolean {
  if (!str || typeof str !== 'string') {
    return false;
  }

  const regex =
    /^\s*\[\[[Tt]:(?=[A-Za-z0-9_-])([A-Za-z0-9_-]{1,21}|[A-Za-z0-9_-]{23,25}|[A-Za-z0-9_-]{27,})\|([^\]]+(?:\][^\]]+)*)\]\]\s*$/;
  return regex.test(str);
}

/**
 * Extract all task link task IDs from text.
 *
 * @param text Plain text content
 * @returns Array of unique task IDs that are linked to
 */
export function extractTaskLinks(text: string): EntityId[] {
  if (text === null || text === undefined || typeof text !== 'string') {
    return [];
  }

  const taskIds = new Set<EntityId>();
  const regex = new RegExp(TASK_LINK_PATTERN.source, TASK_LINK_PATTERN.flags);

  let match;
  while ((match = regex.exec(text)) !== null) {
    const id = match[1];
    if (!id) continue;
    taskIds.add(id);
  }

  return Array.from(taskIds);
}
