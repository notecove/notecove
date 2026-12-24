/**
 * Guards against a specific packaging-time crash in the headless daemon build:
 * `electron.vite.config.ts` compiles the main process to CJS, so a top-level,
 * non-type-only `import { x } from 'electron'` becomes an eager `require('electron')`
 * at module load — before any in-function guard can run. A packaged headless build
 * has no `node_modules/electron`, so loading any module reachable from the daemon's
 * entry points that has such an import crashes with `MODULE_NOT_FOUND` at startup,
 * even if the imported binding is only used inside a function that headless mode
 * never calls (see task-handlers.ts / plaintext-move-dialog.ts for worked examples
 * of the fix: keep IpcMainInvokeEvent etc. as `import type`, and `require('electron')`
 * lazily inside the GUI-only function body that needs the value).
 *
 * This walks the daemon's real import graph (not just a directory) because ES module
 * imports evaluate the whole target file eagerly regardless of which named export is
 * used — importing anything from a file with an eager electron import is unsafe.
 */
import { readFileSync, existsSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';

const ROOT = resolve(__dirname, '..');
const ENTRY_POINTS = ['src/main/daemon-entry.ts', 'src/main/daemon-main.ts'];

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');
}

// Matches `import ... from '...'` and `export (type)? {...} from '...'` / `export * from '...'`.
const IMPORT_RE = /^\s*import\s+(type\s+)?[^;]*?\sfrom\s+['"]([^'"]+)['"]\s*;/gm;
const EXPORT_FROM_RE = /^\s*export\s+(type\s+)?(?:\*|\{[^}]*\})\s*from\s+['"]([^'"]+)['"]\s*;/gm;

/** Resolves a relative import specifier to a repo-relative source file path, or null. */
function resolveImport(fromFile: string, specifier: string): string | null {
  const baseDir = dirname(join(ROOT, fromFile));
  // TS NodeNext-style imports write the compiled extension (`.js`/`.jsx`) even though
  // the source file on disk is `.ts`/`.tsx` — strip it before resolving, otherwise a
  // real dependency silently fails to resolve and is never visited, hiding whatever
  // it imports (including electron) from this scan.
  const stripped = specifier.replace(/\.jsx?$/, '');
  const candidate = resolve(baseDir, stripped);
  const candidates = [
    candidate,
    `${candidate}.ts`,
    `${candidate}.tsx`,
    join(candidate, 'index.ts'),
  ];
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isFile()) {
      return relative(ROOT, c);
    }
  }
  return null;
}

function main(): void {
  const visited = new Set<string>();
  const offenders = new Set<string>();
  const queue = [...ENTRY_POINTS];

  while (queue.length > 0) {
    const file = queue.pop();
    if (!file || visited.has(file)) continue;
    visited.add(file);

    const absPath = join(ROOT, file);
    if (!existsSync(absPath)) continue;

    const text = stripComments(readFileSync(absPath, 'utf-8'));
    const matches = [...text.matchAll(IMPORT_RE), ...text.matchAll(EXPORT_FROM_RE)];

    for (const m of matches) {
      const isType = Boolean(m[1]);
      const modPath = m[2]!;

      if (modPath === 'electron' && !isType) {
        offenders.add(file);
      }
      if (isType || !modPath.startsWith('.')) continue;

      const resolved = resolveImport(file, modPath);
      if (resolved && !visited.has(resolved)) {
        queue.push(resolved);
      }
    }
  }

  console.log(`Total reachable local modules from daemon entry points: ${visited.size}`);

  if (offenders.size > 0) {
    console.error(
      `\nFound ${offenders.size} module(s) reachable from the headless daemon with a top-level ` +
        `VALUE import from 'electron' (crashes the packaged headless build with MODULE_NOT_FOUND):\n`
    );
    for (const o of [...offenders].sort()) {
      console.error(`  ${o}`);
    }
    console.error(
      "\nFix: keep any type-only electron imports as `import type`, and `require('electron')` " +
        'lazily inside the specific function(s) that use the value — see task-handlers.ts for an example.'
    );
    process.exit(1);
  }

  console.log('No top-level electron value imports reachable from the headless daemon. OK.');
}

main();
