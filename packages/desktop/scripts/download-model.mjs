#!/usr/bin/env node
/**
 * Download the all-MiniLM-L6-v2 quantized ONNX model and tokenizer files
 * from Hugging Face and store them in resources/models/ for bundling.
 *
 * Usage: node scripts/download-model.mjs
 */

import { createWriteStream, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { pipeline } from 'stream/promises';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
const BASE_URL = `https://huggingface.co/${MODEL_ID}/resolve/main`;
const OUT_DIR = join(ROOT, 'resources', 'models', MODEL_ID);

const FILES = [
  'onnx/model_quantized.onnx',
  'tokenizer.json',
  'tokenizer_config.json',
  'vocab.txt',
  'config.json',
  'special_tokens_map.json',
];

async function download(relPath) {
  const url = `${BASE_URL}/${relPath}`;
  const dest = join(OUT_DIR, relPath);
  const destDir = dirname(dest);

  if (!existsSync(destDir)) {
    mkdirSync(destDir, { recursive: true });
  }

  if (existsSync(dest)) {
    console.log(`  [skip] ${relPath} already exists`);
    return;
  }

  console.log(`  [dl]   ${relPath}`);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  await pipeline(res.body, createWriteStream(dest));
  const bytes = (await import('fs')).statSync(dest).size;
  console.log(`         → ${(bytes / 1024 / 1024).toFixed(1)} MB`);
}

console.log(`Downloading ${MODEL_ID} to resources/models/...\n`);
for (const f of FILES) {
  await download(f);
}
console.log('\nDone.');
