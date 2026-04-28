#!/usr/bin/env node
/**
 * Post-process the CJS markdown module to inline markdown-it and its
 * transitive deps (mdurl, linkify-it, uc.micro, punycode.js, argparse).
 *
 * Why: electron-builder doesn't follow markdown-it's transitive deps when
 * it traverses workspace links — mdurl etc. don't end up in the asar, so
 * the desktop app crashes at startup with `Cannot find module 'mdurl'`.
 * Bundling at build-time sidesteps the runtime require chain entirely.
 *
 * This rewrites packages/shared/dist/cjs/markdown/markdown-to-prosemirror.js
 * to a self-contained CJS file with the markdown-it implementation inlined.
 * Imports of @notecove/shared internals (./frontmatter.js, ../emojis/...)
 * stay external and resolve normally.
 */

import * as esbuild from 'esbuild';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const repoRoot = resolve(__dirname, '..');

const entry = resolve(repoRoot, 'dist/cjs/markdown/markdown-to-prosemirror.js');

await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  outfile: entry,
  allowOverwrite: true,
  // Only bundle markdown-it and its transitive deps. Leave intra-package
  // imports (./frontmatter, ../emojis/...) external — those resolve fine
  // through the normal CJS dist.
  external: [
    './frontmatter.js',
    './prosemirror-to-yjs.js',
    '../emojis/emoji-registry.js',
  ],
  logLevel: 'info',
});

console.log('Bundled markdown-it inline into', entry);
