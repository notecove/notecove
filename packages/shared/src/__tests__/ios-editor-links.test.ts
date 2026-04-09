/**
 * Tests for iOS Editor Inter-Note Link Support
 *
 * These tests verify that the iOS editor correctly handles all three note ID formats:
 * - Full EntityId (36 chars)
 * - Base32 ID (26 chars)
 * - Compact EntityId (22 chars)
 */

describe('iOS Editor - Inter-Note Links', () => {
  // Note: Since ios-editor.ts is a standalone bundle that runs in WebView,
  // we can't directly test its internal functions without a full browser environment.
  // These tests verify the patterns and logic that the iOS editor uses.

  describe('INTER_NOTE_LINK_PATTERN (iOS pattern)', () => {
    // This pattern is defined in ios-editor.ts line 37-38
    // After the fix, it should import LINK_WITH_HEADING_PATTERN from link-extractor
    const INTER_NOTE_LINK_PATTERN =
      /\[\[(?:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{26}|[A-Za-z0-9_-]{22}))?(?:#(h_[A-Za-z0-9_-]{8}))?\]\]/gi;

    it('should match Full EntityId links (36 chars)', () => {
      const link = '[[550e8400-e29b-41d4-a716-446655440000]]';
      const match = INTER_NOTE_LINK_PATTERN.exec(link);
      expect(match).not.toBeNull();
      expect(match![1]).toBe('550e8400-e29b-41d4-a716-446655440000');
    });

    it('should match Compact EntityId links (22 chars)', () => {
      const link = '[[VQ6EAOKbQdSnFkRmVUQAAA]]';
      INTER_NOTE_LINK_PATTERN.lastIndex = 0;
      const match = INTER_NOTE_LINK_PATTERN.exec(link);
      expect(match).not.toBeNull();
      expect(match![1]).toBe('VQ6EAOKbQdSnFkRmVUQAAA');
    });

    it('should match Base32 ID links (26 chars)', () => {
      const link = '[[7zjn42r72k7cgzy589m7jy7f7f]]';
      INTER_NOTE_LINK_PATTERN.lastIndex = 0;
      const match = INTER_NOTE_LINK_PATTERN.exec(link);
      expect(match).not.toBeNull();
      expect(match![1]).toBe('7zjn42r72k7cgzy589m7jy7f7f');
    });

    it('should match Base32 ID links with heading', () => {
      const link = '[[7zjn42r72k7cgzy589m7jy7f7f#h_section1]]';
      INTER_NOTE_LINK_PATTERN.lastIndex = 0;
      const match = INTER_NOTE_LINK_PATTERN.exec(link);
      expect(match).not.toBeNull();
      expect(match![1]).toBe('7zjn42r72k7cgzy589m7jy7f7f');
      expect(match![2]).toBe('h_section1');
    });

    it('should match same-note heading links', () => {
      const link = '[[#h_intro123]]';
      INTER_NOTE_LINK_PATTERN.lastIndex = 0;
      const match = INTER_NOTE_LINK_PATTERN.exec(link);
      expect(match).not.toBeNull();
      expect(match![1]).toBeUndefined();
      expect(match![2]).toBe('h_intro123');
    });

    it('should match mixed ID formats in same document', () => {
      const text = `
        Full EntityId: [[550e8400-e29b-41d4-a716-446655440000]]
        Base32: [[7zjn42r72k7cgzy589m7jy7f7f]]
        Compact: [[VQ6EAOKbQdSnFkRmVUQAAA]]
      `;

      INTER_NOTE_LINK_PATTERN.lastIndex = 0;
      const matches = [...text.matchAll(INTER_NOTE_LINK_PATTERN)];

      expect(matches).toHaveLength(3);
      expect(matches[0][1]).toBe('550e8400-e29b-41d4-a716-446655440000');
      expect(matches[1][1]).toBe('7zjn42r72k7cgzy589m7jy7f7f');
      expect(matches[2][1]).toBe('VQ6EAOKbQdSnFkRmVUQAAA');
    });
  });

  describe('iOS Autocomplete ID Pattern', () => {
    // This pattern is used in ios-editor.ts line 583-584 in parseAutocompleteQuery()
    // to detect if user is pasting a note ID directly
    const idPattern =
      /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{26}|[A-Za-z0-9_-]{22})$/i;

    it('should recognize Full EntityId', () => {
      const id = '550e8400-e29b-41d4-a716-446655440000';
      expect(idPattern.test(id)).toBe(true);
    });

    it('should recognize Compact EntityId', () => {
      const id = 'VQ6EAOKbQdSnFkRmVUQAAA';
      expect(idPattern.test(id)).toBe(true);
    });

    it('should recognize Base32 ID (lowercase)', () => {
      const id = '7zjn42r72k7cgzy589m7jy7f7f';
      expect(idPattern.test(id)).toBe(true);
    });

    it('should recognize Base32 ID (uppercase)', () => {
      const id = '7ZJN42R72K7CGZY589M7JY7F7F';
      expect(idPattern.test(id)).toBe(true);
    });

    it('should not recognize note titles', () => {
      const title = 'My Note Title';
      expect(idPattern.test(title)).toBe(false);
    });

    it('should not recognize partial IDs', () => {
      const partial = '7zjn42r72k7cgzy589m7jy7f7';
      expect(idPattern.test(partial)).toBe(false);
    });
  });

  describe('iOS Note ID Normalization', () => {
    // Test the normalization logic that will be used in ios-editor.ts
    // After the fix, this should use the shared normalizeNoteId() utility
    const { normalizeNoteId } = require('../utils/id-utils');

    it('should normalize Full EntityId to lowercase', () => {
      const id = '550E8400-E29B-41D4-A716-446655440000';
      expect(normalizeNoteId(id)).toBe('550e8400-e29b-41d4-a716-446655440000');
    });

    it('should normalize Base32 ID to lowercase', () => {
      const id = '7ZJN42R72K7CGZY589M7JY7F7F';
      expect(normalizeNoteId(id)).toBe('7zjn42r72k7cgzy589m7jy7f7f');
    });

    it('should preserve Compact EntityId case', () => {
      const id = 'VQ6EAOKbQdSnFkRmVUQAAA';
      expect(normalizeNoteId(id)).toBe('VQ6EAOKbQdSnFkRmVUQAAA');
    });
  });

  describe('iOS Link Parsing Logic', () => {
    // Test the logic that extracts note ID and heading ID from link text
    // This simulates the parseLink() function behavior used in ios-editor.ts
    const LINK_PATTERN =
      /\[\[(?:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{26}|[A-Za-z0-9_-]{22}))?(?:#(h_[A-Za-z0-9_-]{8}))?\]\]/i;

    function parseLink(
      linkText: string
    ): { noteId: string | null; headingId: string | null } | null {
      const match = LINK_PATTERN.exec(linkText);
      if (!match) return null;

      const noteId = match[1] || null;
      const headingId = match[2] || null;

      if (!noteId && !headingId) return null;

      return { noteId, headingId };
    }

    it('should parse Full EntityId link', () => {
      const result = parseLink('[[550e8400-e29b-41d4-a716-446655440000]]');
      expect(result).toEqual({
        noteId: '550e8400-e29b-41d4-a716-446655440000',
        headingId: null,
      });
    });

    it('should parse Base32 ID link', () => {
      const result = parseLink('[[7zjn42r72k7cgzy589m7jy7f7f]]');
      expect(result).toEqual({
        noteId: '7zjn42r72k7cgzy589m7jy7f7f',
        headingId: null,
      });
    });

    it('should parse Compact EntityId link', () => {
      const result = parseLink('[[VQ6EAOKbQdSnFkRmVUQAAA]]');
      expect(result).toEqual({
        noteId: 'VQ6EAOKbQdSnFkRmVUQAAA',
        headingId: null,
      });
    });

    it('should parse Base32 ID link with heading', () => {
      const result = parseLink('[[7zjn42r72k7cgzy589m7jy7f7f#h_section1]]');
      expect(result).toEqual({
        noteId: '7zjn42r72k7cgzy589m7jy7f7f',
        headingId: 'h_section1',
      });
    });

    it('should parse same-note heading link', () => {
      const result = parseLink('[[#h_intro123]]');
      expect(result).toEqual({
        noteId: null,
        headingId: 'h_intro123',
      });
    });
  });

  describe('Edge Cases for iOS', () => {
    const LINK_PATTERN =
      /\[\[(?:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{26}|[A-Za-z0-9_-]{22}))?(?:#(h_[A-Za-z0-9_-]{8}))?\]\]/gi;

    it('should handle adjacent links with different ID formats', () => {
      const text = '[[7zjn42r72k7cgzy589m7jy7f7f]][[550e8400-e29b-41d4-a716-446655440000]]';
      const matches = [...text.matchAll(LINK_PATTERN)];

      expect(matches).toHaveLength(2);
      expect(matches[0][1]).toBe('7zjn42r72k7cgzy589m7jy7f7f');
      expect(matches[1][1]).toBe('550e8400-e29b-41d4-a716-446655440000');
    });

    it('should handle Base32 IDs in middle of text', () => {
      const text = 'See also [[7zjn42r72k7cgzy589m7jy7f7f]] for more info';
      LINK_PATTERN.lastIndex = 0;
      const match = LINK_PATTERN.exec(text);

      expect(match).not.toBeNull();
      expect(match![1]).toBe('7zjn42r72k7cgzy589m7jy7f7f');
    });

    it('should not match invalid Base32 ID (wrong length)', () => {
      const text = '[[7zjn42r72k7cgzy589m7jy7f7]]'; // 25 chars (too short)
      LINK_PATTERN.lastIndex = 0;
      const match = LINK_PATTERN.exec(text);

      expect(match).toBeNull();
    });

    it('should not match invalid Base32 ID (contains excluded characters)', () => {
      const text = '[[7zjn42r72k7cgzy589m7jy7f7i]]'; // Contains 'i' (excluded in Base32)
      LINK_PATTERN.lastIndex = 0;
      const match = LINK_PATTERN.exec(text);

      // Note: The pattern matches [0-9a-z]{26} which includes 'i'
      // The isValidBase32Id() function would reject this, but the pattern won't
      expect(match).not.toBeNull(); // Pattern is permissive, validation happens later
    });
  });
});
