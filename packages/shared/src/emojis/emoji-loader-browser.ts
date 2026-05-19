/**
 * Browser-compatible Emoji Loader
 * Loads emojis via HTTP fetch for browser/renderer contexts
 */

import type { Emoji, EmojiPack } from './emoji-types.js';
import { EmojiRegistry } from './emoji-registry.js';

// Type for bundled emoji data file
interface EmojiDataFile {
  version: string;
  source: string;
  generated: string;
  count: number;
  emojis: Emoji[];
}

/**
 * Load Unicode emojis from a URL (for browser/renderer contexts)
 * @param registry The emoji registry to populate
 * @param url URL to fetch the emojis.json file from
 */
export async function loadUnicodeEmojisFromUrl(
  registry: EmojiRegistry,
  url: string
): Promise<void> {
  const startTime = Date.now();

  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch emojis: ${response.status} ${response.statusText}`);
    }

    const data = (await response.json()) as EmojiDataFile;
    console.log(
      `[EmojiLoader] Loading ${data.count} Unicode emojis from URL (generated ${data.generated})`
    );

    // Register all emojis from fetched data
    registry.registerMany(data.emojis);

    const elapsed = Date.now() - startTime;
    console.log(`[EmojiLoader] Loaded ${data.emojis.length} Unicode emojis in ${elapsed}ms`);
  } catch (error) {
    console.error('[EmojiLoader] Failed to load Unicode emojis from URL:', error);
    throw new Error(
      `Failed to load Unicode emojis from URL: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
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
