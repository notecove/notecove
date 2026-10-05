/**
 * Link Title Sanitization
 *
 * Titles embedded in [[...|title]] link syntax are terminated by "]]", and the link
 * patterns only tolerate a "]" inside a title when followed by exactly one other
 * character, so any "]" in a title can produce a link that doesn't parse.
 * The embedded title is only a fallback snapshot, so lightly altering it is fine.
 */

/**
 * Make a title safe to embed in link syntax:
 * - newlines collapse to a single space
 * - every "]" becomes the visually similar fullwidth "］" (U+FF3D)
 * - surrounding whitespace is trimmed
 * - a blank result becomes "Untitled"
 */
export function sanitizeLinkTitle(title: string): string {
  const sanitized = title
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .replace(/\]/g, '］')
    .trim();
  return sanitized || 'Untitled';
}
