/**
 * Emoji Loader
 * Loads emojis from various sources (emojibase, custom packs)
 */

import { fetchFromCDN, fetchShortcodes } from 'emojibase';
import type { Emoji, EmojiPack, EmojiCategory } from './emoji-types';
import { EmojiRegistry } from './emoji-registry';

// Type for emojibase emoji data
interface EmojibaseData {
  emoji: string;
  hexcode: string;
  label?: string;
  group?: number;
  skins?: EmojibaseSkin[];
}

// Type for emojibase skin tone variant
interface EmojibaseSkin {
  emoji: string;
  hexcode: string;
  tone?: number; // 1-5 for skin tones (light to dark)
}

/**
 * Map emojibase group number to our category
 */
function mapEmojibaseGroupToCategory(group: number): EmojiCategory | string {
  // Emojibase groups: https://github.com/milesj/emojibase/blob/master/packages/core/src/constants.ts
  // 0: smileys-emotion, 1: people-body, 2: animals-nature, 3: food-drink,
  // 4: travel-places, 5: activities, 6: objects, 7: symbols, 8: flags
  const groupMap: { [key: number]: EmojiCategory | string } = {
    0: 'smileys',
    1: 'people',
    2: 'animals',
    3: 'food',
    4: 'travel',
    5: 'activities',
    6: 'objects',
    7: 'symbols',
    8: 'flags',
  };

  return groupMap[group] ?? 'other';
}

/**
 * Get human-readable name for skin tone
 */
function getToneName(tone?: number): string {
  const toneMap: { [key: number]: string } = {
    1: 'light skin tone',
    2: 'medium-light skin tone',
    3: 'medium skin tone',
    4: 'medium-dark skin tone',
    5: 'dark skin tone',
  };

  return tone ? toneMap[tone] || 'skin tone' : 'skin tone';
}

/**
 * Load Unicode emojis from emojibase
 */
