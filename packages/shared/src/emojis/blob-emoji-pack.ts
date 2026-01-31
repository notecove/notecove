/**
 * Blob Emoji Pack
 * Provides access to the blob emoji pack manifest
 */

import type { EmojiPack } from './emoji-types';
import manifestData from './data/blob-emoji/manifest.json';

/**
 * Get the blob emoji pack manifest
 * This is the full manifest data from the blob-emoji repository
 */
export function getBlobEmojiPack(): EmojiPack {
  return manifestData as EmojiPack;
}

/**
 * Get the blob emoji pack ID
 */
export function getBlobEmojiPackId(): string {
  return 'blob-emoji';
}

/**
 * Re-export the manifest for direct access if needed
 */
export { manifestData as blobEmojiManifest };
