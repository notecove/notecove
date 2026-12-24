/**
 * Tests for Link Extraction Utilities
 *
 * Links use the format [[id|title]] where:
 * - id is an entity ID (full UUID, compact, or Base32 format), optionally with #heading
 * - title is the note/item title at insertion time (fallback for deleted items)
 */

import {
  extractLinks,
  hasLinks,
  LINK_PATTERN,
  LINK_WITH_HEADING_PATTERN,
  extractHeadingFromLink,
  isSameNoteLink,
  parseLink,
  NOTE_LINK_PATTERN,
  parseNoteLink,
  formatNoteLinkSyntax,
  LINK_NEAR_MISS_PATTERN,
  NOTE_LINK_NEAR_MISS_PATTERN,
  isNearMissLink,
  isNearMissNoteLink,
} from '../link-extractor.js';

// Test IDs
const FULL_UUID = '550e8400-e29b-41d4-a716-446655440000';
const COMPACT_UUID = 'VQ6EAOKbQdSnFkRmVUQAAA';
const BASE32_ID = '7zjn42r72k7cgzy589m7jy7f7f';
const HEADING_ID = 'h_abc12345';

describe('link-extractor', () => {
  describe('LINK_PATTERN', () => {
    it('should match valid full EntityId links with title', () => {
      const validLinks = [
        `[[${FULL_UUID}|My Note]]`,
        '[[AAAAAAAA-BBBB-CCCC-DDDD-123456789ABC|Another Note]]',
        '[[00000000-0000-0000-0000-000000000000|Zero Note]]',
      ];

      validLinks.forEach((link) => {
        const regex = new RegExp(LINK_PATTERN.source, LINK_PATTERN.flags);
        expect(regex.test(link)).toBe(true);
      });
    });

    it('should match valid compact EntityId links with title', () => {
      const validLinks = [
        `[[${COMPACT_UUID}|Standard Note]]`,
        '[[j1wOGksuTX-MOzqR0uPzSg|With Hyphen]]',
        '[[AAAAAAAAAAAAAAAAAAAAAA|All As]]',
      ];

      validLinks.forEach((link) => {
        const regex = new RegExp(LINK_PATTERN.source, LINK_PATTERN.flags);
        expect(regex.test(link)).toBe(true);
      });
    });

    it('should match valid Base32 ID links with title', () => {
      const validLinks = [
        `[[${BASE32_ID}|Base32 Note]]`,
        '[[01234567890123456789012345|All Numeric]]',
      ];

      validLinks.forEach((link) => {
        const regex = new RegExp(LINK_PATTERN.source, LINK_PATTERN.flags);
        expect(regex.test(link)).toBe(true);
      });
    });

    it('should match links with pipe character in title', () => {
      const link = `[[${FULL_UUID}|Fix A | B issue]]`;
      const regex = new RegExp(LINK_PATTERN.source, LINK_PATTERN.flags);
      expect(regex.test(link)).toBe(true);
    });

    it('should NOT match links without title (old format)', () => {
      const invalidLinks = [`[[${FULL_UUID}]]`, `[[${COMPACT_UUID}]]`, `[[${BASE32_ID}]]`];

      invalidLinks.forEach((link) => {
        const regex = new RegExp(LINK_PATTERN.source, LINK_PATTERN.flags);
        expect(regex.test(link)).toBe(false);
      });
    });

    it('should not match invalid link formats', () => {
      const invalidLinks = [
        '[[not-a-uuid|title]]',
        `[[${FULL_UUID}|]]`, // Empty title
        `[${FULL_UUID}|title]`, // Single brackets
        '', // Empty
      ];

      invalidLinks.forEach((link) => {
        const regex = new RegExp(LINK_PATTERN.source, LINK_PATTERN.flags);
        expect(regex.test(link)).toBe(false);
      });
    });
  });

  describe('extractLinks', () => {
    it('should extract single full EntityId link from text', () => {
      const text = `Check out this note: [[${FULL_UUID}|My Note]]`;
      const links = extractLinks(text);

      expect(links).toHaveLength(1);
      expect(links[0]).toBe(FULL_UUID);
    });

    it('should extract single compact EntityId link from text', () => {
      const text = `Check out this note: [[${COMPACT_UUID}|My Note]]`;
      const links = extractLinks(text);

      expect(links).toHaveLength(1);
      expect(links[0]).toBe(COMPACT_UUID);
    });

    it('should extract single Base32 ID link from text', () => {
      const text = `Check out this note: [[${BASE32_ID}|My Note]]`;
      const links = extractLinks(text);

      expect(links).toHaveLength(1);
      expect(links[0]).toBe(BASE32_ID);
    });

    it('should extract mixed full and compact EntityId links', () => {
      const text = `
        Full EntityId: [[${FULL_UUID}|Note A]]
        Compact: [[${COMPACT_UUID}|Note B]]
      `;
      const links = extractLinks(text);

      expect(links).toHaveLength(2);
      expect(links).toContain(FULL_UUID);
      expect(links).toContain(COMPACT_UUID);
    });

    it('should extract mixed full EntityId, Base32, and compact EntityId links', () => {
      const text = `
        Full EntityId: [[${FULL_UUID}|Note A]]
        Base32: [[${BASE32_ID}|Note B]]
        Compact: [[${COMPACT_UUID}|Note C]]
      `;
      const links = extractLinks(text);

      expect(links).toHaveLength(3);
      expect(links).toContain(FULL_UUID);
      expect(links).toContain(BASE32_ID);
      expect(links).toContain(COMPACT_UUID);
    });

    it('should extract multiple links from text', () => {
      const text = `
        First link: [[${FULL_UUID}|Note A]]
        Second link: [[660e8400-e29b-41d4-a716-446655440111|Note B]]
        Third link: [[770e8400-e29b-41d4-a716-446655440222|Note C]]
      `;
      const links = extractLinks(text);

      expect(links).toHaveLength(3);
      expect(links).toContain(FULL_UUID);
      expect(links).toContain('660e8400-e29b-41d4-a716-446655440111');
      expect(links).toContain('770e8400-e29b-41d4-a716-446655440222');
    });

    it('should remove duplicate links', () => {
      const text = `
        First mention: [[${FULL_UUID}|Note]]
        Second mention: [[${FULL_UUID}|Same Note]]
      `;
      const links = extractLinks(text);

      expect(links).toHaveLength(1);
      expect(links[0]).toBe(FULL_UUID);
    });

    it('should normalize UUIDs to lowercase', () => {
      const text = '[[550E8400-E29B-41D4-A716-446655440000|Uppercase]]';
      const links = extractLinks(text);

      expect(links).toHaveLength(1);
      expect(links[0]).toBe(FULL_UUID);
    });

    it('should handle mixed case duplicates', () => {
      const text = `
        [[${FULL_UUID}|Note]]
        [[550E8400-E29B-41D4-A716-446655440000|Same Note]]
      `;
      const links = extractLinks(text);

      expect(links).toHaveLength(1);
      expect(links[0]).toBe(FULL_UUID);
    });

    it('should return empty array for text without links', () => {
      const texts = [
        'No links here',
        `Invalid link [[not-a-uuid|title]]`,
        `Single bracket [${FULL_UUID}|title]`,
        '',
      ];

      texts.forEach((text) => {
        expect(extractLinks(text)).toEqual([]);
      });
    });

    it('should handle null and undefined inputs', () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
      expect(extractLinks(null as any)).toEqual([]);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
      expect(extractLinks(undefined as any)).toEqual([]);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
      expect(extractLinks(123 as any)).toEqual([]);
    });

    it('should extract links at start, middle, and end of text', () => {
      const text = `[[${FULL_UUID}|At Start]] at start
      Middle link [[660e8400-e29b-41d4-a716-446655440111|In Middle]] here
      At end [[770e8400-e29b-41d4-a716-446655440222|At End]]`;

      const links = extractLinks(text);

      expect(links).toHaveLength(3);
    });

    it('should handle adjacent links', () => {
      const text = `[[${FULL_UUID}|Note A]][[660e8400-e29b-41d4-a716-446655440111|Note B]]`;
      const links = extractLinks(text);

      expect(links).toHaveLength(2);
      expect(links).toContain(FULL_UUID);
      expect(links).toContain('660e8400-e29b-41d4-a716-446655440111');
    });

    it('should handle adjacent links with mixed ID formats', () => {
      const text = `[[${BASE32_ID}|Note A]][[${FULL_UUID}|Note B]][[${COMPACT_UUID}|Note C]]`;
      const links = extractLinks(text);

      expect(links).toHaveLength(3);
      expect(links).toContain(BASE32_ID);
      expect(links).toContain(FULL_UUID);
      expect(links).toContain(COMPACT_UUID);
    });

    it('should work with multiline text', () => {
      const text = `
        Line 1
        Link on line 2: [[${FULL_UUID}|Note A]]
        Line 3
        Another link: [[660e8400-e29b-41d4-a716-446655440111|Note B]]
        Line 5
      `;
      const links = extractLinks(text);

      expect(links).toHaveLength(2);
    });

    it('should ignore task links (T: prefix)', () => {
      const text = `Note link [[${BASE32_ID}|My Note]] and task link [[T:${BASE32_ID}|My Task]]`;
      const links = extractLinks(text);

      // Should only extract the note link, not the task link
      expect(links).toHaveLength(1);
      expect(links[0]).toBe(BASE32_ID);
    });

    it('should extract note IDs from [[N:id|title]] format', () => {
      const text = `See [[N:${BASE32_ID}|My Note]] for details`;
      const links = extractLinks(text);
      expect(links).toHaveLength(1);
      expect(links[0]).toBe(BASE32_ID);
    });

    it('should extract note IDs from both [[id|title]] and [[N:id|title]] in the same text', () => {
      const text = `Old [[${FULL_UUID}|Note A]] and new [[N:${BASE32_ID}|Note B]]`;
      const links = extractLinks(text);
      expect(links).toHaveLength(2);
      expect(links).toContain(FULL_UUID);
      expect(links).toContain(BASE32_ID);
    });

    it('should deduplicate when same note ID appears in both formats', () => {
      const text = `[[${BASE32_ID}|Note]] and [[N:${BASE32_ID}|Same Note]]`;
      const links = extractLinks(text);
      expect(links).toHaveLength(1);
      expect(links[0]).toBe(BASE32_ID);
    });

    it('should extract [[N:id|title]] with all three ID formats', () => {
      const text = `[[N:${FULL_UUID}|A]] [[N:${BASE32_ID}|B]] [[N:${COMPACT_UUID}|C]]`;
      const links = extractLinks(text);
      expect(links).toHaveLength(3);
      expect(links).toContain(FULL_UUID);
      expect(links).toContain(BASE32_ID);
      expect(links).toContain(COMPACT_UUID);
    });
  });

  describe('extractLinks with heading links', () => {
    it('should extract note ID from full UUID heading link', () => {
      const text = `See [[${FULL_UUID}#h_abc12xyz|My Note]]`;
      const links = extractLinks(text);
      expect(links).toHaveLength(1);
      expect(links[0]).toBe(FULL_UUID);
    });

    it('should extract note ID from compact UUID heading link', () => {
      const text = `See [[${COMPACT_UUID}#h_abc12xyz|My Note]]`;
      const links = extractLinks(text);
      expect(links).toHaveLength(1);
      expect(links[0]).toBe(COMPACT_UUID);
    });

    it('should extract note ID from Base32 ID heading link', () => {
      const text = `See [[${BASE32_ID}#h_abc12xyz|My Note]]`;
      const links = extractLinks(text);
      expect(links).toHaveLength(1);
      expect(links[0]).toBe(BASE32_ID);
    });

    it('should not extract anything from same-note heading link', () => {
      const text = `Jump to [[#h_abc12xyz|Section]]`;
      const links = extractLinks(text);
      expect(links).toHaveLength(0);
    });

    it('should deduplicate when same note is linked with and without heading', () => {
      const text = `See [[${FULL_UUID}|My Note]] and [[${FULL_UUID}#h_abc12xyz|Same Note Heading]]`;
      const links = extractLinks(text);
      expect(links).toHaveLength(1);
      expect(links[0]).toBe(FULL_UUID);
    });

    it('should extract both regular and heading links to different notes', () => {
      const OTHER_UUID = '660e8400-e29b-41d4-a716-446655440111';
      const text = `See [[${FULL_UUID}|Note A]] and [[${OTHER_UUID}#h_abc12xyz|Note B heading]]`;
      const links = extractLinks(text);
      expect(links).toHaveLength(2);
      expect(links).toContain(FULL_UUID);
      expect(links).toContain(OTHER_UUID);
    });

    it('should normalize UUID to lowercase in heading links', () => {
      const text = `[[550E8400-E29B-41D4-A716-446655440000#h_abc12xyz|Uppercase]]`;
      const links = extractLinks(text);
      expect(links).toHaveLength(1);
      expect(links[0]).toBe(FULL_UUID);
    });
  });

  describe('hasLinks', () => {
    it('should return true for text with links', () => {
      const text = `Check this [[${FULL_UUID}|My Note]]`;
      expect(hasLinks(text)).toBe(true);
    });

    it('should return false for text without links', () => {
      const texts = ['No links here', '[[not-a-uuid|title]]', '[single-bracket]', ''];

      texts.forEach((text) => {
        expect(hasLinks(text)).toBe(false);
      });
    });

    it('should handle null and undefined inputs', () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
      expect(hasLinks(null as any)).toBe(false);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
      expect(hasLinks(undefined as any)).toBe(false);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
      expect(hasLinks(123 as any)).toBe(false);
    });

    it('should return true for text with multiple links', () => {
      const text = `
        [[${FULL_UUID}|Note A]]
        [[660e8400-e29b-41d4-a716-446655440111|Note B]]
      `;
      expect(hasLinks(text)).toBe(true);
    });

    it('should return true for text with only a heading link', () => {
      const text = `See [[${FULL_UUID}#h_abc12xyz|My Note]]`;
      expect(hasLinks(text)).toBe(true);
    });

    it('should return false for text with only a same-note heading link', () => {
      const text = `Jump to [[#h_abc12xyz|Section]]`;
      expect(hasLinks(text)).toBe(false);
    });
  });

  describe('LINK_WITH_HEADING_PATTERN', () => {
    it('should match links without heading but with title', () => {
      const validLinks = [
        `[[${FULL_UUID}|My Note]]`,
        `[[${COMPACT_UUID}|My Note]]`,
        `[[${BASE32_ID}|My Note]]`,
      ];

      validLinks.forEach((link) => {
        const regex = new RegExp(LINK_WITH_HEADING_PATTERN.source, LINK_WITH_HEADING_PATTERN.flags);
        expect(regex.test(link)).toBe(true);
      });
    });

    it('should match links with heading ID and title', () => {
      const validLinks = [
        `[[${FULL_UUID}#h_Abc12xYz|My Note]]`,
        `[[${FULL_UUID}#h_AAAAAAAA|My Note]]`,
        `[[${FULL_UUID}#h_12345678|My Note]]`,
        `[[${COMPACT_UUID}#h_a_b-c_d-|My Note]]`,
        `[[${BASE32_ID}#h_Abc12xYz|My Note]]`,
      ];

      validLinks.forEach((link) => {
        const regex = new RegExp(LINK_WITH_HEADING_PATTERN.source, LINK_WITH_HEADING_PATTERN.flags);
        expect(regex.test(link)).toBe(true);
      });
    });

    it('should match same-note heading links with title', () => {
      const validLinks = [
        '[[#h_Abc12xYz|Section Title]]',
        '[[#h_AAAAAAAA|Introduction]]',
        '[[#h_12345678|Summary]]',
      ];

      validLinks.forEach((link) => {
        const regex = new RegExp(LINK_WITH_HEADING_PATTERN.source, LINK_WITH_HEADING_PATTERN.flags);
        expect(regex.test(link)).toBe(true);
      });
    });

    it('should NOT match links without title (old format)', () => {
      const invalidLinks = [`[[${FULL_UUID}]]`, `[[${FULL_UUID}#h_Abc12xYz]]`, '[[#h_Abc12xYz]]'];

      invalidLinks.forEach((link) => {
        const regex = new RegExp(LINK_WITH_HEADING_PATTERN.source, LINK_WITH_HEADING_PATTERN.flags);
        expect(regex.test(link)).toBe(false);
      });
    });

    it('should not match invalid heading IDs', () => {
      const invalidLinks = [
        `[[${FULL_UUID}#|My Note]]`, // Empty heading
        `[[${FULL_UUID}#my-heading|My Note]]`, // Not h_ format
        `[[${FULL_UUID}#h_short|My Note]]`, // Too short
        `[[${FULL_UUID}#h_toolongid|My Note]]`, // Too long
        '[[#|My Note]]', // Empty same-note heading
        '[[#introduction|My Note]]', // Not h_ format
      ];

      invalidLinks.forEach((link) => {
        const regex = new RegExp(LINK_WITH_HEADING_PATTERN.source, LINK_WITH_HEADING_PATTERN.flags);
        expect(regex.test(link)).toBe(false);
      });
    });

    it('should capture note ID, heading ID, and title separately', () => {
      const regex = new RegExp(LINK_WITH_HEADING_PATTERN.source, LINK_WITH_HEADING_PATTERN.flags);

      // Full EntityId with heading and title
      let match = regex.exec(`[[${FULL_UUID}#h_Abc12xYz|My Note]]`);
      expect(match).not.toBeNull();
      expect(match![1]).toBe(FULL_UUID);
      expect(match![2]).toBe('h_Abc12xYz');
      expect(match![3]).toBe('My Note');

      regex.lastIndex = 0;

      // Note link with title, no heading
      match = regex.exec(`[[${FULL_UUID}|My Note]]`);
      expect(match).not.toBeNull();
      expect(match![1]).toBe(FULL_UUID);
      expect(match![2]).toBeUndefined();
      expect(match![3]).toBe('My Note');

      regex.lastIndex = 0;

      // Same-note link with title
      match = regex.exec('[[#h_Abc12xYz|Section Title]]');
      expect(match).not.toBeNull();
      expect(match![1]).toBeUndefined();
      expect(match![2]).toBe('h_Abc12xYz');
      expect(match![3]).toBe('Section Title');
    });
  });

  describe('extractHeadingFromLink', () => {
    it('should extract heading ID from link with heading and title', () => {
      expect(extractHeadingFromLink(`[[${FULL_UUID}#h_Abc12xYz|My Note]]`)).toBe('h_Abc12xYz');
      expect(extractHeadingFromLink(`[[${COMPACT_UUID}#h_intro123|My Note]]`)).toBe('h_intro123');
      expect(extractHeadingFromLink(`[[${BASE32_ID}#h_section1|My Note]]`)).toBe('h_section1');
      expect(extractHeadingFromLink('[[#h_section1|Section]]')).toBe('h_section1');
    });

    it('should return null for links without heading', () => {
      expect(extractHeadingFromLink(`[[${FULL_UUID}|My Note]]`)).toBeNull();
      expect(extractHeadingFromLink(`[[${COMPACT_UUID}|My Note]]`)).toBeNull();
      expect(extractHeadingFromLink(`[[${BASE32_ID}|My Note]]`)).toBeNull();
    });

    it('should return null for invalid links', () => {
      expect(extractHeadingFromLink('not a link')).toBeNull();
      expect(extractHeadingFromLink('[[invalid]]')).toBeNull();
      expect(extractHeadingFromLink('')).toBeNull();
    });
  });

  describe('isSameNoteLink', () => {
    it('should return true for same-note heading links with title', () => {
      expect(isSameNoteLink('[[#h_Abc12xYz|Section]]')).toBe(true);
      expect(isSameNoteLink('[[#h_intro123|Introduction]]')).toBe(true);
    });

    it('should return false for links with note ID', () => {
      expect(isSameNoteLink(`[[${FULL_UUID}|My Note]]`)).toBe(false);
      expect(isSameNoteLink(`[[${FULL_UUID}#h_Abc12xYz|My Note]]`)).toBe(false);
      expect(isSameNoteLink(`[[${COMPACT_UUID}|My Note]]`)).toBe(false);
    });

    it('should return false for invalid links', () => {
      expect(isSameNoteLink('not a link')).toBe(false);
      expect(isSameNoteLink('[[invalid]]')).toBe(false);
      expect(isSameNoteLink('')).toBe(false);
    });
  });

  describe('NOTE_LINK_PATTERN', () => {
    it('should match [[N:id|title]] with Base32 ID', () => {
      const regex = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
      expect(regex.test(`[[N:${BASE32_ID}|My Note]]`)).toBe(true);
    });

    it('should match [[N:id|title]] with full EntityId', () => {
      const regex = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
      expect(regex.test(`[[N:${FULL_UUID}|My Note]]`)).toBe(true);
    });

    it('should match [[N:id|title]] with compact EntityId', () => {
      const regex = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
      expect(regex.test(`[[N:${COMPACT_UUID}|My Note]]`)).toBe(true);
    });

    it('should be case-insensitive for N: prefix', () => {
      const regex1 = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
      expect(regex1.test(`[[N:${BASE32_ID}|My Note]]`)).toBe(true);
      const regex2 = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
      expect(regex2.test(`[[n:${BASE32_ID}|My Note]]`)).toBe(true);
    });

    it('should NOT match bare [[id|title]] (no N: prefix)', () => {
      const regex = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
      expect(regex.test(`[[${BASE32_ID}|My Note]]`)).toBe(false);
      expect(regex.test(`[[${FULL_UUID}|My Note]]`)).toBe(false);
    });

    it('should NOT match [[T:id|title]] task links', () => {
      const regex = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
      expect(regex.test(`[[T:${BASE32_ID}|My Task]]`)).toBe(false);
    });

    it('should NOT match links without title', () => {
      const regex = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
      expect(regex.test(`[[N:${BASE32_ID}]]`)).toBe(false);
      expect(regex.test(`[[N:${BASE32_ID}|]]`)).toBe(false);
    });

    it('should match title with pipe character', () => {
      const regex = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
      expect(regex.test(`[[N:${BASE32_ID}|Fix A | B issue]]`)).toBe(true);
    });

    it('should match [[N:id#heading|title]] with a heading suffix', () => {
      const regex = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
      expect(regex.test(`[[N:${BASE32_ID}#${HEADING_ID}|My Note]]`)).toBe(true);
    });
  });

  describe('parseNoteLink', () => {
    it('should parse [[N:id|title]] with Base32 ID', () => {
      const result = parseNoteLink(`[[N:${BASE32_ID}|My Note]]`);
      expect(result).toEqual({ noteId: BASE32_ID, headingId: null, title: 'My Note' });
    });

    it('should parse [[N:id|title]] with full EntityId', () => {
      const result = parseNoteLink(`[[N:${FULL_UUID}|My Note]]`);
      expect(result).toEqual({ noteId: FULL_UUID, headingId: null, title: 'My Note' });
    });

    it('should parse [[N:id|title]] with compact EntityId', () => {
      const result = parseNoteLink(`[[N:${COMPACT_UUID}|My Note]]`);
      expect(result).toEqual({ noteId: COMPACT_UUID, headingId: null, title: 'My Note' });
    });

    it('should handle lowercase n: prefix', () => {
      const result = parseNoteLink(`[[n:${BASE32_ID}|My Note]]`);
      expect(result).toEqual({ noteId: BASE32_ID, headingId: null, title: 'My Note' });
    });

    it('should parse [[N:id#heading|title]] with a heading suffix', () => {
      const result = parseNoteLink(`[[N:${BASE32_ID}#${HEADING_ID}|My Note]]`);
      expect(result).toEqual({ noteId: BASE32_ID, headingId: HEADING_ID, title: 'My Note' });
    });

    it('should handle title with pipe', () => {
      const result = parseNoteLink(`[[N:${BASE32_ID}|Fix A | B]]`);
      expect(result).not.toBeNull();
      expect(result!.title).toBe('Fix A | B');
    });

    it('should return null for bare [[id|title]]', () => {
      expect(parseNoteLink(`[[${BASE32_ID}|My Note]]`)).toBeNull();
    });

    it('should return null for task links', () => {
      expect(parseNoteLink(`[[T:${BASE32_ID}|My Task]]`)).toBeNull();
    });

    it('should return null for missing title', () => {
      expect(parseNoteLink(`[[N:${BASE32_ID}]]`)).toBeNull();
    });

    it('should return null for empty/invalid input', () => {
      expect(parseNoteLink('')).toBeNull();
      expect(parseNoteLink('not a link')).toBeNull();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
      expect(parseNoteLink(null as any)).toBeNull();
    });
  });

  describe('formatNoteLinkSyntax', () => {
    it('should format [[N:id|title]]', () => {
      expect(formatNoteLinkSyntax(BASE32_ID, 'My Note')).toBe(`[[N:${BASE32_ID}|My Note]]`);
    });

    it('should work with full EntityId', () => {
      expect(formatNoteLinkSyntax(FULL_UUID, 'My Note')).toBe(`[[N:${FULL_UUID}|My Note]]`);
    });

    it('should preserve title with pipe characters', () => {
      expect(formatNoteLinkSyntax(BASE32_ID, 'Fix A | B')).toBe(`[[N:${BASE32_ID}|Fix A | B]]`);
    });
  });

  describe('parseLink', () => {
    it('should parse link with note ID and title', () => {
      const result = parseLink(`[[${FULL_UUID}|My Note]]`);
      expect(result).toEqual({
        noteId: FULL_UUID,
        headingId: null,
        title: 'My Note',
      });
    });

    it('should parse link with note ID, heading, and title', () => {
      const result = parseLink(`[[${FULL_UUID}#h_Abc12xYz|My Note]]`);
      expect(result).toEqual({
        noteId: FULL_UUID,
        headingId: 'h_Abc12xYz',
        title: 'My Note',
      });
    });

    it('should parse same-note heading link with title', () => {
      const result = parseLink('[[#h_Abc12xYz|Section Title]]');
      expect(result).toEqual({
        noteId: null,
        headingId: 'h_Abc12xYz',
        title: 'Section Title',
      });
    });

    it('should parse compact EntityId links with title', () => {
      expect(parseLink(`[[${COMPACT_UUID}|My Note]]`)).toEqual({
        noteId: COMPACT_UUID,
        headingId: null,
        title: 'My Note',
      });
      expect(parseLink(`[[${COMPACT_UUID}#h_intro123|My Note]]`)).toEqual({
        noteId: COMPACT_UUID,
        headingId: 'h_intro123',
        title: 'My Note',
      });
    });

    it('should parse Base32 ID links with title', () => {
      expect(parseLink(`[[${BASE32_ID}|My Note]]`)).toEqual({
        noteId: BASE32_ID,
        headingId: null,
        title: 'My Note',
      });
      expect(parseLink(`[[${BASE32_ID}#h_section1|My Note]]`)).toEqual({
        noteId: BASE32_ID,
        headingId: 'h_section1',
        title: 'My Note',
      });
    });

    it('should normalize Base32 IDs to lowercase', () => {
      expect(parseLink('[[7ZJN42R72K7CGZY589M7JY7F7F|My Note]]')).toEqual({
        noteId: BASE32_ID,
        headingId: null,
        title: 'My Note',
      });
    });

    it('should normalize full UUIDs to lowercase but keep heading ID case', () => {
      const result = parseLink('[[550E8400-E29B-41D4-A716-446655440000#h_Abc12xYz|My Note]]');
      expect(result).toEqual({
        noteId: FULL_UUID,
        headingId: 'h_Abc12xYz',
        title: 'My Note',
      });
    });

    it('should handle title with pipe character', () => {
      const result = parseLink(`[[${FULL_UUID}|Fix A | B issue]]`);
      expect(result).not.toBeNull();
      expect(result!.title).toBe('Fix A | B issue');
    });

    it('should return null for old format (no title)', () => {
      expect(parseLink(`[[${FULL_UUID}]]`)).toBeNull();
      expect(parseLink(`[[${COMPACT_UUID}]]`)).toBeNull();
      expect(parseLink(`[[${BASE32_ID}]]`)).toBeNull();
    });

    it('should return null for invalid links', () => {
      expect(parseLink('not a link')).toBeNull();
      expect(parseLink('[[invalid]]')).toBeNull();
      expect(parseLink('')).toBeNull();
      expect(parseLink('[[#]]')).toBeNull();
      expect(parseLink('[[#my-heading]]')).toBeNull();
    });
  });

  // Near-miss note link detection
  const NEAR_MISS_27_CHAR_ID = 'rd811a679g0r4dtpa6b7rxdsnag'; // 27 chars
  const NEAR_MISS_21_CHAR_ID = 'abc123def456ghi789jkl'; // 21 chars
  const NEAR_MISS_30_CHAR_ID = 'abcdefghjkmnpqrstvwxyz01234567'; // 30 chars

  describe('NOTE_LINK_NEAR_MISS_PATTERN', () => {
    it('should match [[N:27-char-id|title]]', () => {
      const text = `[[N:${NEAR_MISS_27_CHAR_ID}|My Note]]`;
      const regex = new RegExp(
        NOTE_LINK_NEAR_MISS_PATTERN.source,
        NOTE_LINK_NEAR_MISS_PATTERN.flags
      );
      const match = regex.exec(text);
      expect(match).not.toBeNull();
      expect(match![1]).toBe(NEAR_MISS_27_CHAR_ID);
      expect(match![2]).toBe('My Note');
    });

    it('should match [[n:21-char-id|title]] (lowercase prefix)', () => {
      const text = `[[n:${NEAR_MISS_21_CHAR_ID}|Some Note]]`;
      const matches = text.match(NOTE_LINK_NEAR_MISS_PATTERN);
      expect(matches).not.toBeNull();
    });

    it('should NOT match valid 26-char Base32 [[N:id|title]]', () => {
      const text = `[[N:${BASE32_ID}|Valid Note]]`;
      const matches = text.match(NOTE_LINK_NEAR_MISS_PATTERN);
      expect(matches).toBeNull();
    });

    it('should NOT match valid 22-char compact EntityId [[N:id|title]]', () => {
      const text = `[[N:${COMPACT_UUID}|Valid Note]]`;
      const matches = text.match(NOTE_LINK_NEAR_MISS_PATTERN);
      expect(matches).toBeNull();
    });
  });

  describe('LINK_NEAR_MISS_PATTERN', () => {
    it('should match bare [[27-char-id|title]]', () => {
      const text = `[[${NEAR_MISS_27_CHAR_ID}|My Note]]`;
      const regex = new RegExp(LINK_NEAR_MISS_PATTERN.source, LINK_NEAR_MISS_PATTERN.flags);
      const match = regex.exec(text);
      expect(match).not.toBeNull();
      expect(match![1]).toBe(NEAR_MISS_27_CHAR_ID);
      expect(match![2]).toBe('My Note');
    });

    it('should match bare [[30-char-id|title]]', () => {
      const text = `[[${NEAR_MISS_30_CHAR_ID}|Another Note]]`;
      const matches = text.match(LINK_NEAR_MISS_PATTERN);
      expect(matches).not.toBeNull();
    });

    it('should NOT match valid 26-char Base32 [[id|title]]', () => {
      const text = `[[${BASE32_ID}|Valid Note]]`;
      const matches = text.match(LINK_NEAR_MISS_PATTERN);
      expect(matches).toBeNull();
    });

    it('should NOT match valid full EntityId [[id|title]]', () => {
      const text = `[[${FULL_UUID}|Valid Note]]`;
      const matches = text.match(LINK_NEAR_MISS_PATTERN);
      expect(matches).toBeNull();
    });
  });

  describe('isNearMissNoteLink', () => {
    it('should return true for near-miss [[N:id|title]]', () => {
      expect(isNearMissNoteLink(`[[N:${NEAR_MISS_27_CHAR_ID}|Some note]]`)).toBe(true);
    });

    it('should return false for valid [[N:id|title]]', () => {
      expect(isNearMissNoteLink(`[[N:${BASE32_ID}|Valid note]]`)).toBe(false);
    });

    it('should return false for empty string', () => {
      expect(isNearMissNoteLink('')).toBe(false);
    });
  });

  describe('isNearMissLink', () => {
    it('should return true for near-miss bare [[id|title]]', () => {
      expect(isNearMissLink(`[[${NEAR_MISS_27_CHAR_ID}|Some note]]`)).toBe(true);
    });

    it('should return false for valid bare [[id|title]]', () => {
      expect(isNearMissLink(`[[${BASE32_ID}|Valid note]]`)).toBe(false);
    });

    it('should return false for valid full EntityId [[id|title]]', () => {
      expect(isNearMissLink(`[[${FULL_UUID}|Valid note]]`)).toBe(false);
    });

    it('should return false for empty string', () => {
      expect(isNearMissLink('')).toBe(false);
    });
  });
});
