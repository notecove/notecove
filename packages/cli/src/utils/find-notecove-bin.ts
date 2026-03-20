import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

export interface NotecoveInvocation {
  /** The executable to pass as the first arg to spawnSync. */
  command: string;
  /**
   * Args to prepend before the user-supplied args.
   * Non-empty when the CLI must be invoked as `node cli.cjs <args>` rather
   * than a standalone executable.
   */
  prependArgs: string[];
}

/**
 * Find a usable node binary.
 *
 * process.execPath in Electron's UtilityProcess points to the Electron binary
 * itself, not to node. We have to search for a real node binary.
 */
function findNodeBin(): string {
  // If execPath is actually node (e.g. running outside Electron), use it.
  const bn = path.basename(process.execPath, '.exe').toLowerCase();
  if (bn === 'node' || bn === 'nodejs') return process.execPath;

  const home = process.env.HOME ?? '';
  const candidates: string[] = [
    '/opt/homebrew/bin/node', // Homebrew on Apple Silicon
    '/usr/local/bin/node', // Homebrew on Intel / standard macOS
    '/usr/bin/node', // Linux system node
    '/usr/bin/nodejs', // Debian/Ubuntu
  ];

  // nvm — search all installed versions, newest first
  if (home) {
    const nvmVersionsDir = path.join(home, '.nvm', 'versions', 'node');
    try {
      const versions = fs
        .readdirSync(nvmVersionsDir)
        .filter((v) => v.startsWith('v'))
        .sort((a, b) => {
          const pa = a.slice(1).split('.').map(Number);
          const pb = b.slice(1).split('.').map(Number);
          for (let i = 0; i < 3; i++) {
            const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
            if (diff !== 0) return diff;
          }
          return 0;
        });
      for (const v of versions) {
        candidates.push(path.join(nvmVersionsDir, v, 'bin', 'node'));
      }
    } catch {
      // no nvm
    }

    // fnm
    const fnmVersionsDir = path.join(home, '.fnm', 'node-versions');
    try {
      const versions = fs.readdirSync(fnmVersionsDir).sort().reverse();
      for (const v of versions) {
        candidates.push(path.join(fnmVersionsDir, v, 'installation', 'bin', 'node'));
      }
    } catch {
      // no fnm
    }
  }

  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      // ignore
    }
  }

  throw new Error(
    `Cannot find a node binary. Tried: ${candidates.slice(0, 4).join(', ')} (and nvm/fnm paths). ` +
      `Set NOTECOVE_BIN to the path of the notecove executable.`
  );
}

/**
 * Resolves how to invoke the notecove CLI for use in the MCP server passthrough tool.
 *
 * Resolution order:
 * 1. NOTECOVE_BIN env var  →  run that path directly
 * 2. process.argv[1] looks like the CLI bundle (ends with .cjs):
 *    →  invoke as `<node> <path> <args>`  (node found via findNodeBin)
 * 3. process.argv[1] looks like a standalone notecove script:
 *    →  invoke directly
 * 4. cli.cjs sibling of process.argv[1] (covers debug-wrapper.cjs case):
 *    →  invoke as `<node> <cli.cjs> <args>`
 * 5. `which notecove` from PATH  →  invoke directly
 *
 * Throws if no suitable invocation can be found.
 */
export function findNotecoveInvocation(): NotecoveInvocation {
  if (process.env.NOTECOVE_BIN) {
    return { command: process.env.NOTECOVE_BIN, prependArgs: [] };
  }

  const argv1 = process.argv[1];
  if (argv1) {
    // Prefer a 'notecove' bash runner alongside the current script — it does
    // its own node discovery and works even in PATH-restricted environments.
    const siblingDir = path.dirname(argv1);
    const siblingNotecove = path.join(siblingDir, 'notecove');
    try {
      if (fs.existsSync(siblingNotecove) && !/[/\\]notecove$/.test(argv1)) {
        return { command: siblingNotecove, prependArgs: [] };
      }
    } catch {
      // ignore
    }

    if (argv1.endsWith('cli.cjs')) {
      return { command: findNodeBin(), prependArgs: [argv1] };
    }

    if (argv1.includes('/notecove/') || /[/\\]notecove$/.test(argv1)) {
      return { command: argv1, prependArgs: [] };
    }

    // May be a wrapper (e.g. debug-wrapper.cjs) — look for cli.cjs alongside it
    const siblingCjs = path.join(siblingDir, 'cli.cjs');
    try {
      if (fs.existsSync(siblingCjs)) {
        return { command: findNodeBin(), prependArgs: [siblingCjs] };
      }
    } catch {
      // ignore
    }
  }

  try {
    const which = execSync('which notecove', { encoding: 'utf-8' }).trim();
    if (which) return { command: which, prependArgs: [] };
  } catch {
    // not in PATH
  }

  throw new Error(
    'Cannot locate notecove binary. Set the NOTECOVE_BIN environment variable to the path of the notecove executable.'
  );
}
