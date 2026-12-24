import {
  parseWikilink,
  extractWikilinks,
  hasWikilinks,
  wikilinkMatchesTitle,
  type ParsedWikilink,
} from '../wikilink-parser.js';

describe('parseWikilink', () => {
  it('should parse simple wikilink with note title only', () => {
    const result = parseWikilink('[[My Note]]');

    expect(result).toEqual({
      noteTitle: 'My Note',
      headingText: null,
      isSameNoteLink: false,
    });
  });

  it('should parse wikilink with note title and heading', () => {
    const result = parseWikilink('[[My Note#Section 1]]');

    expect(result).toEqual({
      noteTitle: 'My Note',
      headingText: 'Section 1',
      isSameNoteLink: false,
    });
  });

  it('should parse same-note heading link', () => {
    const result = parseWikilink('[[#Section 1]]');

    expect(result).toEqual({
      noteTitle: '',
      headingText: 'Section 1',
      isSameNoteLink: true,
    });
  });

  it('should trim whitespace from note title and heading', () => {
    const result = parseWikilink('[[  My Note  #  Section 1  ]]');

    expect(result).toEqual({
      noteTitle: 'My Note',
      headingText: 'Section 1',
      isSameNoteLink: false,
    });
  });

  it('should handle note titles with special characters', () => {
    const result = parseWikilink("[[Note's Title (2024)]]");

    expect(result).toEqual({
      noteTitle: "Note's Title (2024)",
      headingText: null,
      isSameNoteLink: false,
    });
  });

  it('should handle heading text with special characters', () => {
    const result = parseWikilink('[[My Note#Section 1: Introduction & Overview]]');

    expect(result).toEqual({
      noteTitle: 'My Note',
      headingText: 'Section 1: Introduction & Overview',
      isSameNoteLink: false,
    });
  });

  it('should handle multiple # in heading text', () => {
    const result = parseWikilink('[[My Note#Section #1]]');

    expect(result).toEqual({
      noteTitle: 'My Note',
      headingText: 'Section #1',
      isSameNoteLink: false,
    });
  });

  it('should return null for empty wikilink', () => {
    const result = parseWikilink('[[]]');
    expect(result).toBeNull();
  });

  it('should return null for invalid input', () => {
    expect(parseWikilink('')).toBeNull();
    expect(parseWikilink('Not a wikilink')).toBeNull();
    expect(parseWikilink('[Single bracket]')).toBeNull();
    expect(parseWikilink(null as unknown as string)).toBeNull();
    expect(parseWikilink(undefined as unknown as string)).toBeNull();
  });

  it('should handle wikilinks with only #', () => {
    const result = parseWikilink('[[#]]');
    // Empty heading text after trim, should be null
    expect(result).toBeNull();
  });

  it('should handle very long note titles', () => {
    const longTitle = 'A'.repeat(200);
    const result = parseWikilink(`[[${longTitle}]]`);

    expect(result).toEqual({
      noteTitle: longTitle,
      headingText: null,
      isSameNoteLink: false,
    });
  });

  it('should handle very long heading text', () => {
    const longHeading = 'B'.repeat(200);
    const result = parseWikilink(`[[Note#${longHeading}]]`);

    expect(result).toEqual({
      noteTitle: 'Note',
      headingText: longHeading,
      isSameNoteLink: false,
    });
  });
});

