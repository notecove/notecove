/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import { CLI_VERSION } from '../../version.js';

interface BuildMcpbOptions {
  /** Path to the cli.cjs bundle to include */
  bundlePath: string;
  /** Output path for the .mcpb file */
  outputPath: string;
  /**
   * If true, inserts a plain-CJS diagnostic wrapper as the entry point.
   * The wrapper logs argv/env/node-version to ~/notecove-mcp-debug.log and
   * stderr before handing off to cli.cjs via require().  Useful for
   * diagnosing silent failures inside Claude Desktop's nodeHost.js runtime.
   */
  debug?: boolean;
}

/**
 * Plain CJS shim used for --package-debug builds.  Intentionally has zero
 * dependencies — uses only Node built-ins — so it runs even if the main
 * bundle fails to load.
 */
const DEBUG_WRAPPER_CJS = `'use strict';
var fs = require('fs');
var path = require('path');
var logPath = (process.env.HOME || '/tmp') + '/notecove-mcp-debug.log';

function log(msg) {
  var line = '[' + new Date().toISOString() + '] ' + msg + '\\n';
  try { fs.appendFileSync(logPath, line); } catch (e) { /* ignore */ }
  try { process.stderr.write(line); } catch (e) { /* ignore */ }
}

log('=== notecove debug-wrapper.cjs loaded ===');
log('node version : ' + process.version);
log('process.argv : ' + JSON.stringify(process.argv));
log('__dirname    : ' + __dirname);
log('cwd          : ' + process.cwd());
log('HOME         : ' + (process.env.HOME  || '(unset)'));
log('USER         : ' + (process.env.USER  || '(unset)'));
log('PATH         : ' + (process.env.PATH  || '(unset)'));
log('NOTECOVE_BIN : ' + (process.env.NOTECOVE_BIN || '(unset)'));

// Intercept process.exit so we get a stack trace showing who called it
var _realExit = process.exit.bind(process);
process.exit = function fakeExit(code) {
  log('process.exit(' + code + ') intercepted!');
  log(new Error('exit stack').stack || '(no stack)');
  _realExit(code);
};

// Intercept stdout.write so we can see what gets sent to Claude Desktop
var _realStdoutWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = function(chunk, enc, cb) {
  log('[stdout] ' + String(chunk).slice(0, 200));
  return _realStdoutWrite(chunk, enc, cb);
};

process.on('uncaughtException', function(err) {
  log('UNCAUGHT EXCEPTION: ' + (err && err.stack ? err.stack : String(err)));
  _realExit(1);
});
process.on('unhandledRejection', function(reason) {
  log('UNHANDLED REJECTION: ' + (reason && reason.stack ? reason.stack : String(reason)));
});
process.on('exit', function(code) {
  log('EXIT code=' + code);
});
process.on('SIGTERM', function() { log('SIGTERM'); });
process.on('SIGINT',  function() { log('SIGINT');  });

var cliPath = path.join(__dirname, 'cli.cjs');
log('cli.cjs path   : ' + cliPath);
log('cli.cjs exists : ' + fs.existsSync(cliPath));

log('require(cli.cjs) ...');
try {
  require(cliPath);
  log('require(cli.cjs) returned');
} catch (e) {
  log('require(cli.cjs) THREW: ' + (e && e.stack ? e.stack : String(e)));
  _realExit(1);
}
`;

/**
 * Builds a .mcpb Claude Desktop Extension bundle.
 *
 * Structure:
 *   manifest.json       — extension metadata and server config
 *   icon.png            — app icon (optional, shown in Claude Desktop UI)
 *   server/cli.cjs      — the notecove CLI bundle (entry point)
 *
 * Spec: https://www.anthropic.com/engineering/desktop-extensions
 */
