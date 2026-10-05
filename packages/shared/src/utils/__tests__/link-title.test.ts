/**
 * Tests for link title sanitization.
 *
 * Link titles are embedded in [[...|title]] syntax, which is terminated by "]]",
 * so titles must never contain "]]" or end in "]".
 */

import { sanitizeLinkTitle } from '../link-title.js';
import { formatTaskLinkSyntax } from '../task-link-patterns.js';
import { formatFolderLinkSyntax } from '../folder-link-patterns.js';
import { formatNoteLinkSyntax, formatNoteIdLinkSyntax, LINK_PATTERN } from '../link-extractor.js';

const BASE32_ID = '7zjn42r72k7cgzy589m7jy7f7f';

describe('sanitizeLinkTitle', () => {
  it('leaves titles without closing brackets unchanged', () => {
    expect(sanitizeLinkTitle('Fix A | B [draft issue')).toBe('Fix A | B [draft issue');
  });

  it('replaces every closing bracket with a fullwidth bracket', () => {
    expect(sanitizeLinkTitle('[draft] a]]b')).toBe('[draft\uFF3D a\uFF3D\uFF3Db');
  });

  it('collapses newlines to spaces', () => {
    expect(sanitizeLinkTitle('a\nb\r\nc')).toBe('a b c');
  });

  it('falls back to Untitled when nothing is left', () => {
    expect(sanitizeLinkTitle('')).toBe('Untitled');
    expect(sanitizeLinkTitle('  \n ')).toBe('Untitled');
  });

  it('trims surrounding whitespace', () => {
    expect(sanitizeLinkTitle('  hi  ')).toBe('hi');
  });
});

describe('link formatters sanitize titles', () => {
  it('formatters fall back to Untitled for blank titles', () => {
    expect(formatNoteIdLinkSyntax(BASE32_ID, '  ')).toBe(`[[${BASE32_ID}|Untitled]]`);
    expect(formatTaskLinkSyntax(BASE32_ID, '')).toBe(`[[T:${BASE32_ID}|Untitled]]`);
  });

  it('formatNoteIdLinkSyntax produces bare [[id|title]]', () => {
    expect(formatNoteIdLinkSyntax(BASE32_ID, 'My Note')).toBe(`[[${BASE32_ID}|My Note]]`);
  });

  it('formatNoteIdLinkSyntax output round-trips through LINK_PATTERN even with ]] in title', () => {
    const link = formatNoteIdLinkSyntax(BASE32_ID, '[draft] weird ]] title]');
    const match = new RegExp(LINK_PATTERN.source, LINK_PATTERN.flags).exec(link);
    expect(match?.[0]).toBe(link);
  });

  it('other formatters sanitize titles too', () => {
    expect(formatNoteLinkSyntax(BASE32_ID, 'a]]b')).toBe(`[[N:${BASE32_ID}|a\uFF3D\uFF3Db]]`);
    expect(formatTaskLinkSyntax(BASE32_ID, 'a]]b')).toBe(`[[T:${BASE32_ID}|a\uFF3D\uFF3Db]]`);
    expect(formatFolderLinkSyntax(BASE32_ID, 'SD / a]]b')).toBe(
      `[[F:${BASE32_ID}|SD / a\uFF3D\uFF3Db]]`
    );
  });
});
