/**
 * Emoji Shortcode Replacer
 *
 * Plain-text utility that replaces :shortcode: patterns with Unicode emoji characters.
 * Used for contexts where React rendering isn't available (e.g., document.title).
 *
 * Only replaces Unicode emojis — custom emojis (which need <img> tags) are left as-is.
 */

import type { EmojiRegistry } from './emoji-registry';

const EMOJI_SHORTCODE_PATTERN = /:([^\s:]+):/g;

/**
 * Replace emoji shortcodes with their Unicode characters in plain text.
 *
 * @param text - Input text potentially containing :shortcode: patterns
 * @param registry - Emoji registry to look up shortcodes
 * @returns Text with Unicode emoji shortcodes replaced by actual emoji characters
 */
export function replaceEmojiShortcodes(text: string, registry: EmojiRegistry): string {
  if (!text) return text;

  return text.replace(new RegExp(EMOJI_SHORTCODE_PATTERN.source, 'g'), (match, shortcode) => {
    const emoji = registry.get(shortcode as string);
    if (emoji?.unicode) {
      return emoji.unicode;
    }
    // Leave custom emojis and unknown shortcodes as-is
    return match;
  });
}
