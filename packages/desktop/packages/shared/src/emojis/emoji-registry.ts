/**
 * Emoji Registry
 * Central registry for all emojis (Unicode and custom)
 * Provides fast search and lookup functionality
 */

import type { Emoji, EmojiCategory, EmojiSearchResult, EmojiRegistryOptions } from './emoji-types';

/**
 * Emoji Registry class
 * Singleton pattern for global emoji access
 */
export class EmojiRegistry {
  private emojis: Map<string, Emoji> = new Map();
  private emojisByCategory: Map<string, Emoji[]> = new Map();
  private searchIndex: Map<string, Set<string>> = new Map(); // first char -> shortcode set
  private options: Required<EmojiRegistryOptions>;

  constructor(options: EmojiRegistryOptions = {}) {
    this.options = {
      debug: options.debug ?? false,
      maxSearchResults: options.maxSearchResults ?? 50,
    };
  }

  /**
   * Register an emoji
   */
  register(emoji: Emoji): void {
    this.emojis.set(emoji.shortcode, emoji);

    // Add to category index
    const category = emoji.category;
    const categoryEmojis = this.emojisByCategory.get(category);
    if (categoryEmojis) {
      categoryEmojis.push(emoji);
    } else {
      this.emojisByCategory.set(category, [emoji]);
    }

    // Add to search index (by first character of shortcode)
    const firstChar = emoji.shortcode[0].toLowerCase();
    const firstCharSet = this.searchIndex.get(firstChar);
    if (firstCharSet) {
      firstCharSet.add(emoji.shortcode);
    } else {
      this.searchIndex.set(firstChar, new Set([emoji.shortcode]));
    }

    // Also index by first characters of tags
    for (const tag of emoji.tags) {
      const tagFirstChar = tag[0]?.toLowerCase();
      if (tagFirstChar) {
        const tagSet = this.searchIndex.get(tagFirstChar);
        if (tagSet) {
          tagSet.add(emoji.shortcode);
        } else {
          this.searchIndex.set(tagFirstChar, new Set([emoji.shortcode]));
        }
      }
    }
  }

  /**
   * Register multiple emojis
   */
  registerMany(emojis: Emoji[]): void {
    for (const emoji of emojis) {
      this.register(emoji);
    }
  }

  /**
   * Get emoji by shortcode
   */
  get(shortcode: string): Emoji | undefined {
    return this.emojis.get(shortcode);
  }

  /**
   * Get all emojis
   */
  getAll(): Emoji[] {
    return Array.from(this.emojis.values());
  }

  /**
   * Get emojis by category
   */
  getByCategory(category: EmojiCategory | string): Emoji[] {
    return this.emojisByCategory.get(category) ?? [];
  }

  /**
   * Get all categories
   */
  getCategories(): string[] {
    return Array.from(this.emojisByCategory.keys());
  }

  /**
   * Search emojis by query
   * Performs substring matching on shortcodes, names, and tags
   * Returns results sorted by relevance
   */
  search(query: string, limit?: number): EmojiSearchResult[] {
    if (!query || query.length === 0) {
      return [];
    }

    const maxResults = limit ?? this.options.maxSearchResults;
    const lowerQuery = query.toLowerCase();
    const results: EmojiSearchResult[] = [];

    // Use search index for efficiency (only search emojis starting with same char)
    const firstChar = lowerQuery[0];
    const candidates = this.searchIndex.get(firstChar);

    if (!candidates) {
      // No emojis start with this character
      return [];
    }

    // Search through candidates
    for (const shortcode of candidates) {
      const emoji = this.emojis.get(shortcode);
      if (!emoji) continue;

      const score = this.calculateRelevance(emoji, lowerQuery);
      if (score > 0) {
        results.push({ emoji, score });
      }

      // Early exit if we have enough high-scoring results
      if (results.length >= maxResults * 2) {
        break;
      }
    }

    // Sort by relevance (descending)
    results.sort((a, b) => b.score - a.score);

    // Return top results
    return results.slice(0, maxResults);
  }

  /**
   * Calculate relevance score for an emoji given a query
   * Higher score = more relevant
   */
  private calculateRelevance(emoji: Emoji, lowerQuery: string): number {
    let score = 0;

    // Exact shortcode match (highest priority)
    if (emoji.shortcode === lowerQuery) {
      score += 1000;
    }

    // Shortcode starts with query (high priority)
    else if (emoji.shortcode.startsWith(lowerQuery)) {
      score += 500;
    }

    // Shortcode contains query (medium priority)
    else if (emoji.shortcode.includes(lowerQuery)) {
      score += 250;
    }

    // Name match (if available)
    if (emoji.name) {
      const lowerName = emoji.name.toLowerCase();
      if (lowerName === lowerQuery) {
        score += 800;
      } else if (lowerName.startsWith(lowerQuery)) {
        score += 400;
      } else if (lowerName.includes(lowerQuery)) {
        score += 200;
      }
    }

    // Tag matches (lower priority)
    for (const tag of emoji.tags) {
      const lowerTag = tag.toLowerCase();
      if (lowerTag === lowerQuery) {
        score += 300;
      } else if (lowerTag.startsWith(lowerQuery)) {
        score += 150;
      } else if (lowerTag.includes(lowerQuery)) {
        score += 75;
      }
    }

    return score;
  }

  /**
   * Get statistics about the registry
   */
  getStats(): {
    totalEmojis: number;
    unicodeEmojis: number;
    customEmojis: number;
    categories: { [category: string]: number };
  } {
    let unicodeCount = 0;
    let customCount = 0;
    const categoryCounts: { [category: string]: number } = {};

    for (const emoji of this.emojis.values()) {
      if (emoji.unicode) {
        unicodeCount++;
      } else {
        customCount++;
      }

      const category = emoji.category;
      categoryCounts[category] = (categoryCounts[category] ?? 0) + 1;
    }

    return {
      totalEmojis: this.emojis.size,
      unicodeEmojis: unicodeCount,
      customEmojis: customCount,
      categories: categoryCounts,
    };
  }

  /**
   * Clear all emojis
   */
  clear(): void {
    this.emojis.clear();
    this.emojisByCategory.clear();
    this.searchIndex.clear();
  }

  /**
   * Debug: Log registry contents
   */
  debug(): void {
    console.log('[EmojiRegistry] Debug info:', {
      totalEmojis: this.emojis.size,
      categories: this.getCategories(),
      indexSize: this.searchIndex.size,
      stats: this.getStats(),
    });
  }
}

// Singleton instance
let globalRegistry: EmojiRegistry | null = null;

/**
 * Get the global emoji registry instance
 */
export function getEmojiRegistry(): EmojiRegistry {
  if (!globalRegistry) {
    globalRegistry = new EmojiRegistry({ debug: false });
  }
  return globalRegistry;
}

/**
 * Initialize a new global emoji registry
 * (Used for testing or reinitialization)
 */
export function initEmojiRegistry(options?: EmojiRegistryOptions): EmojiRegistry {
  globalRegistry = new EmojiRegistry(options);
  return globalRegistry;
}
