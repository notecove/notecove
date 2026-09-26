/**
 * Task Slug System
 *
 * Implements JIRA-style slugs for human-readable task identification.
 * Slugs are formatted as: {projectSlugPrefix}-{uniquePrefix}:{rest}
 *
 * Example: "myproj-abc:defghijklmnopqrs"
 * - projectSlugPrefix: "myproj" (project's slug prefix)
 * - uniquePrefix: "abc" (minimum 3 chars, unique within project)
 * - rest: "defghijklmnopqrs" (remaining chars of base64url EntityId)
 *
 * The unique prefix length is calculated based on the number of tasks
 * in the project to ensure uniqueness while keeping slugs short.
 */

import type { EntityId } from '../types.js';
import { compactToUuid, isCompactUuid, normalizeUuid } from './uuid-encoding.js';
import { isValidBase32Id } from './id-generation.js';

/**
 * Parsed task slug components
 */
export interface TaskSlug {
  /** Project slug prefix (e.g., "myproj") */
  projectSlugPrefix: string;
  /** Full encoded EntityId (26-char Base32 or 22-char Base64 for legacy) */
  encodedId: string;
}

/**
 * Formatted slug with display options
 */
export interface FormattedSlug {
  /** Full slug with colon separator (e.g., "myproj-abc:defghijklmnopqrs") */
  full: string;
  /** Short slug (e.g., "myproj-abc") */
  short: string;
  /** Unique prefix portion (e.g., "abc") */
  uniquePrefix: string;
  /** Remaining portion after unique prefix (e.g., "defghijklmnopqrs") */
  rest: string;
}

/**
 * Result of parsing a slug string
 */
export interface ParsedSlug {
  /** Project slug prefix */
  projectSlugPrefix: string;
  /** The portion of the encoded ID that was provided */
  partialId: string;
  /** True if the full 22-char ID was provided */
  isComplete: boolean;
}

/**
 * Minimum unique prefix length
 */
export const MIN_UNIQUE_PREFIX_LENGTH = 3;

/**
 * Full encoded EntityId length (Base32 format)
 * Note: Legacy Base64 IDs are 22 chars, new Base32 IDs are 26 chars
 */
export const FULL_ENCODED_LENGTH = 26;

/**
 * Format a task slug for display
 *
 * @param projectSlugPrefix - The project's slug prefix (e.g., "myproj")
 * @param taskId - The task's EntityId
 * @param uniquePrefixLength - Length of the unique prefix (minimum 3)
 * @returns Formatted slug with full, short, and component parts
 */
export function formatTaskSlug(
  projectSlugPrefix: string,
  taskId: EntityId,
  uniquePrefixLength: number
): FormattedSlug {
  // normalizeUuid handles both full UUIDs (36 chars) and compact IDs (22 chars)
  const encoded = normalizeUuid(taskId);
  const prefixLen = Math.max(MIN_UNIQUE_PREFIX_LENGTH, uniquePrefixLength);
  const uniquePrefix = encoded.substring(0, prefixLen);
  const rest = encoded.substring(prefixLen);

  return {
    full: `${projectSlugPrefix}-${uniquePrefix}:${rest}`,
    short: `${projectSlugPrefix}-${uniquePrefix}`,
    uniquePrefix,
    rest,
  };
}

/**
 * Parse a slug string into its components
 *
 * Accepts multiple formats:
 * - "myproj-abc" (short)
 * - "myproj-abc:defghijk..." (with colon)
 * - "myproj-abcdefghijk..." (without colon, if full length)
 *
 * @param slug - The slug string to parse
 * @returns Parsed components, or null if invalid format
 */
export function parseTaskSlug(slug: string): ParsedSlug | null {
  // Match: prefix-id or prefix-id:rest (case-insensitive for prefix)
  // prefix: 1-10 chars of letters, numbers, underscores
  // id: base64url characters (A-Za-z0-9_-)
  const match = slug.match(/^([a-z0-9_]{1,10})-([A-Za-z0-9_-]+)(?::([A-Za-z0-9_-]*))?$/i);
  if (!match) {
    return null;
  }

  // Normalize project prefix to lowercase (project slugs are stored lowercase)
  const [, rawProjectSlugPrefix, firstPart, secondPart] = match;
  if (!rawProjectSlugPrefix || !firstPart) {
    return null;
  }

  const projectSlugPrefix = rawProjectSlugPrefix.toLowerCase();
  const partialId = secondPart !== undefined ? firstPart + secondPart : firstPart;

  // Validate that the partial ID only contains valid base64url characters
  if (!/^[A-Za-z0-9_-]+$/.test(partialId)) {
    return null;
  }

  // Check if it's the full 26-char ID
  const isComplete = partialId.length === FULL_ENCODED_LENGTH;

  // If it's supposedly complete, validate it's a valid ID format
  // Support both Base64 (22 chars, legacy) and Base32 (26 chars, current)
  if (isComplete && !isCompactUuid(partialId) && !isValidBase32Id(partialId)) {
    return null;
  }

  return {
    projectSlugPrefix,
    partialId,
    isComplete,
  };
}

