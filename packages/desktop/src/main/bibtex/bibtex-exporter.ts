/**
 * BibTeX Exporter
 *
 * Serializes NoteCove reference records to BibTeX format.
 * Called when references change to keep the watched .bib file in sync.
 */

import type { ReferenceType } from '@notecove/shared';
import type { ReferenceCache } from '../database/reference-repository';

/** BibTeX entry type for a given NoteCove reference type */
const ENTRY_TYPE: Record<ReferenceType, string> = {
  article: 'article',
  book: 'book',
  inproceedings: 'inproceedings',
  phdthesis: 'phdthesis',
  techreport: 'techreport',
  misc: 'misc',
};

function entryType(type: string): string {
  return ENTRY_TYPE[type as ReferenceType] ?? 'misc';
}

/**
 * Format a list of author names for BibTeX: joined with " and ".
 * Does NOT convert to "Last, First" — keeps display order for round-trip simplicity.
 */
function formatAuthors(authorsJson: string): string | null {
  let authors: string[];
  try {
    authors = JSON.parse(authorsJson) as string[];
  } catch {
    return null;
  }
  if (!authors.length) return null;
  return authors.join(' and ');
}

/** Emit a BibTeX field line if value is non-empty */
function field(name: string, value: string | null | undefined): string | null {
  if (!value) return null;
  return `  ${name} = {${value}}`;
}

/**
 * Serialize a single reference to a BibTeX entry string.
 */
function referenceToEntry(ref: ReferenceCache): string {
  const type = entryType(ref.type);
  const lines: (string | null)[] = [];

  lines.push(field('title', ref.title));

  const authors = formatAuthors(ref.authorsJson);
  if (authors) lines.push(field('author', authors));

  if (ref.year != null) lines.push(field('year', String(ref.year)));

  // Use booktitle for inproceedings, journal for others
  if (ref.journal) {
    const fieldName = ref.type === 'inproceedings' ? 'booktitle' : 'journal';
    lines.push(field(fieldName, ref.journal));
  }

  lines.push(field('abstract', ref.abstract || null));
  lines.push(field('doi', ref.doi || null));
  lines.push(field('url', ref.url || null));

  const body = lines.filter(Boolean).join(',\n');
  return `@${type}{${ref.citekey},\n${body}\n}`;
}

/**
 * Convert an array of reference cache records to a BibTeX file string.
 * Filters out deleted references. Returns empty string for empty input.
 */
export function referencesToBibTeX(refs: ReferenceCache[]): string {
  const active = refs.filter((r) => !r.deleted);
  if (!active.length) return '';
  return active.map(referenceToEntry).join('\n\n');
}
