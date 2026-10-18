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

/** Text of the argument list of the call whose `(` is at `open` (balanced parens). */
function callArgs(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '(') depth++;
    else if (source[i] === ')' && --depth === 0) return source.slice(open, i + 1);
  }
  return source.slice(open);
}

/** Blank out comments so prose mentioning `electron.launch(` is not mistaken for a call. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length));
}

/**
 * True when `ident` is declared in the source and the declaration (next 15 lines) sets
 * E2E_HEADLESS, e.g. `const env = {..., E2E_HEADLESS: '1'}` or `function makeEnv() {...}`.
 */
function declarationSetsHeadless(source: string, ident: string, depth = 0): boolean {
  const decl = new RegExp(`(?:const|let|var|function)\\s+${ident}\\b`).exec(source);
  if (!decl) return false;
  const text = source.slice(decl.index).split('\n').slice(0, 15).join('\n');
  if (text.includes('E2E_HEADLESS')) return true;
  // `const env = makeEnv();` -- follow the call one level at a time
  const alias = /^[^\n=]*=\s*([A-Za-z_$][\w$]*)\(/.exec(text);
  return depth < 3 && alias !== null && declarationSetsHeadless(source, alias[1] ?? '', depth + 1);
}

/**
 * Every `electron.launch(...)` call that does not set E2E_HEADLESS: either in its own
 * arguments, or through an `env` value (`env`, `env: x`, `env: makeEnv()`) whose declaration in
 * the same file sets it. `// headless-ok: reason` on the line before exempts a call.
 */
export function launchesWithoutHeadless(source: string): number[] {
  const code = stripComments(source);
  const lines = source.split('\n');
  const bad: number[] = [];
  for (const match of code.matchAll(/electron\.launch\(/g)) {
    const open = match.index + match[0].length - 1;
    const line = code.slice(0, match.index).split('\n').length;
    if (/headless-ok:/.test(lines[line - 2] ?? '')) continue;
    const args = callArgs(code, open);
    if (args.includes('E2E_HEADLESS')) continue;
    const envValue = /\benv\s*(?::\s*([A-Za-z_$][\w$]*)(?:\(\))?)?\s*[,}]/.exec(args);
    const ident = envValue ? (envValue[1] ?? 'env') : undefined;
    if (ident && declarationSetsHeadless(code, ident)) continue;
    bad.push(line);
  }
  return bad;
}

describe('launchesWithoutHeadless (scanner self-test)', () => {
  it('accepts a launch that sets E2E_HEADLESS in its own env', () => {
    expect(
      launchesWithoutHeadless("electron.launch({ env: { E2E_HEADLESS: '1', A: f(1) } });")
    ).toEqual([]);
  });

  it('flags only the launch missing it when a file has two', () => {
    const source = [
      "await electron.launch({ env: { E2E_HEADLESS: '1' } });",
      'await electron.launch({ env: { NODE_ENV: "test" } });',
    ].join('\n');
    expect(launchesWithoutHeadless(source)).toEqual([2]);
  });

  it('accepts an env variable whose declaration sets it, and flags one that does not', () => {
    const ok = ["const env = { E2E_HEADLESS: '1' };", 'electron.launch({ args: [], env });'].join(
      '\n'
    );
    expect(launchesWithoutHeadless(ok)).toEqual([]);
    const bad = ["const env = { NODE_ENV: 'test' };", 'electron.launch({ args: [], env });'].join(
      '\n'
    );
    expect(launchesWithoutHeadless(bad)).toEqual([2]);
  });

  it('ignores comments and honours headless-ok', () => {
    expect(launchesWithoutHeadless('// call electron.launch() directly\n')).toEqual([]);
    expect(
      launchesWithoutHeadless('// headless-ok: passthrough\nreturn electron.launch(options);')
    ).toEqual([]);
  });

  it('does not take E2E_HEADLESS from a different part of the file', () => {
    const source = ["const x = 'E2E_HEADLESS';", 'electron.launch({ args: [] });'].join('\n');
    expect(launchesWithoutHeadless(source)).toEqual([2]);
  });
});

describe('e2e files that call electron.launch', () => {
  it('set E2E_HEADLESS in every launch call', () => {
    const offenders = tsFiles(E2E_DIR)
      .filter((file) => !VISIBLE_ON_PURPOSE.has(path.basename(file)))
      .flatMap((file) =>
        launchesWithoutHeadless(fs.readFileSync(file, 'utf8')).map(
          (line) => `${path.relative(E2E_DIR, file)}:${line}`
        )
      );
    expect(offenders).toEqual([]);
  });
});