/**
 * Convert a parsed slug to a full ID (if complete)
 * For Base32 IDs, returns the ID as-is since they're already in final form.
 * For Base64 compact UUIDs, converts back to full EntityId format.
 *
 * @param parsed - The parsed slug
 * @returns The ID (Base32 or full EntityId), or null if the slug is incomplete
 */
export function parsedSlugToUuid(parsed: ParsedSlug): EntityId | null {
  if (!parsed.isComplete) {
    return null;
  }
  // Base32 IDs are already in their final form, return as-is
  if (isValidBase32Id(parsed.partialId)) {
    return parsed.partialId;
  }
  // Base64 compact UUIDs can be converted back to full EntityId format
  try {
    return compactToUuid(parsed.partialId);
  } catch {
    return null;
  }
}

/**
 * Reconstruct a full task ID from a bare "uniquePrefix:rest" string with no
 * project prefix (e.g. copied from a displayed slug's `PROJECT-uniquePrefix:rest`
 * form after dropping the project prefix). Concatenating uniquePrefix + rest
 * (stripping the colon) always reconstructs the original encoded ID by
 * construction — see formatTaskSlug.
 *
 * @param str - Candidate string, expected to contain exactly one colon
 * @returns The reconstructed full ID if valid, or null otherwise
 */
export function stripBareIdColon(str: string): string | null {
  const parts = str.split(':');
  if (parts.length !== 2) {
    return null;
  }

  const [prefix, rest] = parts;
  if (!prefix || rest === undefined) {
    return null;
  }

  const reconstructed = prefix + rest;
  if (isValidBase32Id(reconstructed) || isCompactUuid(reconstructed)) {
    return reconstructed;
  }

  return null;
}

/**
 * Calculate the minimum unique prefix length needed for a set of encoded IDs
 *
 * This ensures that the prefix is unique for each task in the project.
 * The algorithm finds the shortest prefix that makes all IDs distinguishable.
 *
 * @param encodedIds - Array of 22-char base64url encoded UUIDs
 * @returns Minimum prefix length needed (at least MIN_UNIQUE_PREFIX_LENGTH)
 */
export function calculateUniquePrefixLength(encodedIds: string[]): number {
  if (encodedIds.length <= 1) {
    return MIN_UNIQUE_PREFIX_LENGTH;
  }

  // Sort IDs to make comparison easier (similar prefixes will be adjacent)
  const sorted = [...encodedIds].sort();

  let maxNeeded = MIN_UNIQUE_PREFIX_LENGTH;

  // Compare adjacent pairs to find longest common prefix
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (!a || !b) continue;

    // Find length of common prefix
    let commonLen = 0;
    const minLen = Math.min(a.length, b.length);
    while (commonLen < minLen && a[commonLen] === b[commonLen]) {
      commonLen++;
    }

    // We need at least commonLen + 1 to distinguish these two
    const needed = commonLen + 1;
    if (needed > maxNeeded) {
      maxNeeded = needed;
    }
  }

  // Cap at FULL_ENCODED_LENGTH (shouldn't happen in practice)
  return Math.min(maxNeeded, FULL_ENCODED_LENGTH);
}

/**
 * Calculate per-task unique prefix lengths for a set of encoded IDs.
 *
 * Unlike calculateUniquePrefixLength which returns a single project-wide value,
 * this returns a Map from each ID to its own minimum prefix length.
 * Only tasks that actually collide with neighbors get longer prefixes.
 *
 * @param encodedIds - Array of encoded task IDs
 * @returns Map from encodedId to its minimum unique prefix length
 */
export function calculatePerTaskPrefixLengths(encodedIds: string[]): Map<string, number> {
  const result = new Map<string, number>();

  if (encodedIds.length === 0) {
    return result;
  }

  if (encodedIds.length === 1) {
    const only = encodedIds[0];
    if (only) result.set(only, MIN_UNIQUE_PREFIX_LENGTH);
    return result;
  }

  // Sort IDs so similar prefixes are adjacent
  const sorted = [...encodedIds].sort();

  // For each ID, find the longest common prefix with its predecessor and successor
  for (let i = 0; i < sorted.length; i++) {
    const current = sorted[i];
    if (!current) continue;
    let maxCommon = 0;

    // Compare with predecessor
    if (i > 0) {
      const prev = sorted[i - 1];
      if (prev) {
        let commonLen = 0;
        const minLen = Math.min(current.length, prev.length);
        while (commonLen < minLen && current[commonLen] === prev[commonLen]) {
          commonLen++;
        }
        if (commonLen > maxCommon) {
          maxCommon = commonLen;
        }
      }
    }

    // Compare with successor
    if (i < sorted.length - 1) {
      const next = sorted[i + 1];
      if (next) {
        let commonLen = 0;
        const minLen = Math.min(current.length, next.length);
        while (commonLen < minLen && current[commonLen] === next[commonLen]) {
          commonLen++;
        }
        if (commonLen > maxCommon) {
          maxCommon = commonLen;
        }
      }
    }

    // Need maxCommon + 1 to distinguish, but at least MIN_UNIQUE_PREFIX_LENGTH
    const needed = Math.max(MIN_UNIQUE_PREFIX_LENGTH, maxCommon + 1);
    // Cap at full encoded length
    result.set(current, Math.min(needed, FULL_ENCODED_LENGTH));
  }

  return result;
}

