/**
 * Emoji Module
 * Exports all emoji-related functionality
 */

export * from './emoji-types.js';
export * from './emoji-registry.js';
export * from './emoji-loader-browser.js';
export * from './emoji-error-handling.js';
export * from './emoji-shortcode-replacer.js';
export * from './emoticon-map.js';

// Node.js-only exports are available via @notecove/shared/emojis/node
// Do NOT import them here to prevent bundling issues in browser contexts