export async function buildMcpbPackage(opts: BuildMcpbOptions): Promise<void> {
  const { bundlePath, outputPath, debug = false } = opts;

  const iconPath = findIconPath();
  const hasIcon = iconPath !== null;

  const entryFile = debug ? 'server/debug-wrapper.cjs' : 'server/cli.cjs';

  const manifest = {
    manifest_version: '0.1',
    name: 'notecove',
    display_name: 'NoteCove',
    version: CLI_VERSION,
    description: 'Give Claude access to your NoteCove notes, tasks, folders, and search.',
    ...(hasIcon && { icon: 'icon.png' }),
    author: {
      name: 'NoteCove',
    },
    user_config: {
      notecove_config_path: {
        type: 'string',
        required: false,
        title: 'NoteCove config path',
        description:
          'Optional: full absolute path to your .notecove config file (e.g. /Users/you/work/.notecove). Leave blank to use the default (~/.config/notecove/.notecove). Note: ~ is not expanded here — use the full path.',
      },
    },
    server: {
      type: 'node',
      entry_point: entryFile,
      mcp_config: {
        command: 'node',
        args: ['${__dirname}/' + entryFile, 'mcp'],
        env: {
          // Passed as an env var rather than an arg so that Claude Desktop
          // never ends up calling the CLI with '--config-path' and no value
          // (which would cause Commander to exit with an error).
          // The guard in findNotecoveConfig() handles the literal placeholder
          // safely when the user hasn't filled in the field.
          NOTECOVE_CONFIG_PATH: '${user_config.notecove_config_path}',
        },
      },
    },
  };

  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  if (hasIcon) {
    zip.file('icon.png', fs.readFileSync(iconPath));
  }
  zip.file('server/cli.cjs', fs.readFileSync(bundlePath));
  // Also bundle the self-discovering bash runner as 'notecove' so the MCP
  // passthrough tool can invoke it directly without needing node in PATH.
  const notecoveBinPath = path.join(path.dirname(bundlePath), 'notecove');
  if (fs.existsSync(notecoveBinPath)) {
    zip.file('server/notecove', fs.readFileSync(notecoveBinPath), { unixPermissions: 0o755 });
  }
  if (debug) {
    zip.file('server/debug-wrapper.cjs', DEBUG_WRAPPER_CJS);
  }

  const content = await zip.generateAsync({
    type: 'nodebuffer',
    platform: 'UNIX',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  fs.writeFileSync(outputPath, content);
}

/**
 * Locate dist-bundle/cli.cjs by walking up from the CLI entry point (process.argv[1]).
 * Works whether the CLI is running from source (tsx) or as a built bundle.
 */
export function findBundlePath(): string {
  const start = process.argv[1] ?? process.execPath;
  const resolved = path.resolve(start);

  // If we're already running as cli.cjs (e.g. installed via the notecove wrapper
  // which does: exec electron "$DIR/cli.cjs" "$@"), return our own path directly.
  if (path.basename(resolved) === 'cli.cjs' && fs.existsSync(resolved)) {
    return resolved;
  }

  // Dev/source usage: walk up looking for dist-bundle/cli.cjs
  let dir = path.dirname(resolved);
  while (dir !== path.parse(dir).root) {
    const candidate = path.join(dir, 'dist-bundle', 'cli.cjs');
    if (fs.existsSync(candidate)) return candidate;
    dir = path.dirname(dir);
  }
  throw new Error(
    'Cannot find dist-bundle/cli.cjs. Run `pnpm --filter @notecove/cli build:bundle` first.'
  );
}

/**
 * Locate the app icon for inclusion in the .mcpb bundle.
 *
 * Resolution order:
 * 1. icon.png adjacent to the CLI entry point (dist-bundle/icon.png when installed)
 * 2. Walk up from the CLI entry point looking for packages/desktop/icons/icon.png
 *    (works when running from the source repo during development)
 *
 * Returns null if not found (icon is optional).
 */
export function findIconPath(): string | null {
  const start = process.argv[1] ?? process.execPath;
  const resolved = path.resolve(start);
  const startDir = path.dirname(resolved);

  // Check adjacent to the CLI entry point first — covers installed deployments
  // where the CLI is bundled alongside an icon.png in the same directory.
  const adjacent = path.join(startDir, 'icon.png');
  if (fs.existsSync(adjacent)) return adjacent;

  // Walk up looking for the dev repo layout: packages/desktop/icons/icon.png
  let dir = startDir;
  while (dir !== path.parse(dir).root) {
    const candidate = path.join(dir, 'packages', 'desktop', 'icons', 'icon.png');
    if (fs.existsSync(candidate)) return candidate;
    dir = path.dirname(dir);
  }
  return null;
}
