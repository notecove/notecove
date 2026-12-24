/**
 * DOI Detector
 *
 * Extracts Digital Object Identifiers (DOIs) from extracted PDF text.
 * DOIs can appear in several forms:
 *   - Plain: 10.1234/suffix
 *   - With prefix: doi:10.1234/suffix
 *   - As URL: https://doi.org/10.1234/suffix
 *             http://dx.doi.org/10.1234/suffix
 */

/**
 * Regex matching a DOI suffix (the "10.xxxx/..." part).
 * Captures the registrant code (4+ digits) and suffix (any non-whitespace chars
 * except trailing sentence punctuation).
 */
const DOI_SUFFIX_PATTERN = /\b(10\.\d{4,}\/[^\s,;:!?)\]>'"]+)/g;

/** Prefixes that may precede a DOI suffix in text */
const URL_PREFIXES = [/https?:\/\/(?:dx\.)?doi\.org\//i, /doi:/i];

/**
 * Extract all DOIs from a block of text.
 * Returns normalized, deduplicated DOIs (no prefix, lowercased).
 */
export function extractDois(text: string): string[] {
  const found = new Set<string>();

  let match: RegExpExecArray | null;
  // Reset lastIndex since we reuse the global regex
  DOI_SUFFIX_PATTERN.lastIndex = 0;

  while ((match = DOI_SUFFIX_PATTERN.exec(text)) !== null) {
    const raw = match[1];
    if (!raw) continue;
    // Strip trailing sentence punctuation that got captured
    const doi = raw.replace(/[.,;:!?)>\]'"]+$/, '');
    found.add(doi.toLowerCase());
  }

  return Array.from(found);
}

/**
 * Normalize a DOI string to bare lowercase form (no prefix, no URL).
 * Accepts any of the common forms:
 *   - 10.1234/suffix
 *   - doi:10.1234/suffix
 *   - https://doi.org/10.1234/suffix
 *   - http://dx.doi.org/10.1234/suffix
 */
export function normalizeDoi(raw: string): string {
  let doi = raw.trim();
  for (const prefix of URL_PREFIXES) {
    doi = doi.replace(prefix, '');
  }
  return doi.toLowerCase();
}
