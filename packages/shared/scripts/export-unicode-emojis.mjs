#!/usr/bin/env node
/**
 * Export Unicode emoji data from emojibase for iOS
 * Creates a JSON file with emoji data including variants
 */

import { fetchFromCDN, fetchShortcodes } from 'emojibase';
import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedRoot = join(__dirname, '..');

// Output paths
const outputDir = join(sharedRoot, 'src', 'emojis', 'data', 'unicode');
const outputFile = join(outputDir, 'emojis.json');

/**
 * Map emojibase group number to category string
 */
function mapGroupToCategory(group) {
  const groupMap = {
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
  return groupMap[group] || 'other';
}

/**
 * Get human-readable name for skin tone
 */
function getToneName(tone) {
  const toneMap = {
    1: 'light skin tone',
    2: 'medium-light skin tone',
    3: 'medium skin tone',
    4: 'medium-dark skin tone',
    5: 'dark skin tone',
  };
  return tone ? toneMap[tone] || 'skin tone' : 'skin tone';
}

async function exportUnicodeEmojis() {
  console.log('[export-unicode-emojis] Fetching Unicode emoji data from emojibase...');

  try {
    // Fetch emoji data and shortcodes in parallel
    const [rawEmojiData, shortcodeData] = await Promise.all([
      fetchFromCDN('en/data.json', { version: 'latest' }),
      fetchShortcodes('en', 'emojibase'),
    ]);

    console.log(`[export-unicode-emojis] Fetched ${rawEmojiData.length} emojis`);

    const emojis = [];

    for (const emojibaseEmoji of rawEmojiData) {
      const unicodeKey = emojibaseEmoji.hexcode;
      const shortcodes = shortcodeData[unicodeKey] || [];

      // Skip if no shortcodes
      if (shortcodes.length === 0) {
        continue;
      }

      const primaryShortcode = shortcodes[0];

      // Build tags from all shortcodes and label
      const tags = [
        ...shortcodes,
        ...(emojibaseEmoji.label ? emojibaseEmoji.label.toLowerCase().split(/\s+/) : []),
      ];
      const uniqueTags = [...new Set(tags)];

      // Process skin tone variants if available
      const variants = [];
      if (emojibaseEmoji.skins && emojibaseEmoji.skins.length > 0) {
        for (const skin of emojibaseEmoji.skins) {
          const variantShortcodes = shortcodeData[skin.hexcode] || [primaryShortcode];
          const toneName = getToneName(skin.tone);
          variants.push({
            shortcode: variantShortcodes[0],
            unicode: skin.emoji,
            hexcode: skin.hexcode,
            name: emojibaseEmoji.label ? `${emojibaseEmoji.label} (${toneName})` : undefined,
            tone: skin.tone,
          });
        }
      }

      emojis.push({
        shortcode: primaryShortcode,
        unicode: emojibaseEmoji.emoji,
        category: mapGroupToCategory(emojibaseEmoji.group ?? 0),
        tags: uniqueTags,
        name: emojibaseEmoji.label,
        hexcode: emojibaseEmoji.hexcode,
        variants: variants.length > 0 ? variants : undefined,
      });
    }

    // Create output directory
    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
    }

    // Write JSON file
    const output = {
      version: '1.0.0',
      source: 'emojibase',
      generated: new Date().toISOString(),
      count: emojis.length,
      emojis,
    };

    writeFileSync(outputFile, JSON.stringify(output, null, 2));

    console.log(`[export-unicode-emojis] ✓ Exported ${emojis.length} Unicode emojis to ${outputFile}`);
    console.log(`[export-unicode-emojis] File size: ${(JSON.stringify(output).length / 1024).toFixed(2)} KB`);
  } catch (error) {
    console.error('[export-unicode-emojis] ✗ Failed to export Unicode emojis:', error);
    process.exit(1);
  }
}

exportUnicodeEmojis();
