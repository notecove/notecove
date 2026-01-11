/**
 * Note Slug System
 *
 * Implements short, human-readable slugs for note identification.
 * Slugs are formatted as: note-{uniquePrefix}
 *
 * Example: "note-JVU"
 * - "note-" is a fixed prefix to identify notes
 * - "JVU" is the first 3+ characters of the base64url-encoded UUID
 *
 * Unlike task slugs which include a project prefix, note slugs use a
 * universal "note-" prefix since notes are not scoped to projects.
 */

import type { UUID } from '../types';
import { normalizeUuid, compactToUuid, isCompactUuid } from './uuid-encoding';

/**
 * Fixed prefix for all note slugs
 */
export const NOTE_SLUG_PREFIX = 'note';

/**
 * Minimum unique prefix length for note slugs
 */
export const NOTE_MIN_PREFIX_LENGTH = 3;

/**
 * Full base64url UUID length (without dashes)
 */
const FULL_ENCODED_ID_LENGTH = 22;

/**
 * Formatted note slug with display options
 */
export interface FormattedNoteSlug {
  /** Full slug with colon separator (e.g., "note-abc:defghijklmnopqrs") */
  full: string;
  /** Short slug (e.g., "note-abc") */
  short: string;
  /** Unique prefix portion (e.g., "abc") */
  uniquePrefix: string;
  /** Remaining portion after unique prefix (e.g., "defghijklmnopqrs") */
  rest: string;
}

/**
 * Result of parsing a note slug string
 */
export interface ParsedNoteSlug {
  /** The portion of the encoded ID that was provided */
  partialId: string;
  /** True if the full 22-char ID was provided */
  isComplete: boolean;
}

/**
 * Format a note slug for display
 *
 * @param noteId - The note's UUID
 * @param uniquePrefixLength - Length of the unique prefix (minimum 3)
 * @returns Formatted slug with full, short, and component parts
 */
export function formatNoteSlug(noteId: UUID, uniquePrefixLength: number): FormattedNoteSlug {
  const encoded = normalizeUuid(noteId);
  const prefixLen = Math.max(NOTE_MIN_PREFIX_LENGTH, uniquePrefixLength);
  const uniquePrefix = encoded.substring(0, prefixLen);
  const rest = encoded.substring(prefixLen);

  return {
    full: `${NOTE_SLUG_PREFIX}-${uniquePrefix}:${rest}`,
    short: `${NOTE_SLUG_PREFIX}-${uniquePrefix}`,
    uniquePrefix,
    rest,
  };
}

/**
 * Parse a note slug string into its components
 *
 * Accepts multiple formats:
 * - "note-abc" (short)
 * - "note-abc:defghijk..." (with colon)
 * - "note-abcdefghijk..." (without colon, if full length)
 *
 * @param slug - The slug string to parse
 * @returns Parsed components, or null if invalid format
 */
export function parseNoteSlug(slug: string): ParsedNoteSlug | null {
  // Match: note-id or note-id:rest
  // id: base64url characters (A-Za-z0-9_-)
  const match = slug.match(/^note-([A-Za-z0-9_-]+)(?::([A-Za-z0-9_-]*))?$/i);
  if (!match) {
    return null;
  }

  const [, firstPart, secondPart] = match;
  const partialId = secondPart !== undefined ? firstPart + secondPart : firstPart;

  // Validate that the partial ID only contains valid base64url characters
  if (!/^[A-Za-z0-9_-]+$/.test(partialId)) {
    return null;
  }

  // Check if it's the full 22-char ID
  const isComplete = partialId.length === FULL_ENCODED_ID_LENGTH;

  // If it's supposedly complete, validate it can be decoded
  if (isComplete && !isCompactUuid(partialId)) {
    return null;
  }

  return {
    partialId,
    isComplete,
  };
}

/**
 * Convert a parsed note slug to a full UUID (if complete)
 *
 * @param parsed - The parsed slug
 * @returns The full UUID, or null if the slug is incomplete
 */
export function parsedNoteSlugToUuid(parsed: ParsedNoteSlug): UUID | null {
  if (!parsed.isComplete) {
    return null;
  }
  try {
    return compactToUuid(parsed.partialId);
  } catch {
    return null;
  }
}

/**
 * Check if a string looks like a note slug pattern (starts with "note-")
 *
 * @param str - String to check
 * @returns True if it matches the note slug pattern
 */
export function isNoteSlugPattern(str: string): boolean {
  return /^note-[A-Za-z0-9_-]+/i.test(str.trim());
}
