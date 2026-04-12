/**
 * Bibliography Formatter
 *
 * Formats a list of ReferenceRecord objects into a markdown bibliography section.
 * Supports APA, MLA, Chicago (bibliography), and numeric styles.
 *
 * Output format per entry (APA):
 *   **@citekey** — Last, F. (Year). *Title*. *Journal*. https://doi.org/DOI
 */

import type { ReferenceRecord } from '../crdt/reference-doc.js';

export type CitationStyle = 'apa' | 'mla' | 'chicago' | 'numeric';

// =============================================================================
// APA helpers
// =============================================================================

/**
 * Convert a "First Last" author string to APA "Last, F." abbreviated form.
 * Falls back to the original string if parsing fails.
 */
function formatAuthorAPA(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return '';

  const parts = trimmed.split(/\s+/);
  if (parts.length < 2) return trimmed;

  const family = parts[parts.length - 1];
  const given = parts.slice(0, parts.length - 1);
  const initials = given.map((p) => p[0]?.toUpperCase() + '.').join(' ');
  return `${family}, ${initials}`;
}

/**
 * Format an author list in APA style:
 *   1 author:  Smith, J.
 *   2 authors: Smith, J., & Jones, A.
 *   3+ authors: Smith, J., Jones, A., & Brown, C.
 */
function formatAuthorsAPA(authors: string[]): string {
  if (authors.length === 0) return '';
  const formatted = authors.map(formatAuthorAPA);
  if (formatted.length === 1) return formatted[0];
  const last = formatted[formatted.length - 1];
  const rest = formatted.slice(0, -1);
  return `${rest.join(', ')}, & ${last}`;
}

// =============================================================================
// MLA helpers
// =============================================================================

/**
 * Convert a "First Last" name to MLA "Last, First" form.
 * Only inverts the first author; subsequent authors stay "First Last".
 */
function invertNameMLA(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return '';
  const parts = trimmed.split(/\s+/);
  if (parts.length < 2) return trimmed;
  const family = parts[parts.length - 1];
  const given = parts.slice(0, parts.length - 1).join(' ');
  return `${family}, ${given}`;
}

/**
 * Format an author list in MLA style:
 *   First author inverted: "Last, First"
 *   Additional authors stay "First Last", joined with ", and "
 */
function formatAuthorsMLA(authors: string[]): string {
  if (authors.length === 0) return '';
  const first = invertNameMLA(authors[0]);
  if (authors.length === 1) return first;
  const rest = authors.slice(1);
  if (rest.length === 1) return `${first}, and ${rest[0]}`;
  // 3+ authors: "Last, First, Second Author, and Third Author"
  const allButLast = [first, ...rest.slice(0, -1)].join(', ');
  return `${allButLast}, and ${rest[rest.length - 1]}`;
}

// =============================================================================
// formatReference — dispatches on style
// =============================================================================

function formatReferenceAPA(ref: ReferenceRecord): string {
  const parts: string[] = [];

  const authors = formatAuthorsAPA(ref.authors);
  if (authors) parts.push(authors);

  const year = ref.year != null ? `(${ref.year})` : null;
  if (year) parts.push(year);

  const title = ref.title ? `*${ref.title}*` : null;
  if (title) parts.push(title);

  const journal = ref.journal ? `*${ref.journal}*` : null;
  if (journal) parts.push(journal);

  const link = ref.doi ? `<https://doi.org/${ref.doi}>` : ref.url ? `<${ref.url}>` : null;
  if (link) parts.push(link);

  const body = parts.join('. ').replace(/\.\s*\./g, '.');
  return `**@${ref.citekey}** — ${body}`;
}

function formatReferenceMLA(ref: ReferenceRecord): string {
  const parts: string[] = [];

  const authors = formatAuthorsMLA(ref.authors);
  if (authors) parts.push(authors);

  const title = ref.title ? `"${ref.title}"` : null;
  if (title) parts.push(title);

  const journal = ref.journal ? `*${ref.journal}*` : null;
  if (journal) parts.push(journal);

  const year = ref.year != null ? String(ref.year) : null;
  if (year) parts.push(`(${year})`);

  const link = ref.doi ? `doi:${ref.doi}` : ref.url ? ref.url : null;
  if (link) parts.push(link);

  const body = parts.join('. ').replace(/\.\s*\./g, '.');
  return `**@${ref.citekey}** — ${body}`;
}

function formatReferenceChicago(ref: ReferenceRecord): string {
  const parts: string[] = [];

  // Chicago bibliography: first author inverted, rest normal, "and" before last
  const authors = formatAuthorsMLA(ref.authors);
  if (authors) parts.push(authors);

  const title = ref.title ? `"${ref.title}"` : null;
  if (title) parts.push(title);

  if (ref.journal) {
    const journalPart = ref.year != null ? `*${ref.journal}*, ${ref.year}` : `*${ref.journal}*`;
    parts.push(journalPart);
  } else if (ref.year != null) {
    parts.push(String(ref.year));
  }

  const link = ref.doi ? `https://doi.org/${ref.doi}` : ref.url ? ref.url : null;
  if (link) parts.push(link);

  const body = parts.join('. ').replace(/\.\s*\./g, '.');
  return `**@${ref.citekey}** — ${body}`;
}

function formatReferenceNumeric(ref: ReferenceRecord, index: number): string {
  const parts: string[] = [];

  const authors = formatAuthorsAPA(ref.authors);
  if (authors) parts.push(authors);

  const year = ref.year != null ? `(${ref.year})` : null;
  if (year) parts.push(year);

  const title = ref.title ? `*${ref.title}*` : null;
  if (title) parts.push(title);

  const journal = ref.journal ? `*${ref.journal}*` : null;
  if (journal) parts.push(journal);

  const link = ref.doi ? `doi:${ref.doi}` : ref.url ? ref.url : null;
  if (link) parts.push(link);

  const body = parts.join('. ').replace(/\.\s*\./g, '.');
  return `${index}. ${body}`;
}

/**
 * Format a single reference in the given citation style.
 *
 * For numeric style, an index parameter is required; pass 0 when calling individually
 * (the index will show as 0 — prefer using formatBibliography for numeric lists).
 */
export function formatReference(
  ref: ReferenceRecord,
  style: CitationStyle = 'apa',
  index = 0
): string {
  switch (style) {
    case 'mla':
      return formatReferenceMLA(ref);
    case 'chicago':
      return formatReferenceChicago(ref);
    case 'numeric':
      return formatReferenceNumeric(ref, index);
    default:
      return formatReferenceAPA(ref);
  }
}

/**
 * Build a bibliography section from a list of references.
 *
 * @param references - The references to include (caller is responsible for ordering/filtering)
 * @param style - Citation style: 'apa' | 'mla' | 'chicago' | 'numeric'
 * @returns Markdown string for the bibliography section, or empty string if no references
 */
export function formatBibliography(
  references: ReferenceRecord[],
  style: CitationStyle = 'apa'
): string {
  if (references.length === 0) return '';

  const lines = references.map((ref, i) => formatReference(ref, style, i + 1));
  return `\n\n## References\n\n${lines.join('\n\n')}\n`;
}
