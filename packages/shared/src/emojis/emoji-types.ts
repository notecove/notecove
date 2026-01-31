/**
 * Emoji Types
 * Type definitions for emoji support
 */

/**
 * Emoji category enum
 */
export enum EmojiCategory {
  RecentlyUsed = 'recently-used',
  Smileys = 'smileys',
  People = 'people',
  Animals = 'animals',
  Food = 'food',
  Activities = 'activities',
  Travel = 'travel',
  Objects = 'objects',
  Symbols = 'symbols',
  Flags = 'flags',
  BlobEmoji = 'blob-emoji',
  Other = 'other',
}

/**
 * Emoji interface
 * Represents a single emoji (Unicode or custom)
 */
export interface Emoji {
  /** Unique shortcode (e.g., "smile", "blobwink") */
  shortcode: string;

  /** Unicode character (for Unicode emojis, undefined for custom) */
  unicode?: string;

  /** Image URL (for custom emojis, undefined for Unicode) */
  imageUrl?: string;

  /** Category for organization */
  category: EmojiCategory | string;

  /** Tags for search */
  tags: string[];

  /** Whether the emoji is animated (custom emojis only) */
  animated?: boolean;

  /** Emoji pack this belongs to (undefined for Unicode) */
  packId?: string;

  /** Display name (human-readable) */
  name?: string;

  /** Unicode hexcode (e.g., "1f600", "1f468-1f3fb-200d-1f9bd") */
  hexcode?: string;

  /** Skin tone variants (for Unicode emojis with skin tone support) */
  variants?: Emoji[];
}

/**
 * Emoji pack interface
 * Represents a collection of custom emojis
 */
export interface EmojiPack {
  /** Unique pack ID (e.g., "blob-emoji") */
  id: string;

  /** Display name */
  name: string;

  /** Version string */
  version: string;

  /** Author/creator */
  author: string;

  /** License information */
  license: string;

  /** Source URL */
  source?: string;

  /** Image format (svg, webp, png, etc.) */
  format: string;

  /** Array of emojis in this pack */
  emojis: Array<{
    shortcode: string;
    filename: string;
    category: string;
    tags: string[];
    animated: boolean;
  }>;
}

/**
 * Emoji search result
 * Includes the emoji plus relevance score
 */
export interface EmojiSearchResult {
  emoji: Emoji;
  score: number; // Relevance score (higher = more relevant)
}

/**
 * Emoji registry options
 */
export interface EmojiRegistryOptions {
  /** Whether to enable debug logging */
  debug?: boolean;

  /** Maximum search results to return */
  maxSearchResults?: number;
}

/**
 * Recently used emoji entry
 * Stored in user preferences
 */
export interface RecentlyUsedEmoji {
  shortcode: string;
  lastUsed: number; // Timestamp
  useCount: number;
}

/**
 * Helper function to check if an emoji has skin tone variants
 */
export function hasVariants(emoji: Emoji): boolean {
  return Boolean(emoji.variants && emoji.variants.length > 0);
}
