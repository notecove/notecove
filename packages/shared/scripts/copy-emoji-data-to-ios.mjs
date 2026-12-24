#!/usr/bin/env node
/**
 * Copy emoji data to iOS app bundle
 * Copies the blob emoji manifest, SVG files, and Unicode emoji data from shared package to iOS Resources
 */

import { cpSync, copyFileSync, mkdirSync, existsSync, rmSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedRoot = join(__dirname, '..');
const iosRoot = join(sharedRoot, '..', 'ios');

// Source paths in shared package
const blobSourceDir = join(sharedRoot, 'src', 'emojis', 'data', 'blob-emoji');
const unicodeSourceFile = join(sharedRoot, 'src', 'emojis', 'data', 'unicode', 'emojis.json');

// Destination paths in iOS package
const blobDestDir = join(iosRoot, 'NoteCove', 'Resources', 'emojis', 'blob-emoji');
const unicodeDestDir = join(iosRoot, 'NoteCove', 'Resources', 'emojis', 'unicode');
const unicodeDestFile = join(unicodeDestDir, 'emojis.json');

function copyEmojiData() {
  console.log('[copy-emoji-data-to-ios] Copying emoji data to iOS...');

  // Ensure parent directory exists
  const parentDir = join(iosRoot, 'NoteCove', 'Resources', 'emojis');
  if (!existsSync(parentDir)) {
    mkdirSync(parentDir, { recursive: true });
  }

  // Copy blob emoji directory
  console.log(`  Blob source: ${blobSourceDir}`);
  console.log(`  Blob destination: ${blobDestDir}`);

  if (existsSync(blobDestDir)) {
    console.log('[copy-emoji-data-to-ios] Removing existing blob-emoji directory...');
    rmSync(blobDestDir, { recursive: true, force: true });
  }

  try {
    cpSync(blobSourceDir, blobDestDir, { recursive: true });
    console.log('[copy-emoji-data-to-ios] ✓ Copied blob-emoji directory (manifest + SVG files)');
  } catch (error) {
    console.error('[copy-emoji-data-to-ios] ✗ Failed to copy blob emoji data:', error);
    process.exit(1);
  }

  // Copy Unicode emoji JSON
  console.log(`  Unicode source: ${unicodeSourceFile}`);
  console.log(`  Unicode destination: ${unicodeDestFile}`);

  if (!existsSync(unicodeSourceFile)) {
    console.warn('[copy-emoji-data-to-ios] ⚠ Unicode emoji data not found. Run "pnpm export:unicode-emojis" first.');
    console.log('[copy-emoji-data-to-ios] Skipping Unicode emoji copy...');
  } else {
    if (!existsSync(unicodeDestDir)) {
      mkdirSync(unicodeDestDir, { recursive: true });
    }

    try {
      copyFileSync(unicodeSourceFile, unicodeDestFile);
      console.log('[copy-emoji-data-to-ios] ✓ Copied Unicode emoji data (emojis.json)');
    } catch (error) {
      console.error('[copy-emoji-data-to-ios] ✗ Failed to copy Unicode emoji data:', error);
      process.exit(1);
    }
  }

  console.log('[copy-emoji-data-to-ios] Done!');
}

copyEmojiData();
