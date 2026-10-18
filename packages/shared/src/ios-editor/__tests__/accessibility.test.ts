/**
 * @jest-environment jsdom
 *
 * Accessibility of the iOS editor (WKWebView): screen-reader semantics, and the colour/size
 * tokens in the generated HTML (WCAG 2.2 AA). NOTE-3x5.
 */

import * as fs from 'fs';
import * as path from 'path';
import { NoteCoveEditor } from '../editor.js';

describe('iOS editor accessibility semantics', () => {
  beforeEach(() => {
    const container = document.createElement('div');
    container.id = 'editor';
    document.body.appendChild(container);
    NoteCoveEditor.init('editor');
  });

  afterEach(() => {
    NoteCoveEditor.destroy();
    document.getElementById('editor')?.remove();
  });

  it('exposes the editable area as a labelled multiline textbox', () => {
    const pm = document.querySelector('.ProseMirror');
    expect(pm).not.toBeNull();
    expect(pm?.getAttribute('role')).toBe('textbox');
    expect(pm?.getAttribute('aria-multiline')).toBe('true');
    expect(pm?.getAttribute('aria-label')).toBe('Note editor');
  });

  it('exposes task checkboxes as checkboxes with state and a name', () => {
    NoteCoveEditor.newDocument('n1', 'task');
    NoteCoveEditor.toggleTaskList();

    const box = document.querySelector('.task-checkbox');
    expect(box).not.toBeNull();
    expect(box?.getAttribute('role')).toBe('checkbox');
    expect(box?.getAttribute('aria-checked')).toBe('false');
    expect(box?.getAttribute('aria-label')).toBe('Task, not done');

    // Cycle: unchecked -> checked -> nope
    (box?.parentElement as HTMLElement).click();
    const checked = document.querySelector('.task-checkbox');
    expect(checked?.getAttribute('aria-checked')).toBe('true');
    expect(checked?.getAttribute('aria-label')).toBe('Task, done');

    (checked?.parentElement as HTMLElement).click();
    const nope = document.querySelector('.task-checkbox');
    expect(nope?.getAttribute('aria-checked')).toBe('mixed');
    expect(nope?.getAttribute('aria-label')).toBe("Task, won't do");
  });
});

describe('iOS editor generated HTML (build-ios-editor.mjs)', () => {
  const script = fs.readFileSync(
    path.join(__dirname, '../../../scripts/build-ios-editor.mjs'),
    'utf8'
  );

  const luminance = (hex: string): number => {
    const h = hex.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const lin = (v: number): number => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
  };
  const ratio = (a: string, b: string): number => {
    const [l1, l2] = [luminance(a), luminance(b)];
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  /** Value of a CSS custom property inside the light (first) or dark (second) :root block. */
  const token = (name: string, mode: 'light' | 'dark'): string => {
    const re = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`, 'g');
    const matches = [...script.matchAll(re)].map((m) => m[1]!);
    const value = mode === 'light' ? matches[0] : matches[1];
    if (!value) throw new Error(`token ${name} (${mode}) not found`);
    return value;
  };

  it.each([
    ['light', '#ffffff'],
    ['dark', '#1c1c1e'],
  ] as const)('text-bearing tokens reach 4.5:1 in %s mode', (mode, bg) => {
    for (const name of [
      '--text-color',
      '--placeholder-color',
      '--link-color',
      '--danger-color',
      '--folder-link-color',
    ]) {
      expect(ratio(token(name, mode), bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each([
    ['light', '#ffffff'],
    ['dark', '#1c1c1e'],
  ] as const)('control borders and fills reach 3:1 in %s mode', (mode, bg) => {
    for (const name of ['--control-border', '--done-color', '--nope-color']) {
      expect(ratio(token(name, mode), bg)).toBeGreaterThanOrEqual(3);
    }
  });

  it('check/cross glyphs (white) reach 4.5:1 on the done and nope fills', () => {
    for (const mode of ['light', 'dark'] as const) {
      expect(ratio('#ffffff', token('--done-color', mode))).toBeGreaterThanOrEqual(4.5);
      expect(ratio('#ffffff', token('--nope-color', mode))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('body text follows Dynamic Type instead of a fixed pixel size', () => {
    expect(script).toContain('font: -apple-system-body');
    expect(script).not.toMatch(/font-size:\s*16px/);
  });

  it('has no fixed pixel font sizes (they would ignore Dynamic Type)', () => {
    // KaTeX CSS is injected separately and uses em units.
    expect(script).not.toMatch(/font-size:\s*\d+(\.\d+)?px/);
  });

  it('task checkbox hit area is at least 44pt', () => {
    expect(script).toMatch(/\.task-checkbox-wrapper\s*\{[^}]*min-width:\s*44px/);
    expect(script).toMatch(/\.task-checkbox-wrapper\s*\{[^}]*min-height:\s*44px/);
  });
});

describe('iOS editor folder-link chip colour', () => {
  it('is not hard-coded (a fixed purple fails 4.5:1 in dark mode)', () => {
    const script = fs.readFileSync(
      path.join(__dirname, '../../../scripts/build-ios-editor.mjs'),
      'utf8'
    );
    expect(script).not.toMatch(/^\s+color:\s*#5856d6/m);
  });
});

describe('iOS comment composer generated HTML (GH #53)', () => {
  const full = fs.readFileSync(
    path.join(__dirname, '../../../scripts/build-ios-editor.mjs'),
    'utf8'
  );
  const start = full.indexOf('const composerHtml');
  const html = full.slice(start, full.indexOf('ios-comment-composer.html', start));

  const luminance = (hex: string): number => {
    const h = hex.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const lin = (v: number): number => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
  };
  const ratio = (a: string, b: string): number => {
    const [l1, l2] = [luminance(a), luminance(b)];
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const token = (name: string, mode: 'light' | 'dark'): string => {
    const matches = [...html.matchAll(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`, 'g'))].map(
      (m) => m[1]!
    );
    const value = mode === 'light' ? matches[0] : matches[1];
    if (!value) throw new Error(`token ${name} (${mode}) not found`);
    return value;
  };

  it('found the composer template', () => {
    expect(start).toBeGreaterThan(0);
    expect(html).toContain('--text-color');
  });

  it.each([
    ['light', '#ffffff'],
    ['dark', '#1c1c1e'],
  ] as const)('text tokens reach 4.5:1 in %s mode', (mode, bg) => {
    for (const name of ['--text-color', '--placeholder-color', '--link-color']) {
      expect(ratio(token(name, mode), bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each([
    ['light', '#ffffff'],
    ['dark', '#1c1c1e'],
  ] as const)('border tokens (quote bar, table cells) reach 3:1 in %s mode', (mode, bg) => {
    expect(ratio(token('--border-color', mode), bg)).toBeGreaterThanOrEqual(3);
  });

  it('follows Dynamic Type and has no fixed pixel font sizes', () => {
    expect(html).toContain('font: -apple-system-body');
    expect(html).not.toMatch(/font-size:\s*\d+(\.\d+)?px/);
  });
});
