/**
 * @jest-environment node
 *
 * GH #56: every e2e file that launches Electron directly (bypassing the `launchInstance`
 * fixture) must set E2E_HEADLESS, so test runs don't take OS focus. NODE_ENV=test alone is not
 * enough for every code path, and forgetting it silently brings the app to the front.
 */
import * as fs from 'fs';
import * as path from 'path';

const E2E_DIR = path.resolve(__dirname, '../../../e2e');

/** Launch visibly on purpose (screenshots need a rendered window) */
const VISIBLE_ON_PURPOSE = new Set(['capture-screenshots.spec.ts']);

function tsFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return tsFiles(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

describe('e2e files that call electron.launch', () => {
  it('set E2E_HEADLESS', () => {
    const offenders = tsFiles(E2E_DIR)
      .filter((file) => !VISIBLE_ON_PURPOSE.has(path.basename(file)))
      .filter((file) => {
        const source = fs.readFileSync(file, 'utf8');
        return /electron\.launch\(/.test(source) && !source.includes('E2E_HEADLESS');
      })
      .map((file) => path.relative(E2E_DIR, file));
    expect(offenders).toEqual([]);
  });
});
