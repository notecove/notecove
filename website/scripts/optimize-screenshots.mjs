/**
 * Optimize screenshots for the website.
 * - Add rounded corners + subtle shadow (macOS window frame look)
 * - Generate WebP versions
 * - Generate responsive sizes (720w, 1080w, 1440w)
 *
 * Run from website/: node scripts/optimize-screenshots.mjs
 */

import sharp from 'sharp';
import { readdirSync, mkdirSync } from 'fs';
import { resolve, join, basename, extname } from 'path';

const SCREENSHOT_DIR = resolve('public/images/screenshots');
const OUTPUT_DIR = resolve('public/images/screenshots/optimized');
const WIDTHS = [720, 1080, 1440];
const CORNER_RADIUS = 12;

mkdirSync(OUTPUT_DIR, { recursive: true });

/**
 * Create an SVG mask for rounded corners
 */
function roundedCornersMask(width, height, radius) {
  return Buffer.from(`
    <svg width="${width}" height="${height}">
      <rect x="0" y="0" width="${width}" height="${height}" rx="${radius}" ry="${radius}" fill="white"/>
    </svg>
  `);
}

async function processScreenshot(filePath) {
  const name = basename(filePath, extname(filePath));
  const img = sharp(filePath);
  const meta = await img.metadata();

  for (const width of WIDTHS) {
    if (width > meta.width) continue;
    const height = Math.round((width / meta.width) * meta.height);
    const radius = Math.round((width / meta.width) * CORNER_RADIUS);

    // Resize, add rounded corners
    const resized = await sharp(filePath)
      .resize(width, height)
      .composite([{
        input: roundedCornersMask(width, height, radius),
        blend: 'dest-in',
      }])
      .png()
      .toBuffer();

    // Save PNG
    const pngPath = join(OUTPUT_DIR, `${name}-${width}w.png`);
    await sharp(resized).png({ quality: 85, compressionLevel: 9 }).toFile(pngPath);

    // Save WebP
    const webpPath = join(OUTPUT_DIR, `${name}-${width}w.webp`);
    await sharp(resized).webp({ quality: 85 }).toFile(webpPath);

    const pngSize = (await sharp(pngPath).metadata()).size || 0;
    console.log(`  ${name}-${width}w: png + webp`);
  }
}

const files = readdirSync(SCREENSHOT_DIR)
  .filter(f => f.endsWith('.png') && !f.includes('optimized'))
  .map(f => join(SCREENSHOT_DIR, f));

console.log(`Processing ${files.length} screenshots...`);

for (const file of files) {
  console.log(basename(file));
  await processScreenshot(file);
}

console.log(`\nDone! Output in: ${OUTPUT_DIR}`);