describe('extractWikilinks', () => {
  it('should extract single wikilink', () => {
    const markdown = 'See [[My Note]] for details.';
    const result = extractWikilinks(markdown);

    expect(result).toEqual([
      {
        noteTitle: 'My Note',
        headingText: null,
        isSameNoteLink: false,
      },
    ]);
  });

  it('should extract multiple wikilinks', () => {
    const markdown = 'See [[Note A]] and [[Note B#Section 1]] for details.';
    const result = extractWikilinks(markdown);

    expect(result).toEqual([
      {
        noteTitle: 'Note A',
        headingText: null,
        isSameNoteLink: false,
      },
      {
        noteTitle: 'Note B',
        headingText: 'Section 1',
        isSameNoteLink: false,
      },
    ]);
  });

  it('should extract same-note heading links', () => {
    const markdown = 'Jump to [[#Introduction]] and [[#Conclusion]].';
    const result = extractWikilinks(markdown);

    expect(result).toEqual([
      {
        noteTitle: '',
        headingText: 'Introduction',
        isSameNoteLink: true,
      },
      {
        noteTitle: '',
        headingText: 'Conclusion',
        isSameNoteLink: true,
      },
    ]);
  });

  it('should extract wikilinks from multi-line markdown', () => {
    const markdown = `
# Title

See [[Note A]] for background.

## Section

Refer to [[Note B#Details]] and [[#Summary]].
    `.trim();

    const result = extractWikilinks(markdown);

    expect(result).toEqual([
      {
        noteTitle: 'Note A',
        headingText: null,
        isSameNoteLink: false,
      },
      {
        noteTitle: 'Note B',
        headingText: 'Details',
        isSameNoteLink: false,
      },
      {
        noteTitle: '',
        headingText: 'Summary',
        isSameNoteLink: true,
      },
    ]);
  });

  it('should return empty array for text without wikilinks', () => {
    const markdown = 'Just some text without any links.';
    const result = extractWikilinks(markdown);

    expect(result).toEqual([]);
  });

  it('should skip invalid/empty wikilinks', () => {
    const markdown = 'Valid [[Note A]] and invalid [[]] and [[#]] links.';
    const result = extractWikilinks(markdown);

    expect(result).toEqual([
      {
        noteTitle: 'Note A',
        headingText: null,
        isSameNoteLink: false,
      },
    ]);
  });

  it('should handle wikilinks at start and end of text', () => {
    const markdown = '[[Note A]] some text [[Note B]]';
    const result = extractWikilinks(markdown);

    expect(result).toEqual([
      {
        noteTitle: 'Note A',
        headingText: null,
        isSameNoteLink: false,
      },
      {
        noteTitle: 'Note B',
        headingText: null,
        isSameNoteLink: false,
      },
    ]);
  });

  it('should handle consecutive wikilinks', () => {
    const markdown = '[[Note A]][[Note B]][[Note C]]';
    const result = extractWikilinks(markdown);

    expect(result).toEqual([
      {
        noteTitle: 'Note A',
        headingText: null,
        isSameNoteLink: false,
      },
      {
        noteTitle: 'Note B',
        headingText: null,
        isSameNoteLink: false,
      },
      {
        noteTitle: 'Note C',
        headingText: null,
        isSameNoteLink: false,
      },
    ]);
  });

  it('should handle empty string input', () => {
    const result = extractWikilinks('');
    expect(result).toEqual([]);
  });

  it('should handle null/undefined input', () => {
    expect(extractWikilinks(null as unknown as string)).toEqual([]);
    expect(extractWikilinks(undefined as unknown as string)).toEqual([]);
  });

  it('should not extract markdown links', () => {
    const markdown = 'This is a [markdown link](url) not a [[wikilink]].';
    const result = extractWikilinks(markdown);

    expect(result).toEqual([
      {
        noteTitle: 'wikilink',
        headingText: null,
        isSameNoteLink: false,
      },
    ]);
  });

  it('should not extract single brackets', () => {
    const markdown = 'This [is not] a wikilink. But [[this is]].';
    const result = extractWikilinks(markdown);

    expect(result).toEqual([
      {
        noteTitle: 'this is',
        headingText: null,
        isSameNoteLink: false,
      },
    ]);
  });
});

describe('hasWikilinks', () => {
  it('should return true for text with wikilinks', () => {
    expect(hasWikilinks('See [[My Note]] for details.')).toBe(true);
    expect(hasWikilinks('[[Note A]] and [[Note B]]')).toBe(true);
    expect(hasWikilinks('Jump to [[#Section]]')).toBe(true);
  });

  it('should return false for text without wikilinks', () => {
    expect(hasWikilinks('Just plain text')).toBe(false);
    expect(hasWikilinks('This is a [markdown link](url)')).toBe(false);
    expect(hasWikilinks('[Single bracket]')).toBe(false);
  });

  it('should return false for empty/null/undefined input', () => {
    expect(hasWikilinks('')).toBe(false);
    expect(hasWikilinks(null as unknown as string)).toBe(false);
    expect(hasWikilinks(undefined as unknown as string)).toBe(false);
  });

  it('should return false for invalid wikilinks', () => {
    expect(hasWikilinks('[[]]')).toBe(false);
    expect(hasWikilinks('[[#]]')).toBe(false);
  });
});

describe('wikilinkMatchesTitle', () => {
  it('should match exact title (case-insensitive)', () => {
    const wikilink: ParsedWikilink = {
      noteTitle: 'My Note',
      headingText: null,
      isSameNoteLink: false,
    };

    expect(wikilinkMatchesTitle(wikilink, 'My Note')).toBe(true);
    expect(wikilinkMatchesTitle(wikilink, 'my note')).toBe(true);
    expect(wikilinkMatchesTitle(wikilink, 'MY NOTE')).toBe(true);
  });

  it('should not match different titles', () => {
    const wikilink: ParsedWikilink = {
      noteTitle: 'My Note',
      headingText: null,
      isSameNoteLink: false,
    };

    expect(wikilinkMatchesTitle(wikilink, 'Another Note')).toBe(false);
    expect(wikilinkMatchesTitle(wikilink, 'My Note 2')).toBe(false);
    expect(wikilinkMatchesTitle(wikilink, 'My')).toBe(false);
  });

  it('should match title even with heading present', () => {
    const wikilink: ParsedWikilink = {
      noteTitle: 'My Note',
      headingText: 'Section 1',
      isSameNoteLink: false,
    };

    expect(wikilinkMatchesTitle(wikilink, 'My Note')).toBe(true);
    expect(wikilinkMatchesTitle(wikilink, 'my note')).toBe(true);
  });

  it('should handle special characters in title', () => {
    const wikilink: ParsedWikilink = {
      noteTitle: "Note's Title (2024)",
      headingText: null,
      isSameNoteLink: false,
    };

    expect(wikilinkMatchesTitle(wikilink, "Note's Title (2024)")).toBe(true);
    expect(wikilinkMatchesTitle(wikilink, "note's title (2024)")).toBe(true);
  });

  it('should not match for same-note links', () => {
    const wikilink: ParsedWikilink = {
      noteTitle: '',
      headingText: 'Section',
      isSameNoteLink: true,
    };

    expect(wikilinkMatchesTitle(wikilink, 'Any Title')).toBe(false);
    expect(wikilinkMatchesTitle(wikilink, '')).toBe(true); // Empty matches empty
  });
});
