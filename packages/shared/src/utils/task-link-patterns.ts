/**
 * Task Link Pattern Utilities
 *
 * Implements parsing and formatting for task link syntax in the editor.
 * Task links use the format: [[T:PROJECT-partialId]] or [[T:PROJECT-prefix:rest]]
 *
 * Examples:
 * - [[T:myproj-abc]] - short form with 3-char partial ID
 * - [[T:myproj-abc:defghijklmnopqrstuvwxy]] - full form with complete ID
 *
 * The T: prefix distinguishes task links from inter-note links which use [[note-id]].
 */

/**
 * Parsed task link components
 */
export interface ParsedTaskLink {
  /** Project slug prefix (e.g., "myproj") - always lowercase */
  projectSlugPrefix: string;
  /** Partial or full task ID (preserves case for base64url compatibility) */
  partialId: string;
  /** True if the full ID was provided (26 chars for Base32, 22 for legacy Base64) */
  isComplete: boolean;
}

/**
 * Regex pattern for matching task links in text.
 *
 * Pattern: [[T:prefix-id]] or [[t:prefix-id]] (case-insensitive T)
 * - T: or t: - required prefix to distinguish from note links
 * - prefix: 1-10 chars of letters, numbers, underscores (project slug prefix)
 * - id: base64url/base32 characters, optionally with colon separator
 *
 * Capture groups:
 * - Group 1: Full slug including prefix-id (e.g., "myproj-abc" or "myproj-abc:def...")
 */
export const TASK_LINK_PATTERN =
  /\[\[[Tt]:([a-zA-Z0-9_]{1,10}-[A-Za-z0-9_-]+(?::[A-Za-z0-9_-]*)?)\]\]/g;

/**
 * Full encoded UUID length (Base32 format)
 * Note: Legacy Base64 IDs are 22 chars, new Base32 IDs are 26 chars
 */
const FULL_ENCODED_LENGTH_BASE32 = 26;
const FULL_ENCODED_LENGTH_BASE64 = 22;

/**
 * Parse a task link string into its components.
 *
 * @param linkText The full link text including brackets, e.g., "[[T:myproj-abc]]"
 * @returns ParsedTaskLink with projectSlugPrefix and partialId, or null if invalid
 */
export function parseTaskLink(linkText: string): ParsedTaskLink | null {
  // Input validation
  if (!linkText || typeof linkText !== 'string') {
    return null;
  }

  // Create a non-global regex for single match
  const regex = /\[\[[Tt]:([a-zA-Z0-9_]{1,10})-([A-Za-z0-9_-]+)(?::([A-Za-z0-9_-]*))?\]\]/;
  const match = regex.exec(linkText);

  if (!match) {
    return null;
  }

  const [, rawProjectPrefix, firstPart, secondPart] = match;

  if (!rawProjectPrefix || !firstPart) {
    return null;
  }

  // Normalize project prefix to lowercase
  const projectSlugPrefix = rawProjectPrefix.toLowerCase();

  // Combine ID parts (firstPart + secondPart if present)
  const partialId = secondPart !== undefined ? firstPart + secondPart : firstPart;

  // Determine if this is a complete ID
  const isComplete =
    partialId.length === FULL_ENCODED_LENGTH_BASE32 ||
    partialId.length === FULL_ENCODED_LENGTH_BASE64;

  return {
    projectSlugPrefix,
    partialId,
    isComplete,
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

  // Create a non-global regex for testing
  const regex = /^\[\[[Tt]:[a-zA-Z0-9_]{1,10}-[A-Za-z0-9_-]+(?::[A-Za-z0-9_-]*)?\]\]$/;
  return regex.test(str.trim());
}

/**
 * Format a task link syntax string from components.
 *
 * @param projectSlugPrefix The project's slug prefix
 * @param partialOrFullId The partial or full task ID
 * @returns Formatted task link string, e.g., "[[T:myproj-abc]]"
 */
export function formatTaskLinkSyntax(projectSlugPrefix: string, partialOrFullId: string): string {
  // Normalize project prefix to lowercase
  const normalizedPrefix = projectSlugPrefix.toLowerCase();
  return `[[T:${normalizedPrefix}-${partialOrFullId}]]`;
}
