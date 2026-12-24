#!/usr/bin/env node
/**
 * Copy emoji data to Desktop public directory
 * Copies the blob emoji manifest and SVG files from shared package to Desktop public/emojis
 */

import { cpSync, mkdirSync, existsSync, rmSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedRoot = join(__dirname, '..');
const desktopRoot = join(sharedRoot, '..', 'desktop');

// Source paths in shared package
const sourceDir = join(sharedRoot, 'src', 'emojis', 'data', 'blob-emoji');

// Destination paths in desktop package
const destDir = join(desktopRoot, 'public', 'emojis', 'blob-emoji');

function copyEmojiData() {
  console.log('[copy-emoji-data-to-desktop] Copying emoji data to Desktop...');
  console.log(`  Source: ${sourceDir}`);
  console.log(`  Destination: ${destDir}`);

  // Remove destination directory if it exists to ensure clean copy
  if (existsSync(destDir)) {
    console.log('[copy-emoji-data-to-desktop] Removing existing destination directory...');
    rmSync(destDir, { recursive: true, force: true });
  }

  // Ensure parent directory exists
  const parentDir = join(desktopRoot, 'public', 'emojis');
  if (!existsSync(parentDir)) {
    mkdirSync(parentDir, { recursive: true });
  }

  // Copy entire blob-emoji directory (manifest.json + all SVG files)
  try {
    cpSync(sourceDir, destDir, { recursive: true });
    console.log('[copy-emoji-data-to-desktop] ✓ Copied blob-emoji directory (manifest + SVG files)');
  } catch (error) {
    console.error('[copy-emoji-data-to-desktop] ✗ Failed to copy emoji data:', error);
    process.exit(1);
  }

  console.log('[copy-emoji-data-to-desktop] Done!');
}

copyEmojiData();
