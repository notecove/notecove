/**
 * oEmbed module
 *
 * Types and utilities for oEmbed-based link unfurling.
 */

export * from './types.js';
export * from './registry.js';

// Note: providers.json is imported directly by desktop package
// to avoid ESM import assertion issues in shared package
