/**
 * Tests for Heading Extraction Utilities
 */

import {
  generateHeadingSlug,
  generateHeadingId,
  isValidHeadingId,
  extractHeadingsFromText,
  extractHeadingsFromProseMirrorDoc,
  findHeadingById,
  findHeadingBySlug,
  findHeadingByText,
  ensureHeadingId,
  findAndEnsureHeadingId,
  type HeadingInfo,
} from '../heading-extractor.js';

describe('heading-extractor', () => {
  describe('generateHeadingSlug', () => {
    it('should convert heading text to lowercase slug', () => {
      expect(generateHeadingSlug('My Heading')).toBe('my-heading');
      expect(generateHeadingSlug('Introduction')).toBe('introduction');
    });

    it('should replace spaces with hyphens', () => {
      expect(generateHeadingSlug('Getting Started Guide')).toBe('getting-started-guide');
      expect(generateHeadingSlug('  Multiple   Spaces  ')).toBe('multiple-spaces');
    });

    it('should remove special characters', () => {
      expect(generateHeadingSlug("What's New?")).toBe('whats-new');
      expect(generateHeadingSlug('Section #1: Overview')).toBe('section-1-overview');
      expect(generateHeadingSlug('FAQ (Frequently Asked)')).toBe('faq-frequently-asked');
    });

    it('should collapse multiple hyphens', () => {
      expect(generateHeadingSlug('Hello - World')).toBe('hello-world');
      expect(generateHeadingSlug('A -- B --- C')).toBe('a-b-c');
    });

    it('should trim leading and trailing hyphens', () => {
      expect(generateHeadingSlug('- Leading Hyphen')).toBe('leading-hyphen');
      expect(generateHeadingSlug('Trailing Hyphen -')).toBe('trailing-hyphen');
      expect(generateHeadingSlug('- Both -')).toBe('both');
    });

    it('should handle numbers', () => {
      expect(generateHeadingSlug('Chapter 1')).toBe('chapter-1');
      expect(generateHeadingSlug('2024 Update')).toBe('2024-update');
      expect(generateHeadingSlug('Version 2.0')).toBe('version-20');
    });

    it('should handle empty or whitespace-only input', () => {
      expect(generateHeadingSlug('')).toBe('');
      expect(generateHeadingSlug('   ')).toBe('');
      expect(generateHeadingSlug('...')).toBe('');
    });

    it('should handle single character headings', () => {
      expect(generateHeadingSlug('A')).toBe('a');
      expect(generateHeadingSlug('1')).toBe('1');
    });

    it('should preserve existing hyphens in text', () => {
      expect(generateHeadingSlug('Self-Hosted Setup')).toBe('self-hosted-setup');
      expect(generateHeadingSlug('pre-release-notes')).toBe('pre-release-notes');
    });
  });

  describe('generateHeadingId', () => {
    it('should generate ID with h_ prefix', () => {
      const id = generateHeadingId();
      expect(id.startsWith('h_')).toBe(true);
    });

    it('should generate ID with correct length (10 chars total)', () => {
      const id = generateHeadingId();
      expect(id).toHaveLength(10); // h_ + 8 chars
    });

    it('should generate unique IDs', () => {
      const ids = new Set<string>();
      for (let i = 0; i < 100; i++) {
        ids.add(generateHeadingId());
      }
      expect(ids.size).toBe(100);
    });

    it('should only use base64url characters', () => {
      const id = generateHeadingId();
      expect(id).toMatch(/^h_[A-Za-z0-9_-]{8}$/);
    });
  });

  describe('isValidHeadingId', () => {
    it('should return true for valid heading IDs', () => {
      expect(isValidHeadingId('h_Abc12xYz')).toBe(true);
      expect(isValidHeadingId('h_AAAAAAAA')).toBe(true);
      expect(isValidHeadingId('h_12345678')).toBe(true);
      expect(isValidHeadingId('h_a_b-c_d-')).toBe(true);
    });

    it('should return false for invalid heading IDs', () => {
      expect(isValidHeadingId('h_Abc12x')).toBe(false); // Too short
      expect(isValidHeadingId('h_Abc12xYzZ')).toBe(false); // Too long
      expect(isValidHeadingId('Abc12xYz')).toBe(false); // Missing prefix
      expect(isValidHeadingId('x_Abc12xYz')).toBe(false); // Wrong prefix
      expect(isValidHeadingId('')).toBe(false);
      expect(isValidHeadingId('h_')).toBe(false);
    });
  });

  describe('extractHeadingsFromText', () => {
    it('should extract markdown-style headings from text', () => {
      const text = `
# Introduction
Some content here.

## Getting Started
More content.

### Setup Guide
Even more content.
`;
      const headings = extractHeadingsFromText(text);

      expect(headings).toHaveLength(3);
      expect(headings[0].text).toBe('Introduction');
      expect(headings[0].level).toBe(1);
      expect(isValidHeadingId(headings[0].id)).toBe(true);

      expect(headings[1].text).toBe('Getting Started');
      expect(headings[1].level).toBe(2);

      expect(headings[2].text).toBe('Setup Guide');
      expect(headings[2].level).toBe(3);
    });

    it('should handle all heading levels (h1-h6)', () => {
      const text = `
# H1
## H2
### H3
#### H4
##### H5
###### H6
`;
      const headings = extractHeadingsFromText(text);

      expect(headings).toHaveLength(6);
      expect(headings.map((h) => h.level)).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('should ignore non-heading lines', () => {
      const text = `
# Real Heading
This is not a heading
#Not a heading (no space)
Also not a heading #
`;
      const headings = extractHeadingsFromText(text);

      expect(headings).toHaveLength(1);
      expect(headings[0].text).toBe('Real Heading');
    });

    it('should generate unique IDs for duplicate headings', () => {
      const text = `
## Introduction
Some content.

## Introduction
More content.

## Introduction
Even more.
`;
      const headings = extractHeadingsFromText(text);

      expect(headings).toHaveLength(3);
      // Each heading should have a unique ID even with same text
      const ids = headings.map((h) => h.id);
      expect(new Set(ids).size).toBe(3);
    });

    it('should return empty array for text without headings', () => {
      const text = 'Just some plain text\nwith multiple lines\nbut no headings.';
      const headings = extractHeadingsFromText(text);

      expect(headings).toEqual([]);
    });

    it('should handle empty input', () => {
      expect(extractHeadingsFromText('')).toEqual([]);
      expect(extractHeadingsFromText('   ')).toEqual([]);
    });

    it('should trim heading text', () => {
      const text = '#   Heading With Extra Spaces   ';
      const headings = extractHeadingsFromText(text);

      expect(headings).toHaveLength(1);
      expect(headings[0].text).toBe('Heading With Extra Spaces');
    });
  });

  describe('extractHeadingsFromProseMirrorDoc', () => {
    it('should extract headings with existing IDs', () => {
      const doc = {
        content: [
          {
            type: 'heading',
            attrs: { level: 1, id: 'h_existAAA' },
            content: [{ text: 'Introduction' }],
          },
          {
            type: 'paragraph',
            content: [{ text: 'Some text' }],
          },
          {
            type: 'heading',
            attrs: { level: 2, id: 'h_existBBB' },
            content: [{ text: 'Getting Started' }],
          },
        ],
      };

      const headings = extractHeadingsFromProseMirrorDoc(doc);

      expect(headings).toHaveLength(2);
      expect(headings[0]).toEqual({
        text: 'Introduction',
        level: 1,
        id: 'h_existAAA',
      });
      expect(headings[1]).toEqual({
        text: 'Getting Started',
        level: 2,
        id: 'h_existBBB',
      });
    });

    it('should generate IDs for headings without IDs', () => {
      const doc = {
        content: [
          {
            type: 'heading',
            attrs: { level: 1 },
            content: [{ text: 'No ID Heading' }],
          },
        ],
      };

      const headings = extractHeadingsFromProseMirrorDoc(doc);

      expect(headings).toHaveLength(1);
      expect(headings[0].text).toBe('No ID Heading');
      expect(isValidHeadingId(headings[0].id)).toBe(true);
    });

    it('should generate IDs for headings with invalid IDs', () => {
      const doc = {
        content: [
          {
            type: 'heading',
            attrs: { level: 1, id: 'invalid-id' },
            content: [{ text: 'Invalid ID Heading' }],
          },
        ],
      };

      const headings = extractHeadingsFromProseMirrorDoc(doc);

      expect(headings).toHaveLength(1);
      expect(headings[0].id).not.toBe('invalid-id');
      expect(isValidHeadingId(headings[0].id)).toBe(true);
    });

    it('should handle empty document', () => {
      expect(extractHeadingsFromProseMirrorDoc({})).toEqual([]);
      expect(extractHeadingsFromProseMirrorDoc({ content: [] })).toEqual([]);
    });
  });

  describe('findHeadingById', () => {
    const headings: HeadingInfo[] = [
      { text: 'Introduction', level: 1, id: 'h_intro001' },
      { text: 'Getting Started', level: 2, id: 'h_started1' },
      { text: 'Setup Guide', level: 3, id: 'h_setup001' },
    ];

    it('should find heading by ID', () => {
      const result = findHeadingById(headings, 'h_intro001');
      expect(result).toEqual({ text: 'Introduction', level: 1, id: 'h_intro001' });
    });

    it('should return null for non-existent ID', () => {
      const result = findHeadingById(headings, 'h_notfound');
      expect(result).toBeNull();
    });

    it('should handle empty headings array', () => {
      const result = findHeadingById([], 'h_intro001');
      expect(result).toBeNull();
    });

    it('should be case-sensitive for ID matching', () => {
      const result = findHeadingById(headings, 'H_INTRO001');
      expect(result).toBeNull(); // IDs are case-sensitive
    });

    it('should return null for empty ID', () => {
      const result = findHeadingById(headings, '');
      expect(result).toBeNull();
    });

    it('should return null for null headings', () => {
      const result = findHeadingById(null as never, 'h_intro001');
      expect(result).toBeNull();
    });

    it('should return null for undefined headings', () => {
      const result = findHeadingById(undefined as never, 'h_intro001');
      expect(result).toBeNull();
    });
  });

  describe('findHeadingBySlug', () => {
    const headings: HeadingInfo[] = [
      { text: 'Introduction', level: 1, id: 'h_intro001' },
      { text: 'Getting Started', level: 2, id: 'h_started1' },
      { text: 'Setup Guide', level: 3, id: 'h_setup001' },
      { text: 'Introduction', level: 2, id: 'h_intro002' }, // Duplicate text
    ];

    it('should find heading by slug (first match)', () => {
      const result = findHeadingBySlug(headings, 'introduction');
      expect(result).toEqual({ text: 'Introduction', level: 1, id: 'h_intro001' });
    });

    it('should find heading with hyphenated slug', () => {
      const result = findHeadingBySlug(headings, 'getting-started');
      expect(result).toEqual({ text: 'Getting Started', level: 2, id: 'h_started1' });
    });

    it('should return null for non-existent slug', () => {
      const result = findHeadingBySlug(headings, 'nonexistent');
      expect(result).toBeNull();
    });

    it('should handle empty headings array', () => {
      const result = findHeadingBySlug([], 'introduction');
      expect(result).toBeNull();
    });

    it('should be case-insensitive for slug matching', () => {
      const result = findHeadingBySlug(headings, 'INTRODUCTION');
      expect(result).toEqual({ text: 'Introduction', level: 1, id: 'h_intro001' });
    });

    it('should return null for empty slug', () => {
      const result = findHeadingBySlug(headings, '');
      expect(result).toBeNull();
    });

    it('should return null for null headings', () => {
      const result = findHeadingBySlug(null as never, 'introduction');
      expect(result).toBeNull();
    });

    it('should return null for undefined headings', () => {
      const result = findHeadingBySlug(undefined as never, 'introduction');
      expect(result).toBeNull();
    });
  });

  describe('extractHeadingsFromFragment', () => {
    // Import Y.js for creating fragment test fixtures
    const Y = require('yjs');

    it('should extract headings from Y.XmlFragment', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      // Add heading elements
      const h1 = new Y.XmlElement('heading');
      h1.setAttribute('level', 1);
      h1.setAttribute('id', 'h_test0001');
      h1.insert(0, [new Y.XmlText('Introduction')]);

      const h2 = new Y.XmlElement('heading');
      h2.setAttribute('level', 2);
      h2.setAttribute('id', 'h_test0002');
      h2.insert(0, [new Y.XmlText('Getting Started')]);

      fragment.insert(0, [h1, h2]);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toHaveLength(2);
      expect(headings[0]).toEqual({
        text: 'Introduction',
        level: 1,
        id: 'h_test0001',
      });
      expect(headings[1]).toEqual({
        text: 'Getting Started',
        level: 2,
        id: 'h_test0002',
      });
    });

    it('should generate IDs for headings without IDs', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      const h1 = new Y.XmlElement('heading');
      h1.setAttribute('level', 1);
      h1.insert(0, [new Y.XmlText('No ID Heading')]);

      fragment.insert(0, [h1]);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toHaveLength(1);
      expect(headings[0].text).toBe('No ID Heading');
      expect(isValidHeadingId(headings[0].id)).toBe(true);
    });

    it('should handle headings with invalid IDs', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      const h1 = new Y.XmlElement('heading');
      h1.setAttribute('level', 1);
      h1.setAttribute('id', 'invalid-id-format');
      h1.insert(0, [new Y.XmlText('Invalid ID')]);

      fragment.insert(0, [h1]);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toHaveLength(1);
      expect(headings[0].text).toBe('Invalid ID');
      expect(headings[0].id).not.toBe('invalid-id-format');
      expect(isValidHeadingId(headings[0].id)).toBe(true);
    });

    it('should skip non-XmlElement nodes', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      const h1 = new Y.XmlElement('heading');
      h1.setAttribute('level', 1);
      h1.setAttribute('id', 'h_test0001');
      h1.insert(0, [new Y.XmlText('Heading')]);

      // Add a non-XmlElement node (just text)
      const text = new Y.XmlText('Not a heading');

      fragment.insert(0, [h1, text]);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toHaveLength(1);
      expect(headings[0].text).toBe('Heading');
    });

    it('should skip non-heading elements', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      const h1 = new Y.XmlElement('heading');
      h1.setAttribute('level', 1);
      h1.setAttribute('id', 'h_test0001');
      h1.insert(0, [new Y.XmlText('Heading')]);

      const para = new Y.XmlElement('paragraph');
      para.insert(0, [new Y.XmlText('Paragraph text')]);

      fragment.insert(0, [h1, para]);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toHaveLength(1);
      expect(headings[0].text).toBe('Heading');
    });

    it('should skip headings with empty text', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      const h1 = new Y.XmlElement('heading');
      h1.setAttribute('level', 1);
      h1.setAttribute('id', 'h_test0001');
      h1.insert(0, [new Y.XmlText('   ')]);

      const h2 = new Y.XmlElement('heading');
      h2.setAttribute('level', 2);
      h2.setAttribute('id', 'h_test0002');
      h2.insert(0, [new Y.XmlText('Valid Heading')]);

      fragment.insert(0, [h1, h2]);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toHaveLength(1);
      expect(headings[0].text).toBe('Valid Heading');
    });

    it('should extract text from nested elements', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      const h1 = new Y.XmlElement('heading');
      h1.setAttribute('level', 1);
      h1.setAttribute('id', 'h_test0001');

      // Add text and nested element
      const text1 = new Y.XmlText('Heading with ');
      const bold = new Y.XmlElement('strong');
      bold.insert(0, [new Y.XmlText('bold')]);
      const text2 = new Y.XmlText(' text');

      h1.insert(0, [text1, bold, text2]);
      fragment.insert(0, [h1]);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toHaveLength(1);
      expect(headings[0].text).toBe('Heading with bold text');
    });

    it('should handle level as string attribute', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      const h1 = new Y.XmlElement('heading');
      h1.setAttribute('level', '3');
      h1.setAttribute('id', 'h_test0001');
      h1.insert(0, [new Y.XmlText('Level 3')]);

      fragment.insert(0, [h1]);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toHaveLength(1);
      expect(headings[0].level).toBe(3);
    });

    it('should default to level 1 for invalid level', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      const h1 = new Y.XmlElement('heading');
      h1.setAttribute('level', 'invalid');
      h1.setAttribute('id', 'h_test0001');
      h1.insert(0, [new Y.XmlText('Default Level')]);

      fragment.insert(0, [h1]);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toHaveLength(1);
      expect(headings[0].level).toBe(1);
    });

    it('should handle empty fragment', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toEqual([]);
    });

    it('should strip inline formatting marks instead of emitting literal tags', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      const h1 = new Y.XmlElement('heading');
      h1.setAttribute('level', 1);
      h1.setAttribute('id', 'h_test0001');

      // Y.XmlText.toString() renders format ranges as pseudo-XML tags
      // (e.g. "<bold>Summary</bold>"); extraction must use delta-based
      // text instead so the heading text stays plain.
      const xmlText = new Y.XmlText();
      h1.insert(0, [xmlText]);
      xmlText.insert(0, 'Summary');
      xmlText.format(0, 7, { bold: {} });

      fragment.insert(0, [h1]);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toHaveLength(1);
      expect(headings[0].text).toBe('Summary');
    });

    it('should find headings nested inside a blockquote', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      const heading = new Y.XmlElement('heading');
      heading.setAttribute('level', 2);
      heading.setAttribute('id', 'h_nested01');
      heading.insert(0, [new Y.XmlText('Nested Heading')]);

      const blockquote = new Y.XmlElement('blockquote');
      blockquote.insert(0, [heading]);

      fragment.insert(0, [blockquote]);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toHaveLength(1);
      expect(headings[0]).toEqual({
        text: 'Nested Heading',
        level: 2,
        id: 'h_nested01',
      });
    });

    it('should find headings nested inside list items, in document order', () => {
      const doc = new Y.Doc();
      const fragment = doc.get('content', Y.XmlFragment);

      const topHeading = new Y.XmlElement('heading');
      topHeading.setAttribute('level', 1);
      topHeading.setAttribute('id', 'h_top00001');
      topHeading.insert(0, [new Y.XmlText('Top Heading')]);

      const nestedHeading = new Y.XmlElement('heading');
      nestedHeading.setAttribute('level', 3);
      nestedHeading.setAttribute('id', 'h_nested02');
      nestedHeading.insert(0, [new Y.XmlText('Nested In List')]);

      const listItem = new Y.XmlElement('listItem');
      listItem.insert(0, [nestedHeading]);

      const bulletList = new Y.XmlElement('bulletList');
      bulletList.insert(0, [listItem]);

      fragment.insert(0, [topHeading, bulletList]);

      const headings = require('../heading-extractor').extractHeadingsFromFragment(fragment);

      expect(headings).toHaveLength(2);
      expect(headings[0].text).toBe('Top Heading');
      expect(headings[1].text).toBe('Nested In List');
    });
  });

  describe('findHeadingByText', () => {
    it('should find heading by exact text (case-insensitive)', () => {
      const headings: HeadingInfo[] = [
        { text: 'Introduction', level: 1, id: 'h_test0001' },
        { text: 'Getting Started', level: 2, id: 'h_test0002' },
        { text: 'Conclusion', level: 1, id: 'h_test0003' },
      ];

      expect(findHeadingByText(headings, 'Introduction')).toEqual(headings[0]);
      expect(findHeadingByText(headings, 'introduction')).toEqual(headings[0]);
      expect(findHeadingByText(headings, 'INTRODUCTION')).toEqual(headings[0]);
    });

    it('should find heading by text with whitespace', () => {
      const headings: HeadingInfo[] = [{ text: 'Getting Started', level: 1, id: 'h_test0001' }];

      expect(findHeadingByText(headings, '  Getting Started  ')).toEqual(headings[0]);
    });

    it('should return null for non-existent heading', () => {
      const headings: HeadingInfo[] = [{ text: 'Introduction', level: 1, id: 'h_test0001' }];

      expect(findHeadingByText(headings, 'Not Found')).toBeNull();
    });

    it('should return null for empty array', () => {
      expect(findHeadingByText([], 'Any Text')).toBeNull();
    });

    it('should return null for empty text', () => {
      const headings: HeadingInfo[] = [{ text: 'Introduction', level: 1, id: 'h_test0001' }];

      expect(findHeadingByText(headings, '')).toBeNull();
    });

    it('should return null for null inputs', () => {
      expect(findHeadingByText(null as unknown as HeadingInfo[], 'text')).toBeNull();
      expect(findHeadingByText([], null as unknown as string)).toBeNull();
    });

    it('should handle special characters in heading text', () => {
      const headings: HeadingInfo[] = [
        { text: "What's New?", level: 1, id: 'h_test0001' },
        { text: 'Section #1: Overview', level: 2, id: 'h_test0002' },
      ];

      expect(findHeadingByText(headings, "What's New?")).toEqual(headings[0]);
      expect(findHeadingByText(headings, "what's new?")).toEqual(headings[0]);
      expect(findHeadingByText(headings, 'Section #1: Overview')).toEqual(headings[1]);
    });
  });

  describe('ensureHeadingId', () => {
    it('should return existing valid ID', () => {
      const node = {
        type: 'heading',
        attrs: { level: 1, id: 'h_test0001' },
      };

      const id = ensureHeadingId(node);

      expect(id).toBe('h_test0001');
      expect(node.attrs.id).toBe('h_test0001');
    });

    it('should generate new ID if missing', () => {
      const node = {
        type: 'heading',
        attrs: { level: 1 },
      };

      const id = ensureHeadingId(node);

      expect(id).toBeTruthy();
      expect(isValidHeadingId(id!)).toBe(true);
      expect(node.attrs.id).toBe(id);
    });

    it('should generate new ID if invalid', () => {
      const node = {
        type: 'heading',
        attrs: { level: 1, id: 'invalid-id' },
      };

      const id = ensureHeadingId(node);

      expect(id).toBeTruthy();
      expect(isValidHeadingId(id!)).toBe(true);
      expect(node.attrs.id).toBe(id);
      expect(node.attrs.id).not.toBe('invalid-id');
    });

    it('should create attrs object if missing', () => {
      const node = {
        type: 'heading',
      };

      const id = ensureHeadingId(node);

      expect(id).toBeTruthy();
      expect(isValidHeadingId(id!)).toBe(true);
      expect(node.attrs).toBeDefined();
      expect(node.attrs!.id).toBe(id);
    });

    it('should return null for non-heading nodes', () => {
      const node = {
        type: 'paragraph',
        attrs: {},
      };

      const id = ensureHeadingId(node);

      expect(id).toBeNull();
    });

    it('should return null for null input', () => {
      const id = ensureHeadingId(null as unknown as { type: string });

      expect(id).toBeNull();
    });
  });

  describe('findAndEnsureHeadingId', () => {
    it('should find heading by text and return existing ID', () => {
      const doc = {
        content: [
          {
            type: 'heading',
            attrs: { level: 1, id: 'h_test0001' },
            content: [{ text: 'Introduction' }],
          },
          {
            type: 'heading',
            attrs: { level: 2, id: 'h_test0002' },
            content: [{ text: 'Getting Started' }],
          },
        ],
      };

      const id = findAndEnsureHeadingId(doc, 'Introduction');

      expect(id).toBe('h_test0001');
    });

    it('should find heading case-insensitively', () => {
      const doc = {
        content: [
          {
            type: 'heading',
            attrs: { level: 1, id: 'h_test0001' },
            content: [{ text: 'Introduction' }],
          },
        ],
      };

      expect(findAndEnsureHeadingId(doc, 'introduction')).toBe('h_test0001');
      expect(findAndEnsureHeadingId(doc, 'INTRODUCTION')).toBe('h_test0001');
    });

    it('should generate ID if heading has no ID', () => {
      const doc = {
        content: [
          {
            type: 'heading',
            attrs: { level: 1 },
            content: [{ text: 'Introduction' }],
          },
        ],
      };

      const id = findAndEnsureHeadingId(doc, 'Introduction');

      expect(id).toBeTruthy();
      expect(isValidHeadingId(id!)).toBe(true);
      expect(doc.content[0].attrs!.id).toBe(id);
    });

    it('should return null if heading not found', () => {
      const doc = {
        content: [
          {
            type: 'heading',
            attrs: { level: 1, id: 'h_test0001' },
            content: [{ text: 'Introduction' }],
          },
        ],
      };

      const id = findAndEnsureHeadingId(doc, 'Not Found');

      expect(id).toBeNull();
    });

    it('should handle empty document', () => {
      const doc = { content: [] };

      const id = findAndEnsureHeadingId(doc, 'Any Text');

      expect(id).toBeNull();
    });

    it('should handle null/undefined inputs', () => {
      expect(findAndEnsureHeadingId(null as unknown as any, 'text')).toBeNull();
      expect(findAndEnsureHeadingId({ content: [] }, null as unknown as string)).toBeNull();
      expect(findAndEnsureHeadingId({ content: [] }, '')).toBeNull();
    });

    it('should handle headings with whitespace', () => {
      const doc = {
        content: [
          {
            type: 'heading',
            attrs: { level: 1, id: 'h_test0001' },
            content: [{ text: '  Introduction  ' }],
          },
        ],
      };

      const id = findAndEnsureHeadingId(doc, 'Introduction');

      expect(id).toBe('h_test0001');
    });

    it('should skip non-heading nodes', () => {
      const doc = {
        content: [
          {
            type: 'paragraph',
            content: [{ text: 'Introduction' }],
          },
          {
            type: 'heading',
            attrs: { level: 1, id: 'h_test0001' },
            content: [{ text: 'Real Heading' }],
          },
        ],
      };

      const id = findAndEnsureHeadingId(doc, 'Real Heading');

      expect(id).toBe('h_test0001');
    });
  });
});
