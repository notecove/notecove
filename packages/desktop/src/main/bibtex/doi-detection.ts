/**
 * DOI Pattern Detection
 *
 * Utilities for detecting and normalizing DOIs in text.
 * Used by the paste-handler in the renderer and the IPC handler.
 */

/** Matches bare DOIs (10.NNNN/...) and doi.org URLs */
const DOI_PATTERN = /(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:)?(10\.\d{4,9}\/[^\s"'<>()[\]{}]+)/gi;

/**
 * Returns true if the entire string (trimmed) is a DOI or DOI URL.
 */
export function isDOI(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  const match = t.match(
    /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:)?(10\.\d{4,9}\/[^\s"'<>()[\]{}]+)$/i
  );
  return match !== null && (match[1]?.length ?? 0) > 0;
}

/**
 * Strip any DOI URL prefix from a string, returning the bare DOI.
 */
export function normalizeDOI(doi: string): string {
  return doi
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:/i, '');
}

/**
 * Extract all DOIs from a block of text.
 * Returns an array of normalized (bare) DOIs, deduplicated.
 */
export function detectDOIs(text: string): string[] {
  const seen = new Set<string>();
  const results: string[] = [];
  let match: RegExpExecArray | null;
  const re = new RegExp(DOI_PATTERN.source, 'gi');

  while ((match = re.exec(text)) !== null) {
    const raw = match[1];
    if (!raw) continue;
    // Trim trailing punctuation that may have been captured
    const doi = raw.replace(/[.,;:)}\]]+$/, '');
    const normalized = normalizeDOI(doi);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      results.push(normalized);
    }
  }

  return results;
}
