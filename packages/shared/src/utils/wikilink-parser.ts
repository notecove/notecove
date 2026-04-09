/**
 * Wikilink Parsing Utilities
 *
 * Parses wikilink syntax used in markdown files during import.
 * Format: [[Note Title]] or [[Note Title#Heading Text]]
 *
 * Note: This is different from inter-note link extraction (link-extractor.ts)
 * which works with internal EntityId-based links like [[note-id]] and [[note-id#h_abc]].
 */

/**
 * Parsed wikilink components
 */
export interface ParsedWikilink {
  /** The note title (before # if heading present) */
  noteTitle: string;
  /** The heading text (after # if present), or null */
  headingText: string | null;
  /** Whether this is a same-note heading link (starts with #) */
  isSameNoteLink: boolean;
}

/**
 * Regex pattern for matching wikilinks in markdown content
 *
 * Matches:
 * - [[Note Title]] - link to note
 * - [[Note Title#Heading Text]] - link to heading in note
 * - [[#Heading Text]] - same-note heading link
 *
 * Does NOT match internal EntityId-based links like [[abc123-...]] (those are handled by link-extractor)
 */
export const WIKILINK_PATTERN = /\[\[([^\]#]+)?(?:#([^\]]+))?\]\]/g;

/**
 * Parse a wikilink string into its components
 *
 * @param wikilinkText The full wikilink including brackets, e.g., "[[Note Title#Section]]"
 * @returns Parsed components, or null if invalid
 *
 * @example
 * parseWikilink('[[My Note]]')
 * // => { noteTitle: 'My Note', headingText: null, isSameNoteLink: false }
 *
 * @example
 * parseWikilink('[[My Note#Section 1]]')
 * // => { noteTitle: 'My Note', headingText: 'Section 1', isSameNoteLink: false }
 *
 * @example
 * parseWikilink('[[#Section 1]]')
 * // => { noteTitle: '', headingText: 'Section 1', isSameNoteLink: true }
 */
export function parseWikilink(wikilinkText: string): ParsedWikilink | null {
  if (!wikilinkText || typeof wikilinkText !== 'string') {
    return null;
  }

  const regex = new RegExp(WIKILINK_PATTERN.source, WIKILINK_PATTERN.flags);
  const match = regex.exec(wikilinkText);

  if (!match) {
    return null;
  }

  const noteTitle = (match[1] || '').trim();
  const headingText = match[2] ? match[2].trim() : null;

  // Same-note link: [[#Heading]] (no note title)
  const isSameNoteLink = !noteTitle && headingText !== null;

  // Must have either a note title or a heading
  if (!noteTitle && !headingText) {
    return null;
  }

  return {
    noteTitle,
    headingText,
    isSameNoteLink,
  };
}

/**
 * Extract all wikilinks from markdown text
 *
 * @param markdown The markdown content to search
 * @returns Array of parsed wikilinks found in the text
 *
 * @example
 * const text = 'See [[Note A]] and [[Note B#Section 1]] for details.';
 * extractWikilinks(text);
 * // => [
 * //   { noteTitle: 'Note A', headingText: null, isSameNoteLink: false },
 * //   { noteTitle: 'Note B', headingText: 'Section 1', isSameNoteLink: false }
 * // ]
 */
export function extractWikilinks(markdown: string): ParsedWikilink[] {
  if (!markdown || typeof markdown !== 'string') {
    return [];
  }

  const wikilinks: ParsedWikilink[] = [];
  const regex = new RegExp(WIKILINK_PATTERN.source, WIKILINK_PATTERN.flags);

  let match;
  while ((match = regex.exec(markdown)) !== null) {
    const noteTitle = (match[1] || '').trim();
    const headingText = match[2] ? match[2].trim() : null;

    // Same-note link: [[#Heading]] (no note title)
    const isSameNoteLink = !noteTitle && headingText !== null;

    // Must have either a note title or a heading
    if (!noteTitle && !headingText) {
      continue;
    }

    wikilinks.push({
      noteTitle,
      headingText,
      isSameNoteLink,
    });
  }

  return wikilinks;
}

/**
 * Check if text contains any wikilinks
 *
 * @param markdown The markdown content to check
 * @returns true if at least one valid wikilink is found
 */
export function hasWikilinks(markdown: string): boolean {
  if (!markdown || typeof markdown !== 'string') {
    return false;
  }

  // Use extractWikilinks to properly validate content
  const wikilinks = extractWikilinks(markdown);
  return wikilinks.length > 0;
}

/**
 * Check if a wikilink refers to a specific note title (case-insensitive)
 *
 * @param wikilink The parsed wikilink
 * @param targetTitle The title to match against
 * @returns true if the wikilink's note title matches the target (case-insensitive)
 */
export function wikilinkMatchesTitle(wikilink: ParsedWikilink, targetTitle: string): boolean {
  return wikilink.noteTitle.toLowerCase() === targetTitle.toLowerCase();
}
