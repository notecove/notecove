#!/usr/bin/env node
/**
 * Download blob emoji SVG files from GitHub
 * Usage: node download-blob-emojis.js
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const MANIFEST_PATH = path.join(__dirname, '../public/emojis/blob-emoji/manifest.json');
const SVG_DIR = path.join(__dirname, '../public/emojis/blob-emoji');
const GITHUB_RAW_BASE = 'https://raw.githubusercontent.com/C1710/blobmoji/main/svg/';

// Read manifest
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

console.log(`[Download] Found ${manifest.emojis.length} emojis in manifest`);

let downloaded = 0;
let failed = 0;
let skipped = 0;

// Download a single file
function downloadFile(filename) {
  return new Promise((resolve, reject) => {
    const filePath = path.join(SVG_DIR, filename);

    // Skip if file exists and is not empty
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
      skipped++;
      if (skipped % 100 === 0) {
        console.log(`[Download] Skipped ${skipped} existing files...`);
      }
      resolve();
      return;
    }

    const url = GITHUB_RAW_BASE + filename;
    https
      .get(url, (res) => {
        if (res.statusCode !== 200) {
          failed++;
          console.error(`[Download] Failed to download ${filename}: HTTP ${res.statusCode}`);
          resolve(); // Don't reject, continue with other files
          return;
        }

        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const data = Buffer.concat(chunks);
          fs.writeFileSync(filePath, data);
          downloaded++;
          if (downloaded % 100 === 0) {
            console.log(`[Download] Downloaded ${downloaded}/${manifest.emojis.length}...`);
          }
          resolve();
        });
      })
      .on('error', (err) => {
        failed++;
        console.error(`[Download] Error downloading ${filename}:`, err.message);
        resolve(); // Don't reject, continue with other files
      });
  });
}

// Download all files with concurrency limit
async function downloadAll() {
  const concurrency = 10; // Download 10 files at a time
  const filenames = manifest.emojis.map((e) => e.filename);

  console.log(
    `[Download] Starting download of ${filenames.length} files (concurrency: ${concurrency})...`
  );

  for (let i = 0; i < filenames.length; i += concurrency) {
    const batch = filenames.slice(i, i + concurrency);
    await Promise.all(batch.map(downloadFile));
  }

  console.log(`\n[Download] Complete!`);
  console.log(`  Downloaded: ${downloaded}`);
  console.log(`  Skipped:    ${skipped}`);
  console.log(`  Failed:     ${failed}`);
  console.log(`  Total:      ${manifest.emojis.length}`);
}

downloadAll().catch((err) => {
  console.error('[Download] Fatal error:', err);
  process.exit(1);
});
