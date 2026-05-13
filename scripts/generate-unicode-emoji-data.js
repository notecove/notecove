#!/usr/bin/env node
/**
 * Generate Unicode Emoji Data
 *
 * Fetches Unicode emoji data from emojibase and generates a bundled JSON file
 * for offline use. This ensures emojis work without network access.
 */

const { fetchFromCDN, fetchShortcodes } = require('emojibase');
const fs = require('fs');
const path = require('path');

// Map emojibase group number to our category
function mapEmojibaseGroupToCategory(group) {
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
  return groupMap[group] ?? 'other';
}

// Get human-readable name for skin tone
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

async function generateEmojiData() {
  console.log('[Generate] Fetching emoji data from emojibase...');

  const startTime = Date.now();

  try {
    // Fetch emoji data and shortcodes in parallel
    const [rawEmojiData, shortcodeData] = await Promise.all([
      fetchFromCDN('en/data.json', { version: 'latest' }),
      fetchShortcodes('en', 'emojibase'),
    ]);

    console.log(`[Generate] Fetched ${rawEmojiData.length} emojis from emojibase`);

    const emojis = [];
    let skippedRegionalIndicator = 0;
    let skippedNoShortcode = 0;

    for (const emojibaseEmoji of rawEmojiData) {
      // Skip regional indicator letters (1F1E6-1F1FF)
      // These are building blocks for flag emojis, not standalone emojis
      const hexcode = emojibaseEmoji.hexcode;
      if (/^1F1[E-F][6-9A-F]$/i.test(hexcode)) {
        skippedRegionalIndicator++;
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
        skippedNoShortcode++;
        continue;
      }

      // Get primary shortcode
      const primaryShortcode = shortcodes[0];

      // Tags are all shortcodes + label words
      const tags = [
        ...shortcodes,
        ...(emojibaseEmoji.label ? emojibaseEmoji.label.toLowerCase().split(/\s+/) : []),
      ];

      // Process skin tone variants
      let variants = undefined;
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
            tags: [...variantShortcodes, toneName, 'skin tone'],
            name: `${emojibaseEmoji.label || primaryShortcode} (${toneName})`,
            hexcode: skin.hexcode,
          };
        });
      }

      // Build emoji object
      const emoji = {
        shortcode: primaryShortcode,
        unicode: emojibaseEmoji.emoji,
        category: mapEmojibaseGroupToCategory(emojibaseEmoji.group ?? 0),
        tags,
        name: emojibaseEmoji.label || primaryShortcode,
        hexcode: emojibaseEmoji.hexcode,
        variants,
      };

      emojis.push(emoji);

      // Also add skin tone variants as standalone emojis
      // so they can be typed directly with :shortcode_tone1:
      if (variants) {
        for (const variant of variants) {
          emojis.push(variant);
        }
      }
    }

    console.log(
      `[Generate] Processed ${emojis.length} emojis (${skippedRegionalIndicator} regional indicators, ${skippedNoShortcode} without shortcodes skipped)`
    );

    // Create output object
    const output = {
      version: '1.0.0',
      source: 'emojibase',
      generated: new Date().toISOString(),
      count: emojis.length,
      emojis,
    };

    // Write to file
    const outputPath = path.join(
      __dirname,
      '../packages/shared/src/emojis/data/unicode/emojis.json'
    );
    fs.writeFileSync(outputPath, JSON.stringify(output, null, 2));

    const elapsed = Date.now() - startTime;
    console.log(`[Generate] ✓ Generated ${outputPath} (${emojis.length} emojis) in ${elapsed}ms`);

    // Also copy to iOS
    const iosPath = path.join(
      __dirname,
      '../packages/ios/NoteCove/Resources/emojis/unicode/emojis.json'
    );
    const iosDir = path.dirname(iosPath);
    if (!fs.existsSync(iosDir)) {
      fs.mkdirSync(iosDir, { recursive: true });
    }
    fs.writeFileSync(iosPath, JSON.stringify(output, null, 2));
    console.log(`[Generate] ✓ Copied to ${iosPath}`);
  } catch (error) {
    console.error('[Generate] Failed to generate emoji data:', error);
    process.exit(1);
  }
}

// Run the generator
generateEmojiData();
