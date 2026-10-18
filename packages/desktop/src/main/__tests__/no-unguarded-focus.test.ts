/**
 * @jest-environment node
 *
 * GH #56: e2e runs must not steal OS focus. Any call in src/main that shows or focuses a window
 * (or the app) needs a headless guard, so a new `win.show()` cannot quietly reintroduce the problem.
 *
 * A call passes when a headless guard appears on the call's line or within the 3 lines before
 * it, or when the line (or the one before) carries `// focus-ok: <reason>`.
 */
import * as fs from 'fs';
import * as path from 'path';

const MAIN_DIR = path.resolve(__dirname, '..');
const FOCUS_CALL = /(?<!webContents)\.(show|focus|showInactive|moveTop)\(|\bapp\.focus\(/;
const GUARD = /isHeadlessTestRun|isHeadless\b|isTestMode|E2E_HEADLESS|focus-ok:/;
const LOOKBACK = 3;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

function findUnguarded(lines: string[]): number[] {
  const offenders: number[] = [];
  lines.forEach((line, i) => {
    const code = line.trim();
    if (code.startsWith('//') || code.startsWith('*') || !FOCUS_CALL.test(line)) return;
    const window = lines.slice(Math.max(0, i - LOOKBACK), i + 1).join('\n');
    if (!GUARD.test(window)) offenders.push(i + 1);
  });
  return offenders;
}

describe('findUnguarded', () => {
  it('flags a bare show()', () => {
    expect(findUnguarded(['function f() {', '  win.show();', '}'])).toEqual([2]);
  });

  it('flags a bare app.focus', () => {
    expect(findUnguarded(['app.focus({ steal: true });'])).toEqual([1]);
  });

  it('accepts a call inside a headless guard', () => {
    expect(
      findUnguarded(['if (!isHeadlessTestRun()) {', '  win.show();', '  win.focus();', '}'])
    ).toEqual([]);
  });

  it('accepts a focus-ok marker', () => {
    expect(findUnguarded(['// focus-ok: user-initiated', 'win.focus();'])).toEqual([]);
  });

  it('ignores webContents.focus and comments', () => {
    expect(findUnguarded(['win.webContents.focus();', '// win.show()'])).toEqual([]);
  });

  it('does not accept a guard that is too far above', () => {
    expect(findUnguarded(['if (!isHeadlessTestRun()) {}', '', '', '', 'win.show();'])).toEqual([5]);
  });
});

describe('src/main focus calls', () => {
  it('are all behind a headless guard', () => {
    const offenders = sourceFiles(MAIN_DIR).flatMap((file) =>
      findUnguarded(fs.readFileSync(file, 'utf8').split('\n')).map(
        (line) => `${path.relative(MAIN_DIR, file)}:${line}`
      )
    );
    expect(offenders).toEqual([]);
  });
});
