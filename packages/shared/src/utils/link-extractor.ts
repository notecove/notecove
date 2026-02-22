/**
 * Inter-Note Link Extraction Utilities
 *
 * Extracts inter-note links from note content.
 * Pattern: [[note-id|title]] where note-id is a UUID (full, compact, or Base32 format)
 * Also supports: [[note-id#heading-id|title]] for linking to headings
 * And: [[#heading-id|title]] for same-note heading links
 *
 * The title after the pipe is a snapshot at insertion time, used as fallback for deleted items.
 * Links are stored with embedded titles but displayed with live DB titles in the UI.
 */

import type { UUID } from '../types.js';
import { normalizeNoteId } from './id-utils.js';

/**
 * ID pattern components (reused across regexes)
 * Matches: full UUID (36 chars), Base32 (26 chars), or compact UUID (22 chars)
 */
const ID_PATTERN =
  '(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{26}|[A-Za-z0-9_-]{22})';

/**
 * Heading ID pattern: h_XXXXXXXX (8 base64url characters after prefix)
 */
const HEADING_PATTERN = 'h_[A-Za-z0-9_-]{8}';

/**
 * Title pattern: one or more characters that aren't ]] (handles pipes in titles)
 * Uses the same approach as task links: [^\]]+(?:\][^\]])* matches everything
 * up to ]] while allowing single ] characters within the title.
 */
const TITLE_PATTERN = '[^\\]]+(?:\\][^\\]])*';

/**
 * Regex pattern for matching inter-note links with title.
 * Pattern: [[id|title]]
 *
 * Supports three ID formats:
 * - Full UUID: 8-4-4-4-12 hexadecimal characters (36 chars with dashes)
 * - Base32 ID: 26 lowercase alphanumeric chars
 * - Compact UUID: 22 base64url characters
 *
 * Requires |title segment (no backward compat with old [[id]] format).
 * Title is everything after the first | up to ]].
 *
 * Negative lookbehind (?<![Tt]:) prevents matching task links [[T:id|title]].
 *
 * Capture groups:
 * - Group 1: Note ID
 * - Group 2: Title text
 */
export const LINK_PATTERN = new RegExp(
  `\\[\\[(?<![Tt]:)(${ID_PATTERN})\\|(${TITLE_PATTERN})\\]\\]`,
  'gi'
);

/**
 * Regex pattern for matching inter-note links with optional heading and required title.
 *
 * Supports these formats:
 * - [[note-id|title]] - link to note (group 1: note-id, group 3: title)
 * - [[note-id#heading-id|title]] - link to heading (group 1: note-id, group 2: heading-id, group 3: title)
 * - [[#heading-id|title]] - same-note heading link (group 2: heading-id, group 3: title)
 *
 * All require |title segment.
 */
export const LINK_WITH_HEADING_PATTERN = new RegExp(
  `\\[\\[(?:(${ID_PATTERN}))?(?:#(${HEADING_PATTERN}))?\\|(${TITLE_PATTERN})\\]\\]`,
  'gi'
);

/**
 * Check if a string is a full UUID format (36 chars with dashes)
 */
function isFullUuidFormat(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

/**
 * Parsed link result
 */
export interface ParsedLink {
  noteId: string | null;
  headingId: string | null;
  title: string;
}

/**
 * Parse a link string into its components
 * @param linkText The full link text including brackets, e.g., "[[note-id|title]]" or "[[note-id#h_abc12xyz|title]]"
 * @returns ParsedLink with noteId, headingId, and title, or null if invalid
 */
export function parseLink(linkText: string): ParsedLink | null {
  if (!linkText || typeof linkText !== 'string') {
    return null;
  }

  const regex = new RegExp(LINK_WITH_HEADING_PATTERN.source, LINK_WITH_HEADING_PATTERN.flags);
  const match = regex.exec(linkText);

  if (!match) {
    return null;
  }

  const noteId = match[1];
  const headingId = match[2];
  const title = match[3];

  // Must have at least a note ID or a heading ID, and must have title
  if (!noteId && !headingId) {
    return null;
  }
  if (!title) {
    return null;
  }

  // Normalize note ID (full UUIDs and Base32 to lowercase, compact UUIDs keep case)
  const normalizedNoteId = normalizeNoteId(noteId ?? null);

  // Keep heading ID as-is (base64url is case-sensitive)
  const normalizedHeadingId = headingId ?? null;

  return {
    noteId: normalizedNoteId,
    headingId: normalizedHeadingId,
    title,
  };
}

/**
 * Extract heading ID from a link string
 * @param linkText The full link text including brackets
 * @returns The heading ID, or null if no heading
 */
export function extractHeadingFromLink(linkText: string): string | null {
  const parsed = parseLink(linkText);
  return parsed?.headingId ?? null;
}

/**
 * Check if a link is a same-note heading link (no note ID)
 * @param linkText The full link text including brackets
 * @returns true if this is a same-note link like [[#h_abc12xyz|title]]
 */
export function isSameNoteLink(linkText: string): boolean {
  const parsed = parseLink(linkText);
  return parsed !== null && parsed.noteId === null && parsed.headingId !== null;
}

/**
 * Extract all inter-note link note IDs from text
 * @param text Plain text content
 * @returns Array of unique note IDs that are linked to
 */
export function extractLinks(text: string): UUID[] {
  // Input validation
  if (text === null || text === undefined || typeof text !== 'string') {
    return [];
  }

  const noteIds = new Set<UUID>();
  const regex = new RegExp(LINK_PATTERN.source, LINK_PATTERN.flags);

  let match;
  while ((match = regex.exec(text)) !== null) {
    // Extract the ID from the capture group (match[1])
    const id = match[1];
    if (!id) continue;
    // Normalize full UUIDs to lowercase for consistency
    // Compact IDs are case-sensitive (base64url) so keep them as-is
    const normalizedId = isFullUuidFormat(id) ? id.toLowerCase() : id;
    noteIds.add(normalizedId);
  }

  return Array.from(noteIds);
}

/**
 * Check if text contains any inter-note links
 * @param text Plain text content
 * @returns true if text contains at least one inter-note link
 */
export function hasLinks(text: string): boolean {
  if (text === null || text === undefined || typeof text !== 'string') {
    return false;
  }

  const regex = new RegExp(LINK_PATTERN.source, LINK_PATTERN.flags);
  return regex.test(text);
}
