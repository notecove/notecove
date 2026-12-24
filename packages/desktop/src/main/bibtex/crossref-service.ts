/**
 * CrossRef API Service
 *
 * Resolves a DOI to bibliographic metadata using the CrossRef public works API.
 * https://api.crossref.org/works/{doi}
 *
 * Called from the DOI detection handler when the user pastes a DOI.
 * Returns null on any error (network failure, 404, malformed response).
 */

import type { ReferenceType } from '@notecove/shared';
import type { CrossRefResult } from '../../preload/types/bibtex-types';
export type { CrossRefResult } from '../../preload/types/bibtex-types';

/** Maps CrossRef work types to NoteCove reference types */
const TYPE_MAP: Record<string, ReferenceType> = {
  'journal-article': 'article',
  book: 'book',
  'book-chapter': 'book',
  'edited-book': 'book',
  monograph: 'book',
  'proceedings-article': 'inproceedings',
  'paper-conference': 'inproceedings',
  dissertation: 'phdthesis',
  report: 'techreport',
  'report-component': 'techreport',
  dataset: 'misc',
  'posted-content': 'misc',
  component: 'misc',
  'reference-entry': 'misc',
  'journal-issue': 'misc',
  grant: 'misc',
  proceedings: 'misc',
  journal: 'misc',
  other: 'misc',
};

function mapType(crossrefType: string): ReferenceType {
  return TYPE_MAP[crossrefType] ?? 'misc';
}

/** Format a CrossRef author object to "First Last" string */
function formatAuthor(a: { given?: string; family?: string; name?: string }): string {
  if (a.name) return a.name;
  const parts = [a.given, a.family].filter(Boolean);
  return parts.join(' ');
}

/** Extract year from CrossRef date-parts array */
function extractYear(published?: { 'date-parts'?: number[][] } | null): number | null {
  const parts = published?.['date-parts']?.[0];
  if (!parts || parts.length === 0) return null;
  const year = parts[0];
  return typeof year === 'number' ? year : null;
}

/**
 * Derive a citekey from first author family name and year.
 * Falls back to first word of title if no authors.
 */
function suggestCitekey(authors: string[], title: string, year: number | null): string {
  const yearStr = year ? String(year) : '';
  const firstAuthor = authors[0];
  let base: string;
  if (firstAuthor) {
    // authors are "First Last" — take the last word
    const parts = firstAuthor.trim().split(/\s+/);
    base = (parts[parts.length - 1] ?? firstAuthor).toLowerCase();
  } else {
    // no authors — use first non-article word of title
    const ARTICLES = new Set(['the', 'a', 'an']);
    const words = title
      .trim()
      .split(/\s+/)
      .map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, ''));
    base = words.find((w) => w.length > 0 && !ARTICLES.has(w)) ?? 'unknown';
  }
  // strip non-alphanumeric
  return base.replace(/[^a-z0-9]/g, '') + yearStr;
}

/** Strip a DOI URL prefix if present, returning just the bare DOI */
function normalizeDOI(doi: string): string {
  return doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').trim();
}

/** Strip XML/JATS tags from a string (e.g. CrossRef abstract markup) */
function stripXmlTags(text: string): string {
  return text.replace(/<[^>]+>/g, '').trim();
}

/**
 * Look up a DOI via the CrossRef API.
 * Returns null on any failure (network error, not found, parse error).
 */
export async function lookupDOI(rawDoi: string): Promise<CrossRefResult | null> {
  const doi = normalizeDOI(rawDoi);
  const url = `https://api.crossref.org/works/${doi}`;

  let data: Record<string, unknown>;
  try {
    const resp = await fetch(url, {
      headers: {
        'User-Agent': 'NoteCove/1.0 (https://notecove.app; mailto:support@notecove.app)',
      },
    });
    if (!resp.ok) return null;
    data = (await resp.json()) as Record<string, unknown>;
  } catch {
    return null;
  }

  try {
    const msg = data['message'] as Record<string, unknown>;
    if (!msg) return null;

    const title =
      (Array.isArray(msg['title']) ? (msg['title'] as string[])[0] : (msg['title'] as string)) ??
      '';

    const rawAuthors = Array.isArray(msg['author'])
      ? (msg['author'] as Array<{ given?: string; family?: string; name?: string }>)
      : [];
    const authors = rawAuthors.map(formatAuthor).filter(Boolean);

    const year = extractYear(msg['published'] as { 'date-parts'?: number[][] } | null | undefined);

    const containerTitle = Array.isArray(msg['container-title'])
      ? ((msg['container-title'] as string[])[0] ?? '')
      : ((msg['container-title'] as string) ?? '');

    const abstract = stripXmlTags((msg['abstract'] as string | undefined) ?? '');
    const resultUrl = (msg['URL'] as string | undefined) ?? `https://doi.org/${doi}`;
    const type = mapType((msg['type'] as string | undefined) ?? '');

    return {
      doi,
      title,
      authors,
      year,
      journal: containerTitle,
      abstract,
      url: resultUrl,
      type,
      suggestedCitekey: suggestCitekey(authors, title, year),
    };
  } catch {
    return null;
  }
}
