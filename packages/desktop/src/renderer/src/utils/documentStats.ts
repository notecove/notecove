/**
 * Document statistics utilities
 *
 * Pure functions for formatting numbers and calculating reading time,
 * used across the word count status bar and Note Info Window.
 */

export type NumberFormat = 'system' | 'commas' | 'periods';

/**
 * Formats a number according to the given format preference.
 *
 * - 'system': delegates to toLocaleString() using the OS/browser locale
 * - 'commas': always uses comma as thousands separator (e.g. 1,234)
 * - 'periods': always uses period as thousands separator (e.g. 1.234)
 */
export function formatNumber(n: number, format: NumberFormat): string {
  if (format === 'system') {
    return n.toLocaleString();
  }
  if (format === 'commas') {
    return n.toLocaleString('en-US');
  }
  // periods: many European locales use '.' as thousands separator
  // We use a fixed locale and then replace commas with periods to be
  // independent of the test environment's locale.
  return n.toLocaleString('en-US').replace(/,/g, '.');
}

/**
 * Calculates a human-readable reading time string.
 *
 * Returns '< 1 min read' for documents shorter than one minute at the given
 * wpm rate, otherwise 'X min read' (ceiling of the fractional minutes).
 *
 * @param wordCount  Number of words in the document
 * @param wpm        Reading speed in words-per-minute (e.g. 200)
 */
export function calculateReadingTime(wordCount: number, wpm: number): string {
  if (wordCount === 0 || wpm <= 0) return '< 1 min read';
  const minutes = wordCount / wpm;
  if (minutes < 1) return '< 1 min read';
  return `${Math.ceil(minutes)} min read`;
}
