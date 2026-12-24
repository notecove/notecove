/**
 * Inter-Note Link Extraction Utilities
 *
 * Extracts inter-note links from note content.
 * Pattern: [[note-id|title]] where note-id is an entity ID (full UUID, compact, or Base32 format)
 * Also supports: [[note-id#heading-id|title]] for linking to headings
 * And: [[#heading-id|title]] for same-note heading links
 *
 * The title after the pipe is a snapshot at insertion time, used as fallback for deleted items.
 * Links are stored with embedded titles but displayed with live DB titles in the UI.
 */

import type { EntityId } from '../types.js';
import { normalizeNoteId } from './id-utils.js';
import { sanitizeLinkTitle } from './link-title.js';

/**
 * ID pattern components (reused across regexes)
 * Matches: full EntityId (36 chars), Base32 (26 chars), or compact EntityId (22 chars)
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
 * - Full EntityId: 8-4-4-4-12 hexadecimal characters (36 chars with dashes)
 * - Base32 ID: 26 lowercase alphanumeric chars
 * - Compact EntityId: 22 base64url characters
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
export function extractLinks(text: string): EntityId[] {
  // Input validation
  if (text === null || text === undefined || typeof text !== 'string') {
    return [];
  }

  const noteIds = new Set<EntityId>();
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

  // Also extract IDs from [[N:id|title]] format
  const noteRegex = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
  while ((match = noteRegex.exec(text)) !== null) {
    const id = match[1];
    if (!id) continue;
    const normalizedId = isFullUuidFormat(id) ? id.toLowerCase() : id;
    noteIds.add(normalizedId);
  }

  // Also extract note IDs from [[id#heading|title]] format.
  // LINK_PATTERN won't match these because '#' breaks the ID pattern.
  // match[1] is the note ID; absent for same-note [[#heading|title]] links, which we skip.
  const headingRegex = new RegExp(
    LINK_WITH_HEADING_PATTERN.source,
    LINK_WITH_HEADING_PATTERN.flags
  );
  while ((match = headingRegex.exec(text)) !== null) {
    const id = match[1];
    if (!id) continue; // same-note heading link — no inter-note target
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
  if (regex.test(text)) return true;

  // Also check for [[id#heading|title]] inter-note heading links.
  // Skip same-note [[#heading|title]] links (match[1] absent).
  const headingRegex = new RegExp(
    LINK_WITH_HEADING_PATTERN.source,
    LINK_WITH_HEADING_PATTERN.flags
  );
  let match;
  while ((match = headingRegex.exec(text)) !== null) {
    if (match[1]) return true;
  }
  return false;
}

/**
 * Regex pattern for matching [[N:id|title]] note link syntax, with an optional
 * #heading suffix: [[N:id#heading-id|title]].
 * This is an alias for the standard [[id|title]] / [[id#heading|title]] wikilink
 * format, mirroring the [[T:id|title]] task link convention.
 *
 * Supports N: and n: prefixes (case-insensitive).
 *
 * Capture groups:
 * - Group 1: Note ID
 * - Group 2: Heading ID (optional)
 * - Group 3: Title text
 */
export const NOTE_LINK_PATTERN = new RegExp(
  `\\[\\[[Nn]:(${ID_PATTERN})(?:#(${HEADING_PATTERN}))?\\|(${TITLE_PATTERN})\\]\\]`,
  'gi'
);

/**
 * Parsed note link result (for [[N:id|title]] / [[N:id#heading|title]] format)
 */
export interface ParsedNoteLink {
  noteId: string;
  headingId: string | null;
  title: string;
}

/**
 * Parse a [[N:id|title]] note link string into its components
 * @param linkText The full link text including brackets, e.g., "[[N:note-id|title]]" or "[[N:note-id#h_abc12xyz|title]]"
 * @returns ParsedNoteLink with noteId, headingId, and title, or null if invalid
 */
export function parseNoteLink(linkText: string): ParsedNoteLink | null {
  if (!linkText || typeof linkText !== 'string') {
    return null;
  }

  const regex = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
  const match = regex.exec(linkText);

  if (!match) {
    return null;
  }

  const noteId = match[1];
  const headingId = match[2] ?? null;
  const title = match[3];

  if (!noteId || !title) {
    return null;
  }

  // Normalize full UUIDs to lowercase; compact IDs keep case
  const normalizedNoteId = isFullUuidFormat(noteId) ? noteId.toLowerCase() : noteId;

  return { noteId: normalizedNoteId, headingId, title };
}