export async function loadUnicodeEmojis(registry: EmojiRegistry): Promise<void> {
  const startTime = Date.now();

  try {
    // Fetch emoji data and shortcodes in parallel
    const [rawEmojiData, shortcodeData] = await Promise.all([
      fetchFromCDN('en/data.json', { version: 'latest' }),
      fetchShortcodes('en', 'emojibase'),
    ]);

    const emojiData = rawEmojiData as EmojibaseData[];
    console.log(`[EmojiLoader] Fetched ${emojiData.length} Unicode emojis from emojibase`);

    const emojis: Emoji[] = [];

    for (const emojibaseEmoji of emojiData) {
      // Skip regional indicator letters (1F1E6-1F1FF)
      // These are building blocks for flag emojis, not standalone emojis
      const hexcode = emojibaseEmoji.hexcode;
      if (/^1F1[E-F][6-9A-F]$/i.test(hexcode)) {
        continue;
      }

      // Get shortcodes for this emoji
      const unicodeKey = hexcode;
      const rawShortcodes = shortcodeData[unicodeKey];

      // Normalize shortcodes to always be an array
      // Sometimes emojibase returns a string, sometimes an array
      const shortcodes = rawShortcodes
        ? Array.isArray(rawShortcodes)
          ? rawShortcodes
          : [rawShortcodes]
        : [];

      // Skip if no shortcodes (can't be typed with :shortcode:)
      if (shortcodes.length === 0) {
        continue;
      }

      // Use the first shortcode as primary
      const primaryShortcode = shortcodes[0];

      // Build tags from all shortcodes and label
      const tags = [
        ...shortcodes,
        ...(emojibaseEmoji.label ? emojibaseEmoji.label.toLowerCase().split(/\s+/) : []),
      ];

      // Remove duplicates from tags
      const uniqueTags = [...new Set(tags)];

      // Process skin tone variants if available
      let variants: Emoji[] | undefined;
      if (emojibaseEmoji.skins && emojibaseEmoji.skins.length > 0) {
        variants = emojibaseEmoji.skins.map((skin) => {
          const rawVariantShortcodes = shortcodeData[skin.hexcode];
          // Normalize to array, fallback to base shortcode
          const variantShortcodes = rawVariantShortcodes
            ? Array.isArray(rawVariantShortcodes)
              ? rawVariantShortcodes
              : [rawVariantShortcodes]
            : [primaryShortcode];
          const toneName = getToneName(skin.tone);
          return {
            shortcode: variantShortcodes[0],
            unicode: skin.emoji,
            category: mapEmojibaseGroupToCategory(emojibaseEmoji.group ?? 0),
            tags: [...uniqueTags, toneName],
            name: emojibaseEmoji.label ? `${emojibaseEmoji.label} (${toneName})` : undefined,
            hexcode: skin.hexcode,
            variants: undefined, // Variants don't have sub-variants
          };
        });
      }

      const emoji: Emoji = {
        shortcode: primaryShortcode,
        unicode: emojibaseEmoji.emoji,
        category: mapEmojibaseGroupToCategory(emojibaseEmoji.group ?? 0),
        tags: uniqueTags,
        name: emojibaseEmoji.label,
        hexcode: emojibaseEmoji.hexcode,
        variants,
      };

      emojis.push(emoji);

      // Also register skin tone variants as standalone emojis
      // so they can be typed directly with :shortcode_tone1:
      if (variants) {
        for (const variant of variants) {
          emojis.push(variant);
        }
      }
    }

    // Register all emojis
    registry.registerMany(emojis);

    const elapsed = Date.now() - startTime;
    console.log(`[EmojiLoader] Loaded ${emojis.length} Unicode emojis in ${elapsed}ms`);
  } catch (error) {
    console.error('[EmojiLoader] Failed to load Unicode emojis:', error);
    throw new Error(
      `Failed to load Unicode emojis: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Extract Unicode codepoint from emoji filename
 * e.g., "emoji_u1f600.svg" -> "1f600"
 */
function extractCodepoint(filename: string): string | null {
  const match = filename.match(/emoji_u([0-9a-f_]+)\.svg/i);
  return match ? match[1] : null;
}

/**
 * Normalize hexcode for comparison
 * Handles differences like:
 * - "1F600" vs "1f600" (case)
 * - "0023_20e3" vs "23-20E3" (leading zeros, separators)
 * - "1F468-1F3FB-200D-1F9BD" vs "1f468_1f3fb_200d_1f9bd" (separators)
 */
function normalizeHexcode(hexcode: string): string {
  return hexcode
    .toLowerCase()
    .replace(/[_\-\s]/g, '-') // Normalize separators to hyphen
    .split('-')
    .map((part) => part.replace(/^0+/, '') || '0') // Remove leading zeros from each part
    .join('-');
}

/**
 * Find Unicode emoji by hexcode in registry
 */
function findUnicodeEmoji(registry: EmojiRegistry, hexcode: string): Emoji | undefined {
  const normalizedBlobHex = normalizeHexcode(hexcode);

  // Get all emojis from registry
  const allEmojis = registry.getAll();

  for (const emoji of allEmojis) {
    if (emoji.unicode && emoji.hexcode) {
      const normalizedUnicodeHex = normalizeHexcode(emoji.hexcode);

      if (normalizedUnicodeHex === normalizedBlobHex) {
        return emoji;
      }
    }
  }

  return undefined;
}

/**
 * Load blob emojis from manifest
 * Platform must provide the manifest content and base URL
 */
export function loadBlobEmojis(
  registry: EmojiRegistry,
  pack: EmojiPack,
  getImageUrl: (filename: string) => string
): void {
  const startTime = Date.now();

  const emojis: Emoji[] = [];
  let matchedCount = 0;

  for (const emojiDef of pack.emojis) {
    // Extract Unicode codepoint from filename
    const hexcode = extractCodepoint(emojiDef.filename);

    // Try to find the corresponding Unicode emoji to get its shortcode
    let shortcode = emojiDef.shortcode;
    let name = emojiDef.shortcode.replace(/^blob/, '');
    const tags = [...emojiDef.tags];

    if (hexcode) {
      const unicodeEmoji = findUnicodeEmoji(registry, hexcode);
      if (unicodeEmoji && unicodeEmoji.shortcode) {
        // Use the Unicode emoji's shortcode with "blob" prefix
        shortcode = `blob${unicodeEmoji.shortcode}`;
        name = unicodeEmoji.name || unicodeEmoji.shortcode;

        // Add Unicode emoji's tags for better searchability
        if (unicodeEmoji.tags) {
          tags.push(...unicodeEmoji.tags);
        }

        // Add original shortcode as a tag for backward compatibility
        tags.push(emojiDef.shortcode);
        matchedCount++;
      }
    }

    const emoji: Emoji = {
      shortcode,
      imageUrl: getImageUrl(emojiDef.filename),
      category: emojiDef.category,
      tags,
      animated: emojiDef.animated,
      packId: pack.id,
      name,
      hexcode: hexcode || undefined,
    };

    emojis.push(emoji);
  }

  // Register all emojis
  registry.registerMany(emojis);

  const elapsed = Date.now() - startTime;
  const unmatchedCount = emojis.length - matchedCount;
  console.log(
    `[EmojiLoader] Loaded ${emojis.length} emojis from pack "${pack.name}" in ${elapsed}ms (${matchedCount} matched to Unicode, ${unmatchedCount} unmatched)`
  );
}

/**
 * Error handling: Get a fallback emoji if loading fails
 */
export function getFallbackEmoji(): Emoji {
  return {
    shortcode: 'question',
    unicode: '❓',
    category: 'symbols',
    tags: ['question', 'unknown'],
    name: 'Question Mark',
  };
}
