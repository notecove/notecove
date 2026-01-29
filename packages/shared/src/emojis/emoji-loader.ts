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
      // Get shortcodes for this emoji
      const unicodeKey = emojibaseEmoji.hexcode;
      const shortcodes = shortcodeData[unicodeKey] || [];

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

      const emoji: Emoji = {
        shortcode: primaryShortcode,
        unicode: emojibaseEmoji.emoji,
        category: mapEmojibaseGroupToCategory(emojibaseEmoji.group ?? 0),
        tags: uniqueTags,
        name: emojibaseEmoji.label,
        // Skin tone variants will be handled separately if needed
        variants: undefined,
      };

      emojis.push(emoji);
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

  for (const emojiDef of pack.emojis) {
    const emoji: Emoji = {
      shortcode: emojiDef.shortcode,
      imageUrl: getImageUrl(emojiDef.filename),
      category: emojiDef.category,
      tags: emojiDef.tags,
      animated: emojiDef.animated,
      packId: pack.id,
      name: emojiDef.shortcode.replace(/^blob/, ''), // Remove blob prefix for display
    };

    emojis.push(emoji);
  }

  // Register all emojis
  registry.registerMany(emojis);

  const elapsed = Date.now() - startTime;
  console.log(
    `[EmojiLoader] Loaded ${emojis.length} emojis from pack "${pack.name}" in ${elapsed}ms`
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
