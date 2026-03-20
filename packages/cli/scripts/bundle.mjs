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

    // Create a self-contained bash runner that discovers node without relying on PATH.
    // This allows the script to be invoked from environments with a restricted PATH,
    // such as Claude Desktop extensions (PATH=/usr/bin:/bin:/usr/sbin:/sbin).
    const runnerScript = `#!/bin/bash
# NoteCove CLI - https://notecove.com
# Self-discovering runner: finds node even when it's not in PATH.
DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
CLIPATH="$DIR/cli.cjs"

_nc_find_node() {
  # 1. Already in PATH (terminal usage)
  if command -v node >/dev/null 2>&1; then
    command -v node; return
  fi
  # 2. nvm - newest installed version first
  local NVM_DIR="\${HOME}/.nvm/versions/node"
  if [ -d "$NVM_DIR" ]; then
    local v; v=$(ls -t "$NVM_DIR" 2>/dev/null | head -1)
    [ -n "$v" ] && [ -x "$NVM_DIR/$v/bin/node" ] && echo "$NVM_DIR/$v/bin/node" && return
  fi
  # 3. fnm
  local FNM_DIR="\${HOME}/.fnm/node-versions"
  if [ -d "$FNM_DIR" ]; then
    local v; v=$(ls "$FNM_DIR" 2>/dev/null | sort -rV | head -1)
    [ -n "$v" ] && [ -x "$FNM_DIR/$v/installation/bin/node" ] && echo "$FNM_DIR/$v/installation/bin/node" && return
  fi
  # 4. Common fixed paths (Homebrew, system)
  for p in /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node /usr/bin/nodejs; do
    [ -x "$p" ] && echo "$p" && return
  done
}

NODE="$(_nc_find_node)"
if [ -z "$NODE" ]; then
  echo "notecove: cannot find node. Install from https://nodejs.org or use nvm/fnm." >&2
  exit 1
fi

exec "$NODE" "$CLIPATH" "\$@"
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