/**
 * Format slugs for a batch of tasks using per-task prefix lengths.
 *
 * Each task gets the shortest prefix that uniquely identifies it within the project.
 * Tasks that don't collide with any other task use MIN_UNIQUE_PREFIX_LENGTH (3 chars).
 *
 * @param projectSlugPrefix - The project's slug prefix
 * @param tasks - Array of tasks with id and title
 * @returns Map from task ID to FormattedSlug
 */
export function formatTaskSlugs(
  projectSlugPrefix: string,
  tasks: Array<{ id: string; title: string }>
): Map<string, FormattedSlug> {
  const result = new Map<string, FormattedSlug>();

  if (tasks.length === 0) {
    return result;
  }

  const encodedTasks = tasks.map((task) => ({
    ...task,
    encodedId: normalizeUuid(task.id),
  }));

  const encodedIds = encodedTasks.map((t) => t.encodedId);
  const prefixLengths = calculatePerTaskPrefixLengths(encodedIds);

  for (const task of encodedTasks) {
    const prefixLen = prefixLengths.get(task.encodedId) ?? MIN_UNIQUE_PREFIX_LENGTH;
    result.set(task.id, formatTaskSlug(projectSlugPrefix, task.id, prefixLen));
  }

  return result;
}

/**
 * Interface for slug resolution result
 */
export interface SlugMatch {
  taskId: EntityId;
  title: string;
  slug: FormattedSlug;
}

/**
 * Result of resolving a partial slug
 */
export interface SlugResolutionResult {
  /** Resolution type */
  type: 'exact' | 'ambiguous' | 'not_found';
  /** Matching tasks (1 for exact, multiple for ambiguous, 0 for not_found) */
  matches: SlugMatch[];
}

/**
 * Create a slug matcher function for a project's tasks
 *
 * This is a factory function that creates a matcher for resolving
 * partial slugs to tasks within a project.
 *
 * @param projectSlugPrefix - The project's slug prefix
 * @param tasks - Array of tasks with id and title
 * @returns A function that resolves partial slugs
 */
export function createSlugMatcher(
  projectSlugPrefix: string,
  tasks: Array<{ id: EntityId; title: string }>
): (partialSlug: string) => SlugResolutionResult {
  // Pre-compute encoded IDs and per-task prefix lengths
  const encodedTasks = tasks.map((task) => ({
    ...task,
    encodedId: normalizeUuid(task.id),
  }));

  const slugMap = formatTaskSlugs(projectSlugPrefix, tasks);

  return (partialSlug: string): SlugResolutionResult => {
    const parsed = parseTaskSlug(partialSlug);

    if (!parsed) {
      return { type: 'not_found', matches: [] };
    }

    // Check if project prefix matches
    if (parsed.projectSlugPrefix !== projectSlugPrefix) {
      return { type: 'not_found', matches: [] };
    }

    // Find all tasks whose encoded ID starts with the partial ID
    const matches: SlugMatch[] = [];
    for (const task of encodedTasks) {
      if (task.encodedId.startsWith(parsed.partialId)) {
        matches.push({
          taskId: task.id,
          title: task.title,
          slug:
            slugMap.get(task.id) ??
            formatTaskSlug(projectSlugPrefix, task.id, MIN_UNIQUE_PREFIX_LENGTH),
        });
      }
    }

    if (matches.length === 0) {
      return { type: 'not_found', matches: [] };
    }

    if (matches.length === 1) {
      return { type: 'exact', matches };
    }

    return { type: 'ambiguous', matches };
  };
}

/**
 * Check if a string looks like a task slug pattern (prefix-id format)
 *
 * @param str - String to check
 * @returns True if it matches the task slug pattern
 */
export function isTaskSlugPattern(str: string): boolean {
  // Match: prefix-id format where prefix is 1-10 lowercase alphanumeric/underscore
  // and id is base64url characters
  return /^[a-z0-9_]{1,10}-[A-Za-z0-9_-]+$/i.test(str.trim());
}

/**
 * Check if a string looks like a raw base64url ID (for searching without project prefix)
 *
 * @param str - String to check
 * @returns True if it's purely base64url characters (potential task ID prefix)
 */
export function isBase64UrlPattern(str: string): boolean {
  const trimmed = str.trim();
  // Must be at least 1 character and at most 26 (full Base32 ID length)
  // Legacy Base64 IDs are 22 chars, new Base32 IDs are 26 chars
  if (trimmed.length === 0 || trimmed.length > 26) {
    return false;
  }
  // Must be valid base64url characters only
  return /^[A-Za-z0-9_-]+$/.test(trimmed);
}