/**
 * Format a note ID and title into the [[N:id|title]] syntax
 * @param noteId The note ID
 * @param title The display title
 * @returns Formatted [[N:id|title]] string
 */
export function formatNoteLinkSyntax(noteId: string, title: string): string {
  return `[[N:${noteId}|${sanitizeLinkTitle(title)}]]`;
}

/**
 * Format a note ID and title into the bare [[id|title]] syntax (the canonical
 * inter-note link form; [[N:id|title]] is an alias for it)
 * @param noteId The note ID
 * @param title The display title
 * @returns Formatted [[id|title]] string
 */
export function formatNoteIdLinkSyntax(noteId: string, title: string): string {
  return `[[${noteId}|${sanitizeLinkTitle(title)}]]`;
}

/**
 * ID pattern for near-miss detection — matches alphanumeric strings that are
 * NOT valid ID lengths (not 22, 26, or 36-char UUID format).
 * Covers [[N:id|title]] near-misses. Does NOT include dashes to avoid
 * matching full UUIDs (36 chars with dashes) in bare [[id|title]] patterns.
 */
const NEAR_MISS_ID_PATTERN_NO_DASH = '([A-Za-z0-9_]{1,21}|[A-Za-z0-9_]{23,25}|[A-Za-z0-9_]{27,})';

/**
 * ID pattern for near-miss [[N:id|title]] — includes dashes since the N: prefix
 * already distinguishes these from full UUIDs in bare [[id|title]] links.
 */
const NEAR_MISS_ID_PATTERN_WITH_DASH =
  '([A-Za-z0-9_-]{1,21}|[A-Za-z0-9_-]{23,25}|[A-Za-z0-9_-]{27,})';

/**
 * Regex pattern for matching near-miss bare inter-note links [[id|title]]
 * where the ID is NOT a valid EntityId/Base32/compact format.
 *
 * Uses negative lookbehind to exclude [[T:...]] and [[N:...]] prefixed links.
 *
 * Capture groups:
 * - Group 1: The malformed note ID
 * - Group 2: Title text
 */
export const LINK_NEAR_MISS_PATTERN = new RegExp(
  `\\[\\[(?<![TtNn]:)${NEAR_MISS_ID_PATTERN_NO_DASH}\\|(${TITLE_PATTERN})\\]\\]`,
  'gi'
);

/**
 * Regex pattern for matching near-miss [[N:id|title]] note links
 * where the ID is NOT a valid EntityId/Base32/compact format.
 *
 * Capture groups:
 * - Group 1: The malformed note ID
 * - Group 2: Title text
 */
export const NOTE_LINK_NEAR_MISS_PATTERN = new RegExp(
  `\\[\\[[Nn]:${NEAR_MISS_ID_PATTERN_WITH_DASH}\\|(${TITLE_PATTERN})\\]\\]`,
  'gi'
);

/**
 * Check if a string looks like a bare inter-note link but has an invalid ID.
 */
export function isNearMissLink(str: string): boolean {
  if (!str || typeof str !== 'string') {
    return false;
  }
  // Also check it's not a valid link first
  const validRegex = new RegExp(
    `^\\s*\\[\\[(?<![TtNn]:)(${ID_PATTERN})\\|(${TITLE_PATTERN})\\]\\]\\s*$`,
    'i'
  );
  if (validRegex.test(str)) {
    return false;
  }
  const nearMissRegex = new RegExp(
    `^\\s*\\[\\[(?<![TtNn]:)${NEAR_MISS_ID_PATTERN_NO_DASH}\\|(${TITLE_PATTERN})\\]\\]\\s*$`,
    'i'
  );
  return nearMissRegex.test(str);
}

/**
 * Check if a string looks like a [[N:id|title]] note link but has an invalid ID.
 */
export function isNearMissNoteLink(str: string): boolean {
  if (!str || typeof str !== 'string') {
    return false;
  }
  const nearMissRegex = new RegExp(
    `^\\s*\\[\\[[Nn]:${NEAR_MISS_ID_PATTERN_WITH_DASH}\\|(${TITLE_PATTERN})\\]\\]\\s*$`,
    'i'
  );
  return nearMissRegex.test(str);
}
