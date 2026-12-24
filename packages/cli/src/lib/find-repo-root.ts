import { existsSync } from 'fs';
import path from 'path';

/**
 * Locates the monorepo root (the directory containing `pnpm-workspace.yaml`) by walking
 * up from the running process's entry point.
 *
 * @param searchDir Override for testing; defaults to the directory of `process.argv[1]`.
 */
export function findRepoRoot(searchDir?: string): string {
  let dir = searchDir ?? path.dirname(process.argv[1] ?? '');
  for (let i = 0; i < 10; i++) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(
    `Cannot locate repo root (pnpm-workspace.yaml) above ${searchDir ?? process.argv[1]}`
  );
}
