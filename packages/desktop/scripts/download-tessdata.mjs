#!/usr/bin/env node
/**
 * Download the Tesseract LSTM language data for English from the
 * @tesseract.js-data CDN and store it in resources/tesseract-data/
 * for bundling into the Windows/Linux app packages.
 *
 * Usage: node scripts/download-tessdata.mjs
 */

import { createWriteStream, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { pipeline } from 'stream/promises';
import { fileURLToPath } from 'url';
import { statSync } from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT_DIR = join(ROOT, 'resources', 'tesseract-data');

// Matches the package structure tesseract.js fetches from for OEM.LSTM_ONLY (the default).
// gzip: true (tesseract.js default) → it looks for eng.traineddata.gz and decompresses at load.
const BASE_URL = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int';
const FILES = ['eng.traineddata.gz'];

async function download(filename) {
  const url = `${BASE_URL}/${filename}`;
  const dest = join(OUT_DIR, filename);

  if (!existsSync(OUT_DIR)) {
    mkdirSync(OUT_DIR, { recursive: true });
  }

  if (existsSync(dest)) {
    console.log(`  [skip] ${filename} already exists`);
    return;
  }

  console.log(`  [dl]   ${filename}`);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  await pipeline(res.body, createWriteStream(dest));
  const bytes = statSync(dest).size;
  console.log(`         → ${(bytes / 1024 / 1024).toFixed(1)} MB`);
}

console.log('Downloading Tesseract eng language data to resources/tesseract-data/...\n');
for (const f of FILES) {
  await download(f);
}
console.log('\nDone.');
