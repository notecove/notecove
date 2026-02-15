/**
 * Blob Emoji Pack
 * Provides access to the blob emoji pack manifest
 */

import type { EmojiPack } from './emoji-types.js';
import * as path from 'path';
import * as fs from 'fs';
import { fileURLToPath } from 'url';

// Lazy load manifest data
let _manifestData: EmojiPack | null = null;

/**
 * Get current directory path in both ESM and CJS contexts
 */
function getDirname(): string {
  // In CJS, __dirname is available
  if (typeof __dirname !== 'undefined') {
    return __dirname;
  }
  // In ESM, use import.meta.url
  // Use indirect eval to avoid TypeScript compilation errors in CJS build
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call
  const importMetaUrl = new Function('return import.meta.url')();
  return path.dirname(fileURLToPath(importMetaUrl as string));
}

function loadManifest(): EmojiPack {
  if (_manifestData) {
    return _manifestData;
  }

  // Load JSON file using fs.readFileSync (works in both ESM and CJS)
  const currentDir = getDirname();
  const jsonPath = path.join(currentDir, 'data', 'blob-emoji', 'manifest.json');
  _manifestData = JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as EmojiPack;
  return _manifestData;
}

/**
 * Get the blob emoji pack manifest
 * This is the full manifest data from the blob-emoji repository
 */
export function getBlobEmojiPack(): EmojiPack {
  return loadManifest();
}

/**
 * Get the blob emoji pack ID
 */
export function getBlobEmojiPackId(): string {
  return 'blob-emoji';
}

/**
 * Get the manifest for direct access if needed
 */
export function getBlobEmojiManifest(): EmojiPack {
  return getBlobEmojiPack();
}
