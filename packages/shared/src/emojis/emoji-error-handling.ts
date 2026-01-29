/**
 * Emoji Error Handling
 * Utilities for graceful emoji error handling and fallbacks
 */

import type { Emoji } from './emoji-types';

/**
 * Logger for emoji errors (can be overridden)
 */
let errorLogger: (message: string, error?: unknown) => void = (message, error) => {
  console.error(`[Emoji Error] ${message}`, error);
};

/**
 * Set custom error logger
 */
export function setEmojiErrorLogger(logger: (message: string, error?: unknown) => void): void {
  errorLogger = logger;
}

/**
 * Log emoji error
 */
export function logEmojiError(message: string, error?: unknown): void {
  errorLogger(message, error);
}

/**
 * Get fallback text for missing emoji
 * Returns the :shortcode: format
 */
export function getFallbackText(shortcode: string): string {
  return `:${shortcode}:`;
}

// Type for DOM element-like objects (works in browser and simulated environments)
interface ElementLike {
  textContent: string | null;
  removeAttribute: (name: string) => void;
  classList: {
    add: (className: string) => void;
  };
}

/**
 * Handle emoji image load error
 * Returns fallback HTML
 */
export function handleEmojiImageError(shortcode: string, element?: ElementLike): string {
  logEmojiError(`Failed to load emoji image: ${shortcode}`);

  // If element is provided, update it
  if (element) {
    element.textContent = getFallbackText(shortcode);
    element.removeAttribute('src');
    element.classList.add('emoji-error');
  }

  return getFallbackText(shortcode);
}

/**
 * Validate emoji data
 * Returns true if emoji is valid
 */
export function validateEmoji(emoji: Partial<Emoji>): boolean {
  if (!emoji.shortcode) {
    logEmojiError('Emoji missing shortcode', emoji);
    return false;
  }

  // Must have either unicode or imageUrl
  if (!emoji.unicode && !emoji.imageUrl) {
    logEmojiError(`Emoji ${emoji.shortcode} missing unicode and imageUrl`, emoji);
    return false;
  }

  // Must have category
  if (!emoji.category) {
    logEmojiError(`Emoji ${emoji.shortcode} missing category`, emoji);
    return false;
  }

  // Must have tags array
  if (!Array.isArray(emoji.tags)) {
    logEmojiError(`Emoji ${emoji.shortcode} missing or invalid tags`, emoji);
    return false;
  }

  return true;
}

/**
 * Safe emoji getter with fallback
 * Returns emoji or undefined if not found
 */
export function safeGetEmoji(
  getter: () => Emoji | undefined,
  shortcode: string
): Emoji | undefined {
  try {
    return getter();
  } catch (error) {
    logEmojiError(`Error getting emoji ${shortcode}`, error);
    return undefined;
  }
}

/**
 * Create error emoji placeholder
 * Used when emoji lookup fails
 */
export function createErrorEmoji(shortcode: string): Emoji {
  return {
    shortcode,
    unicode: '❓', // Question mark as fallback
    category: 'symbols',
    tags: ['error', 'missing'],
    name: `Missing emoji: ${shortcode}`,
  };
}
