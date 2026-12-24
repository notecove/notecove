/**
 * Tests for Folder Link Pattern Utilities
 *
 * Folder links use the syntax [[F:folderId|path]] where:
 * - F: is a prefix to distinguish from note links and task links
 * - folderId is the full folder ID (26-char Base32)
 * - path is the full folder path at time of insertion (fallback for deleted folders)
 */

import {
  FOLDER_LINK_PATTERN,
  parseFolderLink,
  isFolderLink,
  formatFolderLinkSyntax,
  extractFolderLinks,
} from '../folder-link-patterns.js';

// Example IDs for testing
const BASE32_ID = '7zjn42r72k7cgzy589m7jy7f7f'; // 26 chars
const SHORT_ID = 'abc123'; // Too short to be valid

describe('FOLDER_LINK_PATTERN', () => {
  it('should match folder link with Base32 ID and path', () => {
    const text = `See [[F:${BASE32_ID}|Work / Projects]]`;
    const matches = text.match(FOLDER_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe(`[[F:${BASE32_ID}|Work / Projects]]`);
  });

  it('should match folder link with simple folder name', () => {
    const text = `See [[F:${BASE32_ID}|Invoices]]`;
    const matches = text.match(FOLDER_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe(`[[F:${BASE32_ID}|Invoices]]`);
  });

  it('should match multiple folder links in text', () => {
    const id2 = 'abcdefghjkmnpqrstvwxyz0123';
    const text = `See [[F:${BASE32_ID}|Work]] and [[F:${id2}|Personal]]`;
    const regex = new RegExp(FOLDER_LINK_PATTERN.source, FOLDER_LINK_PATTERN.flags);
    const matches = [...text.matchAll(regex)];
    expect(matches).toHaveLength(2);
    expect(matches[0][0]).toBe(`[[F:${BASE32_ID}|Work]]`);
    expect(matches[1][0]).toBe(`[[F:${id2}|Personal]]`);
  });

  it('should be case-insensitive for F: prefix', () => {
    const text1 = `[[F:${BASE32_ID}|My Folder]]`;
    const text2 = `[[f:${BASE32_ID}|My Folder]]`;
    expect(text1.match(FOLDER_LINK_PATTERN)).not.toBeNull();
    expect(text2.match(FOLDER_LINK_PATTERN)).not.toBeNull();
  });

  it('should match folder path with pipe character in name', () => {
    const text = `[[F:${BASE32_ID}|Work / A | B]]`;
    const matches = text.match(FOLDER_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe(`[[F:${BASE32_ID}|Work / A | B]]`);
  });

  it('should NOT match note links (no prefix)', () => {
    const text = `[[${BASE32_ID}|My Note]]`;
    const matches = text.match(FOLDER_LINK_PATTERN);
    expect(matches).toBeNull();
  });

  it('should NOT match task links (T: prefix)', () => {
    const text = `[[T:${BASE32_ID}|My Task]]`;
    const matches = text.match(FOLDER_LINK_PATTERN);
    expect(matches).toBeNull();
  });

  it('should NOT match link without title', () => {
    const text = `[[F:${BASE32_ID}]]`;
    const matches = text.match(FOLDER_LINK_PATTERN);
    expect(matches).toBeNull();
  });

  it('should NOT match if title is empty', () => {
    const text = `[[F:${BASE32_ID}|]]`;
    const matches = text.match(FOLDER_LINK_PATTERN);
    expect(matches).toBeNull();
  });

  it('should match folder path with SD context', () => {
    const text = `[[F:${BASE32_ID}|My SD / Work / Projects]]`;
    const matches = text.match(FOLDER_LINK_PATTERN);
    expect(matches).not.toBeNull();
    expect(matches![0]).toBe(`[[F:${BASE32_ID}|My SD / Work / Projects]]`);
  });
});

describe('parseFolderLink', () => {
  it('should parse folder link with Base32 ID and path', () => {
    const result = parseFolderLink(`[[F:${BASE32_ID}|Work / Projects]]`);
    expect(result).not.toBeNull();
    expect(result!.folderId).toBe(BASE32_ID);
    expect(result!.path).toBe('Work / Projects');
  });

  it('should parse folder link with simple name', () => {
    const result = parseFolderLink(`[[F:${BASE32_ID}|Invoices]]`);
    expect(result).not.toBeNull();
    expect(result!.folderId).toBe(BASE32_ID);
    expect(result!.path).toBe('Invoices');
  });

  it('should handle case-insensitive F: prefix', () => {
    const result1 = parseFolderLink(`[[F:${BASE32_ID}|My Folder]]`);
    const result2 = parseFolderLink(`[[f:${BASE32_ID}|My Folder]]`);
    expect(result1).not.toBeNull();
    expect(result2).not.toBeNull();
    expect(result1!.folderId).toBe(BASE32_ID);
    expect(result2!.folderId).toBe(BASE32_ID);
  });

  it('should handle path with pipe character', () => {
    const result = parseFolderLink(`[[F:${BASE32_ID}|A | B / C]]`);
    expect(result).not.toBeNull();
    expect(result!.path).toBe('A | B / C');
  });

  it('should handle path with special characters', () => {
    const result = parseFolderLink(`[[F:${BASE32_ID}|Folder: "special" <chars> & more!]]`);
    expect(result).not.toBeNull();
    expect(result!.path).toBe('Folder: "special" <chars> & more!');
  });

  it('should return null for old format (no title)', () => {
    expect(parseFolderLink(`[[F:${BASE32_ID}]]`)).toBeNull();
  });

  it('should return null for invalid input', () => {
    expect(parseFolderLink('[[proj-abc]]')).toBeNull();
    expect(parseFolderLink('not a link')).toBeNull();
    expect(parseFolderLink('')).toBeNull();
    expect(parseFolderLink(null as unknown as string)).toBeNull();
    expect(parseFolderLink(undefined as unknown as string)).toBeNull();
  });

  it('should return null for empty path', () => {
    expect(parseFolderLink(`[[F:${BASE32_ID}|]]`)).toBeNull();
  });

  it('should return null for task links', () => {
    expect(parseFolderLink(`[[T:${BASE32_ID}|My Task]]`)).toBeNull();
  });

  it('should return null for note links', () => {
    expect(parseFolderLink(`[[${BASE32_ID}|My Note]]`)).toBeNull();
  });
});

describe('isFolderLink', () => {
  it('should return true for valid folder link syntax', () => {
    expect(isFolderLink(`[[F:${BASE32_ID}|My Folder]]`)).toBe(true);
    expect(isFolderLink(`[[f:${BASE32_ID}|My Folder]]`)).toBe(true);
  });

  it('should return false for link without title', () => {
    expect(isFolderLink(`[[F:${BASE32_ID}]]`)).toBe(false);
  });

  it('should return false for non-folder links', () => {
    expect(isFolderLink(`[[T:${BASE32_ID}|My Task]]`)).toBe(false);
    expect(isFolderLink(`[[${BASE32_ID}|My Note]]`)).toBe(false);
    expect(isFolderLink('plain text')).toBe(false);
    expect(isFolderLink('')).toBe(false);
  });

  it('should handle whitespace around the link', () => {
    expect(isFolderLink(`  [[F:${BASE32_ID}|My Folder]]  `)).toBe(true);
  });
});

describe('formatFolderLinkSyntax', () => {
  it('should format folder link with ID and path', () => {
    const result = formatFolderLinkSyntax(BASE32_ID, 'Work / Projects');
    expect(result).toBe(`[[F:${BASE32_ID}|Work / Projects]]`);
  });

  it('should format with simple name', () => {
    const result = formatFolderLinkSyntax(BASE32_ID, 'Invoices');
    expect(result).toBe(`[[F:${BASE32_ID}|Invoices]]`);
  });

  it('should preserve path with pipe characters', () => {
    const result = formatFolderLinkSyntax(BASE32_ID, 'A | B / C');
    expect(result).toBe(`[[F:${BASE32_ID}|A | B / C]]`);
  });
});

describe('extractFolderLinks', () => {
  it('should extract folder IDs from text', () => {
    const text = `See [[F:${BASE32_ID}|Work]] for details`;
    const result = extractFolderLinks(text);
    expect(result).toEqual([BASE32_ID]);
  });

  it('should extract multiple unique folder IDs', () => {
    const id2 = 'abcdefghjkmnpqrstvwxyz0123';
    const text = `See [[F:${BASE32_ID}|Work]] and [[F:${id2}|Personal]]`;
    const result = extractFolderLinks(text);
    expect(result).toHaveLength(2);
    expect(result).toContain(BASE32_ID);
    expect(result).toContain(id2);
  });

  it('should deduplicate folder IDs', () => {
    const text = `See [[F:${BASE32_ID}|Work]] and [[F:${BASE32_ID}|Same Folder]]`;
    const result = extractFolderLinks(text);
    expect(result).toEqual([BASE32_ID]);
  });

  it('should not confuse note links with folder links', () => {
    const text = `[[${BASE32_ID}|My Note]] and [[F:${BASE32_ID}|My Folder]]`;
    const result = extractFolderLinks(text);
    expect(result).toEqual([BASE32_ID]);
  });

  it('should not confuse task links with folder links', () => {
    const text = `[[T:${BASE32_ID}|My Task]] and [[F:${BASE32_ID}|My Folder]]`;
    const result = extractFolderLinks(text);
    expect(result).toEqual([BASE32_ID]);
  });

  it('should return empty array for text with no folder links', () => {
    expect(extractFolderLinks('no links here')).toEqual([]);
    expect(extractFolderLinks('')).toEqual([]);
  });

  it('should handle null/undefined input', () => {
    expect(extractFolderLinks(null as unknown as string)).toEqual([]);
    expect(extractFolderLinks(undefined as unknown as string)).toEqual([]);
  });

  it('should not extract short IDs', () => {
    const text = `[[F:${SHORT_ID}|My Folder]]`;
    const result = extractFolderLinks(text);
    expect(result).toEqual([]);
  });
});
