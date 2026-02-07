/**
 * Bundle CLI for distribution
 *
 * Creates a single-file bundle that can be run with Node.js.
 * Includes all dependencies (@notecove/shared, commander, chalk).
 */

import * as esbuild from 'esbuild';
import { writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outdir = join(__dirname, '..', 'dist-bundle');

// Ensure output directory exists
mkdirSync(outdir, { recursive: true });

async function bundle() {
  try {
    await esbuild.build({
      entryPoints: [join(__dirname, '..', 'src', 'index.ts')],
      bundle: true,
      platform: 'node',
      target: 'node18',
      format: 'cjs',
      outfile: join(outdir, 'cli.cjs'),
      // Externalize Node.js built-ins only
      external: [
        'fs',
        'fs/promises',
        'path',
        'os',
        'http',
        'https',
        'url',
        'util',
        'crypto',
        'stream',
        'events',
        'buffer',
        'readline',
        'readline/promises',
        'child_process',
        'net',
        'tty',
        'process',
      ],
      // Handle node built-ins
      define: {
        'process.env.NODE_ENV': '"production"',
      },
      // Generate sourcemap for debugging
      sourcemap: true,
      // Minify for smaller bundle
      minify: false, // Keep readable for debugging
      // Tree shake unused code
      treeShaking: true,
    });

    // Create a simple runner script
    const runnerScript = `#!/usr/bin/env node
// NoteCove CLI - https://notecove.com
// Bundled CLI runner
require('./cli.cjs');
`;

    writeFileSync(join(outdir, 'notecove'), runnerScript, { mode: 0o755 });

    console.log('CLI bundled successfully to dist-bundle/');
    console.log('  - dist-bundle/cli.mjs (bundled CLI)');
    console.log('  - dist-bundle/notecove (runner script)');
  } catch (error) {
    console.error('Bundle failed:', error);
    process.exit(1);
  }
}

bundle();
