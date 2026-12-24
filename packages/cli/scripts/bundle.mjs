/**
 * Bundle CLI for distribution
 *
 * Creates a single-file bundle that can be run with Node.js.
 * Includes all dependencies (@notecove/shared, commander, chalk).
 */

import * as esbuild from 'esbuild';
import { writeFileSync, mkdirSync, copyFileSync, existsSync } from 'fs';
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
        'better-sqlite3',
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

    // Ship better-sqlite3 as a real node_modules entry alongside the bundle so the
    // bundled (externalized) require('better-sqlite3') resolves at runtime — both under
    // the Electron-as-Node installed app and under a plain Node.js remote install.
    const nativeModuleSrc = join(__dirname, '..', 'node_modules', 'better-sqlite3');
    const nativeModuleDst = join(outdir, 'node_modules', 'better-sqlite3');
    if (existsSync(nativeModuleSrc)) {
      mkdirSync(join(outdir, 'node_modules'), { recursive: true });
      // fs.cpSync is available on Node 16.7+
      const { cpSync } = await import('node:fs');
      cpSync(nativeModuleSrc, nativeModuleDst, { recursive: true, dereference: true });
      console.log('  - dist-bundle/node_modules/better-sqlite3 (native module)');
    }

    // Create a self-contained bash runner that discovers a JS runtime without relying on PATH.
    // Tries the NoteCove Electron binary first (ELECTRON_RUN_AS_NODE=1 makes it behave as
    // plain Node.js), then falls back to searching for a system node installation.
    // This allows the script to be invoked from environments with a restricted PATH,
    // such as Claude Desktop extensions (PATH=/usr/bin:/bin:/usr/sbin:/sbin).
    const runnerScript = `#!/bin/bash
# NoteCove CLI - https://notecove.com
# Self-discovering runner: uses the bundled Electron runtime (no Node.js install required).

# Resolve symlinks so DIR points to the real script location (not the symlink's directory).
# This handles the ~/.local/bin/notecove -> ~/.local/lib/notecove/notecove install layout.
_SCRIPT="\${BASH_SOURCE[0]}"
while [ -L "$_SCRIPT" ]; do
  _LINK_DIR="$(cd "$(dirname "$_SCRIPT")" && pwd)"
  _SCRIPT="$(readlink "$_SCRIPT")"
  [[ "$_SCRIPT" != /* ]] && _SCRIPT="$_LINK_DIR/$_SCRIPT"
done
DIR="$(cd "$(dirname "$_SCRIPT")" && pwd)"
CLIPATH="$DIR/cli.cjs"

_nc_find_electron() {
  # macOS
  local MAC_BIN="/Applications/NoteCove.app/Contents/MacOS/NoteCove"
  [ -x "$MAC_BIN" ] && echo "$MAC_BIN" && return
  # Linux (deb/rpm)
  for p in /opt/NoteCove/notecove /usr/bin/notecove-desktop; do
    [ -x "$p" ] && echo "$p" && return
  done
}

_nc_find_node() {
  # 0. Explicit override: set by \`notecove link --ssh\` after it has already verified a
  # specific Node install on this remote (ensureRemoteCliReady), so this script doesn't
  # need to re-probe PATH/nvm/fnm itself — which a non-login SSH session may resolve
  # differently (or not at all) from what was actually verified.
  if [ -n "$NOTECOVE_NODE_BIN" ] && [ -x "$NOTECOVE_NODE_BIN" ]; then
    echo "$NOTECOVE_NODE_BIN"; return
  fi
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

ELECTRON="$(_nc_find_electron)"
if [ -n "$ELECTRON" ]; then
  exec env ELECTRON_RUN_AS_NODE=1 "$ELECTRON" "$CLIPATH" "\$@"
fi

NODE="$(_nc_find_node)"
if [ -n "$NODE" ]; then
  exec "$NODE" "$CLIPATH" "\$@"
fi

echo "notecove: NoteCove app not found and no Node.js available." >&2
echo "  Install NoteCove from https://notecove.com" >&2
echo "  Or install Node.js from https://nodejs.org" >&2
exit 1
`;

    writeFileSync(join(outdir, 'notecove'), runnerScript, { mode: 0o755 });

    // Copy the app icon alongside the bundle so findIconPath() can locate it
    // when the CLI is run from an installed location (not the source repo).
    const iconSrc = join(__dirname, '..', '..', 'desktop', 'icons', 'icon.png');
    if (existsSync(iconSrc)) {
      copyFileSync(iconSrc, join(outdir, 'icon.png'));
      console.log('  - dist-bundle/icon.png (app icon)');
    }

    console.log('CLI bundled successfully to dist-bundle/');
    console.log('  - dist-bundle/cli.cjs (bundled CLI)');
    console.log('  - dist-bundle/notecove (runner script)');
  } catch (error) {
    console.error('Bundle failed:', error);
    process.exit(1);
  }
}

bundle();
