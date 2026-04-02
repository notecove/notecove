/**
 * Emoticon → Emoji Shortcode Map
 *
 * Maps typed emoticon patterns (e.g. :) :-D D:) to their emoji shortcodes.
 * Used by the editor's auto-replace input rules to convert emoticons to
 * :shortcode: text, which the emoji decoration system then renders visually.
 *
 * Patterns are space-triggered: they match the emoticon followed by a space
 * at the end of the current block text (TipTap InputRule convention).
 *
 * Shortcodes are stored WITHOUT surrounding colons; the extension wraps them
 * as :shortcode: when inserting into the document.
 */

export interface EmoticonRule {
  /** Regex that matches the emoticon + trailing space at end of text */
  pattern: RegExp;
  /** Emoji shortcode without surrounding colons, e.g. "grinning" */
  shortcode: string;
}

/**
 * Ordered list of emoticon replacement rules.
 *
 * Ordering matters: more specific patterns (e.g. :-D) must not shadow
 * less specific ones since each pattern is independent, but overlapping
 * patterns for the same emoticon family are merged into one regex.
 *
 * Word-boundary note: D: and XD use a negative lookbehind (?<![A-Za-z0-9])
 * to avoid firing inside words (e.g. "ID: " or "aXD ").
 */
export const EMOTICON_RULES: EmoticonRule[] = [
  // :) and :-)  →  🙂
  {
    pattern: /:-?\) $/,
    shortcode: 'slightly_smiling_face',
  },
  // :D and :-D  →  😀
  {
    pattern: /:-?D $/,
    shortcode: 'grinning',
  },
  // :( and :-(  →  😞
  {
    pattern: /:-?\( $/,
    shortcode: 'disappointed',
  },
  // D:  →  😧  (requires non-alphanumeric before D to avoid "ID: " etc.)
  {
    pattern: /(?<![A-Za-z0-9])D: $/,
    shortcode: 'anguished',
  },
  // ;) and ;-)  →  😉
  {
    pattern: /;-?\) $/,
    shortcode: 'wink',
  },
  // :P and :-P  →  😛
  {
    pattern: /:-?P $/,
    shortcode: 'face_with_tongue',
  },
  // :/ and :-/  →  😕
  {
    pattern: /:-?\/ $/,
    shortcode: 'confused',
  },
  // <3  →  ❤️
  {
    pattern: /<3 $/,
    shortcode: 'heart',
  },
  // XD  →  😆  (requires non-alphanumeric before X to avoid "aXD " etc.)
  {
    pattern: /(?<![A-Za-z0-9])XD $/,
    shortcode: 'laughing',
  },
];
