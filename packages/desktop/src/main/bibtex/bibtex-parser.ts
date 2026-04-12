/**
 * BibTeX Parser
 *
 * Converts BibTeX entries to NoteCove reference records using
 * bibtex-parse for lightweight, dependency-free BibTeX parsing.
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const bibtexParse = require('bibtex-parse') as {
  entries: (input: string) => BibtexEntry[];
};

interface BibtexEntry {
  key: string;
  type: string;
  [field: string]: string;
}

import type { ReferenceTypeValue } from '../../renderer/src/types/electron/reference-types';

export interface ParsedReference {
  citekey: string;
  type: ReferenceTypeValue;
  title: string;
  authors: string[];
  year: number | undefined;
  abstract: string;
  journal: string;
  doi: string;
  url: string;
}

/**
 * BibTeX type → NoteCove type mapping.
 * Unknown types fall back to 'misc'.
 */
const TYPE_MAP: Record<string, ReferenceTypeValue> = {
  article: 'article',
  book: 'book',
  booklet: 'book',
  inbook: 'book',
  incollection: 'book',
  inproceedings: 'inproceedings',
  conference: 'inproceedings',
  phdthesis: 'phdthesis',
  mastersthesis: 'phdthesis',
  thesis: 'phdthesis',
  techreport: 'techreport',
  report: 'techreport',
  manual: 'misc',
  misc: 'misc',
  unpublished: 'misc',
  online: 'misc',
  software: 'misc',
  dataset: 'misc',
  electronic: 'misc',
};

function normalizeType(bibType: string): ReferenceTypeValue {
  return TYPE_MAP[bibType.toLowerCase()] ?? 'misc';
}

/**
 * Format a single BibTeX author string (from "Last, First" or "First Last")
 * to "First Last" display format.
 */
function formatAuthor(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Check for "Last, First" format
  const commaIdx = trimmed.indexOf(',');
  if (commaIdx !== -1) {
    const last = trimmed.slice(0, commaIdx).trim();
    const first = trimmed.slice(commaIdx + 1).trim();
    if (first) return `${first} ${last}`;
    return last;
  }

  return trimmed;
}

/**
 * Split BibTeX author field (separated by " and ") and format each name.
 */
function parseAuthors(authorField: string | undefined): string[] {
  if (!authorField) return [];
  return authorField
    .split(/\s+and\s+/i)
    .map(formatAuthor)
    .filter(Boolean);
}

function getField(entry: BibtexEntry, ...fieldNames: string[]): string {
  for (const name of fieldNames) {
    const value = entry[name.toUpperCase()] ?? entry[name.toLowerCase()] ?? entry[name];
    if (value && typeof value === 'string') return value.trim();
  }
  return '';
}

/** Strip XML/JATS tags from abstract text */
function stripXmlTags(text: string): string {
  return text.replace(/<[^>]+>/g, '').trim();
}

function extractYear(entry: BibtexEntry): number | undefined {
  const yearStr = getField(entry, 'YEAR');
  if (!yearStr) return undefined;
  const parsed = parseInt(yearStr, 10);
  return isNaN(parsed) ? undefined : parsed;
}

function extractJournal(entry: BibtexEntry): string {
  return getField(entry, 'JOURNAL') || getField(entry, 'BOOKTITLE');
}

/**
 * Parse a BibTeX string and return an array of ParsedReference objects.
 * Entries that fail to parse are skipped (parse errors are non-fatal).
 */
export function parseBibTeX(input: string): ParsedReference[] {
  if (!input.trim()) return [];

  let rawEntries: BibtexEntry[];
  try {
    rawEntries = bibtexParse.entries(input);
  } catch {
    return [];
  }

  return rawEntries
    .filter((entry) => entry.key && entry.type)
    .map(
      (entry): ParsedReference => ({
        citekey: entry.key,
        type: normalizeType(entry.type),
        title: getField(entry, 'TITLE'),
        authors: parseAuthors(getField(entry, 'AUTHOR') || undefined),
        year: extractYear(entry),
        abstract: stripXmlTags(getField(entry, 'ABSTRACT')),
        journal: extractJournal(entry),
        doi: getField(entry, 'DOI'),
        url: getField(entry, 'URL'),
      })
    );
}
