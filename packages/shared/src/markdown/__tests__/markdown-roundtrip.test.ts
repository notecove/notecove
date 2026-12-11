/**
 * Integration tests for Markdown Import Features
 *
 * These tests verify that the new import features work correctly:
 * - YAML frontmatter extraction
 * - Wikilink processing and resolution
 * - Heading link resolution
 * - Tag extraction
 */

import {
  markdownToProsemirror,
  markdownToProsemirrorWithMetadata,
  processWikilinks,
  resolveWikilinkMarkers,
  type ProseMirrorNode,
} from '../markdown-to-prosemirror.js';
import { extractFrontmatter, generateFrontmatter } from '../frontmatter.js';
import { prosemirrorToMarkdown } from '../../utils/prosemirror-to-markdown.js';
import { extractTags } from '../../utils/tag-extractor.js';

describe('Markdown Import Integration Tests', () => {
  describe('YAML Frontmatter', () => {
    it('should extract frontmatter and strip it from content', () => {
      const markdown = `---
pinned: true
created: 1700000000000
modified: 1700000001000
folder: /Projects/Work
---

# My Note

This is the actual content.`;

      const { metadata, content } = extractFrontmatter(markdown);

      // Verify metadata extraction
      expect(metadata).toEqual({
        pinned: true,
        created: 1700000000000,
        modified: 1700000001000,
        folder: '/Projects/Work',
      });

      // Verify content stripping
      expect(content).not.toContain('---');
      expect(content).toContain('# My Note');
      expect(content).toContain('This is the actual content.');
    });

    it('should parse content after frontmatter correctly', () => {
      const markdown = `---
pinned: true
---

# Test

Paragraph with **bold** and *italic* text.`;

      const { doc, metadata } = markdownToProsemirrorWithMetadata(markdown);

      expect(metadata?.pinned).toBe(true);
      expect(doc.content).toHaveLength(2); // heading + paragraph
      expect(doc.content![0].type).toBe('heading');
      expect(doc.content![1].type).toBe('paragraph');
    });

    it('should round-trip frontmatter generation and extraction', () => {
      const originalMetadata = {
        pinned: true,
        created: 1700000000000,
        modified: 1700000001000,
        folder: '/Archive/2023',
      };

      const frontmatter = generateFrontmatter(originalMetadata);
      const markdown = frontmatter + '\nContent here.';

      const { metadata } = extractFrontmatter(markdown);

      expect(metadata).toEqual(originalMetadata);
    });

    it('should handle null folder in frontmatter', () => {
      const markdown = `---
folder: null
---

Content`;

      const { metadata } = extractFrontmatter(markdown);
      expect(metadata?.folder).toBeNull();
    });

    it('should handle missing fields with defaults', () => {
      const markdown = `---
pinned: true
---

Content`;

      const { metadata } = extractFrontmatter(markdown);

      // extractFrontmatter only returns fields that are present
      // Missing fields are not included in the metadata object
      expect(metadata?.pinned).toBe(true);
      expect(metadata?.created).toBeUndefined();
      expect(metadata?.modified).toBeUndefined();
      expect(metadata?.folder).toBeUndefined();
    });
  });

  describe('Wikilink Processing', () => {
    it('should convert simple wikilinks to intermediate markers', () => {
      const markdown = 'See [[My Note]] for details.';
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const text = doc.content![0].content![0].text;
      expect(text).toBe('See [[__import_title__:My Note]] for details.');
    });

    it('should NOT convert task links [[T:...]] to import markers', () => {
      const markdown = 'Task link: [[T:abc123def456|My Task]] and note link: [[My Note]]';
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const text = doc.content![0].content![0].text;
      // Task links should be left unchanged
      expect(text).toContain('[[T:abc123def456|My Task]]');
      // Note links should still be converted
      expect(text).toContain('[[__import_title__:My Note]]');
    });

    it('should NOT convert task links with various formats', () => {
      const markdown = 'See [[T:7td85ffaxwcs6naswax37va3g1|Setup auth]] and [[T:short|X]]';
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const text = doc.content![0].content![0].text;
      expect(text).toContain('[[T:7td85ffaxwcs6naswax37va3g1|Setup auth]]');
      expect(text).toContain('[[T:short|X]]');
    });

    it('should NOT convert [[N:id|title]] note link aliases to import markers', () => {
      const markdown = 'See [[N:7zjn42r72k7cgzy589m7jy7f7f|My Note]] and [[My Note]] for details.';
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const text = doc.content![0].content![0].text;
      // [[N:id|title]] should be left unchanged (already a resolved link)
      expect(text).toContain('[[N:7zjn42r72k7cgzy589m7jy7f7f|My Note]]');
      // Regular wikilinks should still be converted
      expect(text).toContain('[[__import_title__:My Note]]');
      // [[N:...]] must NOT be converted to an import marker
      expect(text).not.toContain('__import_title__:N:');
    });

    it('should NOT convert [[n:id|title]] note link aliases (lowercase prefix)', () => {
      const markdown = 'Link: [[n:550e8400-e29b-41d4-a716-446655440000|Test Note]]';
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const text = doc.content![0].content![0].text;
      expect(text).toContain('[[n:550e8400-e29b-41d4-a716-446655440000|Test Note]]');
      expect(text).not.toContain('__import_title__');
    });

    it('should convert heading wikilinks to intermediate markers', () => {
      const markdown = 'See [[My Note#Introduction]] for details.';
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const text = doc.content![0].content![0].text;
      expect(text).toBe('See [[__import_title__:My Note#Introduction]] for details.');
    });

    it('should handle multiple wikilinks in same paragraph', () => {
      const markdown = 'Check [[Note A]], [[Note B]], and [[Note C#Section]].';
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const text = doc.content![0].content![0].text;
      expect(text).toContain('[[__import_title__:Note A]]');
      expect(text).toContain('[[__import_title__:Note B]]');
      expect(text).toContain('[[__import_title__:Note C#Section]]');
    });

    it('should trim whitespace from wikilink titles', () => {
      const markdown = 'See [[  Padded Title  #  Heading  ]] here.';
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const text = doc.content![0].content![0].text;
      expect(text).toBe('See [[__import_title__:Padded Title#Heading]] here.');
    });

    it('should handle wikilinks in different node types', () => {
      const markdown = `# Heading with [[Link]]

Paragraph with [[Another Link]].

- List item with [[Third Link]]

> Quote with [[Fourth Link]]`;

      const doc = markdownToProsemirror(markdown);
      processWikilinks(doc);

      const docText = JSON.stringify(doc);
      expect(docText).toContain('__import_title__:Link');
      expect(docText).toContain('__import_title__:Another Link');
      expect(docText).toContain('__import_title__:Third Link');
      expect(docText).toContain('__import_title__:Fourth Link');
    });
  });

  describe('Wikilink Resolution', () => {
    it('should resolve title markers to note IDs', () => {
      const doc: ProseMirrorNode = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'See [[__import_title__:My Note]] for details.',
              },
            ],
          },
        ],
      };

      const titleToNoteId = new Map([['my note', 'note-abc123']]);

      resolveWikilinkMarkers(doc, titleToNoteId);

      const text = doc.content![0].content![0].text;
      expect(text).toBe('See [[note-abc123|My Note]] for details.');
    });

    it('should be case-insensitive when matching titles', () => {
      const doc: ProseMirrorNode = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'See [[__import_title__:MY NOTE]] for details.',
              },
            ],
          },
        ],
      };

      const titleToNoteId = new Map([['my note', 'note-123']]);

      resolveWikilinkMarkers(doc, titleToNoteId);

      const text = doc.content![0].content![0].text;
      expect(text).toBe('See [[note-123|MY NOTE]] for details.');
    });

    it('should resolve heading markers to note and heading IDs', () => {
      const targetDoc: ProseMirrorNode = {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 2, id: 'h_intro123' },
            content: [{ type: 'text', text: 'Introduction' }],
          },
        ],
      };

      const doc: ProseMirrorNode = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'See [[__import_title__:My Note#Introduction]] for details.',
              },
            ],
          },
        ],
      };

      const titleToNoteId = new Map([['my note', 'note-456']]);
      const getNoteContent = () => targetDoc;

      resolveWikilinkMarkers(doc, titleToNoteId, getNoteContent);

      const text = doc.content![0].content![0].text;
      expect(text).toBe('See [[note-456#h_intro123|My Note]] for details.');
    });

    it('should handle missing heading by linking to note only', () => {
      const targetDoc: ProseMirrorNode = {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 2, id: 'h_abc' },
            content: [{ type: 'text', text: 'Different Heading' }],
          },
        ],
      };

      const doc: ProseMirrorNode = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'See [[__import_title__:My Note#Nonexistent]] for details.',
              },
            ],
          },
        ],
      };

      const titleToNoteId = new Map([['my note', 'note-789']]);
      const getNoteContent = () => targetDoc;

      resolveWikilinkMarkers(doc, titleToNoteId, getNoteContent);

      const text = doc.content![0].content![0].text;
      // Should resolve to note only, dropping the heading reference
      expect(text).toBe('See [[note-789|My Note]] for details.');
    });

    it('should create unresolved placeholder for missing note', () => {
      const doc: ProseMirrorNode = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'See [[__import_title__:Missing Note]] for details.',
              },
            ],
          },
        ],
      };

      const titleToNoteId = new Map<string, string>();

      resolveWikilinkMarkers(doc, titleToNoteId);

      const text = doc.content![0].content![0].text;
      expect(text).toBe('See [[__unresolved__:Missing Note]] for details.');
    });

    it('should create unresolved placeholder for missing note with heading', () => {
      const doc: ProseMirrorNode = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'See [[__import_title__:Missing#Section]] for details.',
              },
            ],
          },
        ],
      };

      const titleToNoteId = new Map<string, string>();

      resolveWikilinkMarkers(doc, titleToNoteId);

      const text = doc.content![0].content![0].text;
      expect(text).toBe('See [[__unresolved__:Missing#Section]] for details.');
    });

    it('should resolve multiple wikilinks independently', () => {
      const doc: ProseMirrorNode = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Check [[__import_title__:Note A]], [[__import_title__:Missing]], and [[__import_title__:Note B]].',
              },
            ],
          },
        ],
      };

      const titleToNoteId = new Map([
        ['note a', 'note-111'],
        ['note b', 'note-222'],
      ]);

      resolveWikilinkMarkers(doc, titleToNoteId);

      const text = doc.content![0].content![0].text;
      expect(text).toContain('[[note-111|Note A]]');
      expect(text).toContain('[[__unresolved__:Missing]]');
      expect(text).toContain('[[note-222|Note B]]');
    });
  });

  describe('Tag Extraction', () => {
    it('should extract single hashtag', () => {
      const text = 'This note is about #javascript programming.';
      const tags = extractTags(text);

      expect(tags).toEqual(['javascript']);
    });

    it('should extract multiple hashtags', () => {
      const text = 'Learning #javascript, #typescript, and #react together.';
      const tags = extractTags(text);

      expect(tags).toEqual(['javascript', 'typescript', 'react']);
    });

    it('should handle hashtags at various positions', () => {
      const text = '#start in the beginning, middle #middle here, and at the end #end';
      const tags = extractTags(text);

      expect(tags).toEqual(['start', 'middle', 'end']);
    });

    it('should handle tags with underscores', () => {
      const text = 'This is #work_related and #high_priority task.';
      const tags = extractTags(text);

      expect(tags).toEqual(['work_related', 'high_priority']);
    });

    it('should support hyphens in tags', () => {
      const text = 'This is #work-related and #high-priority task.';
      const tags = extractTags(text);

      // Hyphens are supported in tag names
      expect(tags).toEqual(['work-related', 'high-priority']);
    });

    it('should ignore hashtags in URLs', () => {
      const text = 'Visit https://example.com#anchor for more #info';
      const tags = extractTags(text);

      expect(tags).toEqual(['info']);
    });

    it('should deduplicate tags', () => {
      const text = 'Tagged #test and #test and #test multiple times.';
      const tags = extractTags(text);

      expect(tags).toEqual(['test']);
    });

    it('should return empty array for text without tags', () => {
      const text = 'No tags here, just plain text without any hashtags.';
      const tags = extractTags(text);

      expect(tags).toEqual([]);
    });

    it('should handle tags in markdown formatted text', () => {
      const markdown = `# Heading with #tag1

Paragraph with **bold** #tag2 and *italic* #tag3.

- List with #tag4
- Another #tag5

\`\`\`javascript
// Code with #tag6 (should be ignored in code blocks)
\`\`\`

> Quote with #tag7`;

      // Note: extractTags works on plain text, so it will find all tags
      // In actual import, we extract from contentText which is plain text
      const tags = extractTags(markdown);

      // Should find all tags, including in code (extractTags doesn't parse markdown)
      expect(tags).toContain('tag1');
      expect(tags).toContain('tag2');
      expect(tags).toContain('tag3');
      expect(tags).toContain('tag4');
      expect(tags).toContain('tag5');
      expect(tags).toContain('tag6');
      expect(tags).toContain('tag7');
    });
  });

  describe('Full Import Flow Integration', () => {
    it('should handle complete import with all features', () => {
      const markdown = `---
pinned: true
created: 1700000000000
modified: 1700000001000
folder: /Projects/Documentation
---

# Project Overview

This document covers the #project #documentation needs.

## Background

See [[Requirements Doc]] and [[Design Doc#Architecture]] for context.

## Key Points

- First point with [[Reference 1]]
- Second point with [[Reference 2#Details]]
- Tagged as #important and #review_needed`;

      // Step 1: Parse with frontmatter extraction
      const { doc, metadata } = markdownToProsemirrorWithMetadata(markdown);

      // Verify frontmatter
      expect(metadata).toEqual({
        pinned: true,
        created: 1700000000000,
        modified: 1700000001000,
        folder: '/Projects/Documentation',
      });

      // Step 2: Process wikilinks
      processWikilinks(doc);

      // Verify wikilinks converted to markers
      const docText = JSON.stringify(doc);
      expect(docText).toContain('__import_title__:Requirements Doc');
      expect(docText).toContain('__import_title__:Design Doc#Architecture');
      expect(docText).toContain('__import_title__:Reference 1');
      expect(docText).toContain('__import_title__:Reference 2#Details');

      // Step 3: Resolve wikilinks
      const designDoc: ProseMirrorNode = {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 2, id: 'h_arch789' },
            content: [{ type: 'text', text: 'Architecture' }],
          },
        ],
      };

      const ref2Doc: ProseMirrorNode = {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 2, id: 'h_details456' },
            content: [{ type: 'text', text: 'Details' }],
          },
        ],
      };

      const titleToNoteId = new Map([
        ['requirements doc', 'note-req-001'],
        ['design doc', 'note-design-002'],
        ['reference 1', 'note-ref-003'],
        ['reference 2', 'note-ref-004'],
      ]);

      const getNoteContent = (noteId: string) => {
        if (noteId === 'note-design-002') return designDoc;
        if (noteId === 'note-ref-004') return ref2Doc;
        return null;
      };

      resolveWikilinkMarkers(doc, titleToNoteId, getNoteContent);

      // Verify wikilinks resolved (new format: [[noteId|title]] or [[noteId#headingId|title]])
      const resolvedText = JSON.stringify(doc);
      expect(resolvedText).toContain('[[note-req-001|Requirements Doc]]');
      expect(resolvedText).toContain('[[note-design-002#h_arch789|Design Doc]]');
      expect(resolvedText).toContain('[[note-ref-003|Reference 1]]');
      expect(resolvedText).toContain('[[note-ref-004#h_details456|Reference 2]]');

      // Step 4: Extract tags from content
      // In actual import, this would be from contentText
      const contentText = markdown.split('---')[2] || '';
      const tags = extractTags(contentText);

      expect(tags).toContain('project');
      expect(tags).toContain('documentation');
      expect(tags).toContain('important');
      expect(tags).toContain('review_needed');
    });

    it('should handle unresolved references gracefully', () => {
      const markdown = `Check [[Existing Note]] and [[Missing Note]].`;

      const doc = markdownToProsemirror(markdown);
      processWikilinks(doc);

      const titleToNoteId = new Map([['existing note', 'note-001']]);

      resolveWikilinkMarkers(doc, titleToNoteId);

      const text = doc.content![0].content![0].text;
      expect(text).toContain('[[note-001|Existing Note]]');
      expect(text).toContain('[[__unresolved__:Missing Note]]');
    });
  });

  describe('Edge Cases', () => {
    it('should handle malformed YAML frontmatter gracefully', () => {
      const markdown = `---
pinned: [unclosed bracket
created: not-a-number
---

Content here.`;

      const { metadata, content } = extractFrontmatter(markdown);

      // Malformed YAML should return null metadata but preserve content
      expect(metadata).toBeNull();
      expect(content).toContain('Content here.');
    });

    it('should handle empty document', () => {
      const markdown = '';
      const doc = markdownToProsemirror(markdown);

      expect(doc.type).toBe('doc');
      expect(doc.content).toHaveLength(0);
    });

    it('should handle document with only frontmatter', () => {
      const markdown = `---
pinned: true
---
`;

      const { doc, metadata } = markdownToProsemirrorWithMetadata(markdown);

      expect(metadata?.pinned).toBe(true);
      expect(doc.content).toHaveLength(0);
    });

    it('should handle wikilinks with special characters', () => {
      const markdown = 'See [[Note: Version 2.0 (Final)]] here.';
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const text = doc.content![0].content![0].text;
      expect(text).toContain('__import_title__:Note: Version 2.0 (Final)');
    });

    it('should handle wikilinks with brackets in title', () => {
      const markdown = 'See [[Note [Draft]]] here.';
      const doc = markdownToProsemirror(markdown);

      // Wikilinks only match up to the first closing bracket
      // So [[Note [Draft]]] will match as [[Note [Draft]]
      processWikilinks(doc);

      const text = doc.content![0].content![0].text;
      // The wikilink pattern matches [[...]] so it should work
      expect(text).toContain('__import_title__');
    });

    it('should handle very long note titles', () => {
      const longTitle = 'A'.repeat(200);
      const markdown = `See [[${longTitle}]] here.`;
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const titleToNoteId = new Map([[longTitle.toLowerCase(), 'note-123']]);
      resolveWikilinkMarkers(doc, titleToNoteId);

      const text = doc.content![0].content![0].text;
      expect(text).toContain('[[note-123|');
    });

    it('should handle circular wikilink references', () => {
      // Note A links to Note B, Note B links to Note A
      // This is allowed and should resolve correctly
      const markdownA = 'A links to [[Note B]].';
      const markdownB = 'B links to [[Note A]].';

      const docA = markdownToProsemirror(markdownA);
      const docB = markdownToProsemirror(markdownB);

      processWikilinks(docA);
      processWikilinks(docB);

      const titleToNoteId = new Map([
        ['note a', 'note-aaa'],
        ['note b', 'note-bbb'],
      ]);

      resolveWikilinkMarkers(docA, titleToNoteId);
      resolveWikilinkMarkers(docB, titleToNoteId);

      expect(docA.content![0].content![0].text).toContain('[[note-bbb|Note B]]');
      expect(docB.content![0].content![0].text).toContain('[[note-aaa|Note A]]');
    });

    it('should handle duplicate wikilinks in same note', () => {
      const markdown = 'See [[Note A]], [[Note A]], and [[Note A]] again.';
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const titleToNoteId = new Map([['note a', 'note-123']]);
      resolveWikilinkMarkers(doc, titleToNoteId);

      const text = doc.content![0].content![0].text;
      // All three should resolve to the same note ID (with embedded title)
      const matches = text.match(/\[\[note-123\|Note A\]\]/g);
      expect(matches).toHaveLength(3);
    });

    it('should handle wikilinks with Unicode characters', () => {
      const markdown = 'See [[日本語ノート]] and [[Note with émojis 🎉]] here.';
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const text = doc.content![0].content![0].text;
      expect(text).toContain('__import_title__:日本語ノート');
      expect(text).toContain('__import_title__:Note with émojis 🎉');
    });

    it('should handle tags with maximum length', () => {
      const longTag = 'a'.repeat(60); // Exceeds MAX_TAG_LENGTH (50)
      const text = `This has #${longTag}`;
      const tags = extractTags(text);

      // Tag should be truncated to 50 characters
      expect(tags).toHaveLength(1);
      expect(tags[0].length).toBe(50);
    });

    it('should handle frontmatter with very large timestamps', () => {
      const futureTimestamp = 9999999999999; // Far future date
      const markdown = `---
created: ${futureTimestamp}
modified: ${futureTimestamp}
---

Content`;

      const { metadata } = extractFrontmatter(markdown);

      expect(metadata?.created).toBe(futureTimestamp);
      expect(metadata?.modified).toBe(futureTimestamp);
    });

    it('should handle deeply nested folder paths', () => {
      const deepPath = '/Level1/Level2/Level3/Level4/Level5/Level6';
      const markdown = `---
folder: ${deepPath}
---

Content`;

      const { metadata } = extractFrontmatter(markdown);

      expect(metadata?.folder).toBe(deepPath);
    });

    it('should handle folder paths with special characters', () => {
      const specialPath = '/Projects/Client (Active)/Version 2.0 [Draft]';
      const markdown = `---
folder: ${specialPath}
---

Content`;

      const { metadata } = extractFrontmatter(markdown);

      expect(metadata?.folder).toBe(specialPath);
    });

    it('should handle mixed wikilink formats in same text', () => {
      const markdown = 'See [[Note 1]], [[Note 2#Section]], [[Note 3]], and [[Note 4#Heading]].';
      const doc = markdownToProsemirror(markdown);

      processWikilinks(doc);

      const text = doc.content![0].content![0].text;
      expect(text).toContain('__import_title__:Note 1]]');
      expect(text).toContain('__import_title__:Note 2#Section]]');
      expect(text).toContain('__import_title__:Note 3]]');
      expect(text).toContain('__import_title__:Note 4#Heading]]');
    });
  });

  describe('Table round-trip', () => {
    const roundTrip = (md: string): string =>
      prosemirrorToMarkdown(
        markdownToProsemirror(md) as Parameters<typeof prosemirrorToMarkdown>[0]
      );

    it('round-trips a table with header, alignment, marks and escaped pipes', () => {
      const md =
        '| Name | Qty | Note |\n| --- | ---: | :---: |\n| **Bob** | 3 | a\\|b |\n| *Eve* | 4 |  |';
      expect(roundTrip(md)).toBe(md);
    });

    it('round-trips a table between paragraphs', () => {
      const md = 'before\n\n| H |\n| --- |\n| v |\n\nafter';
      expect(roundTrip(md)).toBe(md);
    });

    it('a headerless table comes back with an empty header row (stable thereafter)', () => {
      const once = '|  |  |\n| --- | --- |\n| A | B |';
      expect(roundTrip(once)).toBe(once);
    });
  });

  describe("Won't-do task item round-trip", () => {
    const roundTrip = (md: string): string =>
      prosemirrorToMarkdown(
        markdownToProsemirror(md) as Parameters<typeof prosemirrorToMarkdown>[0]
      );

    it("round-trips a list with a won't-do item followed by undone items", () => {
      const md = '- [-] wont do\n- [x] done\n- [ ] c\n- [ ] d\n- [ ] e';
      expect(roundTrip(md)).toBe(md);

      // Markdown alone can't tell a task from a plain item reading "[-] ...", so check structure
      const items = markdownToProsemirror(md).content![0].content!;
      expect(items.map((i) => i.type)).toEqual(Array(5).fill('taskItem'));
      expect(items.map((i) => i.attrs!['checked'])).toEqual([
        'nope',
        'checked',
        'unchecked',
        'unchecked',
        'unchecked',
      ]);
    });

    it('serializes a nope taskItem to [-] and parses it back to nope', () => {
      const doc = {
        type: 'doc',
        content: [
          {
            type: 'taskList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: 'nope' },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'skip' }] }],
              },
            ],
          },
        ],
      };
      const md = prosemirrorToMarkdown(doc);
      expect(md).toContain('[-] skip');

      const item = markdownToProsemirror(md).content![0].content![0];
      expect(item.type).toBe('taskItem');
      expect(item.attrs!['checked']).toBe('nope');
    });
  });

  describe('List item nested block round-trip (GH #75)', () => {
    const reimport = (md: string): ProseMirrorNode =>
      markdownToProsemirror(
        prosemirrorToMarkdown(
          markdownToProsemirror(md) as Parameters<typeof prosemirrorToMarkdown>[0]
        )
      );

    it('preserves a fenced code block nested in a bullet list item through an export/reimport round trip', () => {
      const md = '- Item 1\n  ```bash\n  echo hi\n  ```';
      const item = reimport(md).content![0].content![0];
      const codeBlock = item.content!.find((n: ProseMirrorNode) => n.type === 'codeBlock');
      expect(codeBlock).toEqual({
        type: 'codeBlock',
        attrs: { language: 'bash' },
        content: [{ type: 'text', text: 'echo hi' }],
      });
    });

    it('preserves an ordered list item with a nested fenced code block through an export/reimport round trip', () => {
      const md = '1. First step\n\n   ```bash\n   echo one\n   ```\n2. Second step';
      const list = reimport(md).content![0];
      expect(list.type).toBe('orderedList');
      const firstItem = list.content![0];
      const codeBlock = firstItem.content!.find((n: ProseMirrorNode) => n.type === 'codeBlock');
      expect(codeBlock).toEqual({
        type: 'codeBlock',
        attrs: { language: 'bash' },
        content: [{ type: 'text', text: 'echo one' }],
      });
    });

    it('preserves a blockquote nested in a list item through an export/reimport round trip', () => {
      const md = '- Item 1\n\n  > Quoted text';
      const item = reimport(md).content![0].content![0];
      expect(item.content).toEqual([
        { type: 'paragraph', content: [{ type: 'text', text: 'Item 1' }] },
        {
          type: 'blockquote',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Quoted text' }] }],
        },
      ]);
    });

    it('preserves a multi-paragraph blockquote nested in a list item through an export/reimport round trip', () => {
      const md = '- Item 1\n\n  > Para A\n  >\n  > Para B';
      const item = reimport(md).content![0].content![0];
      const blockquote = item.content!.find((n: ProseMirrorNode) => n.type === 'blockquote');
      expect(blockquote!.content).toEqual([
        { type: 'paragraph', content: [{ type: 'text', text: 'Para A' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Para B' }] },
      ]);
    });

    it('preserves a second paragraph in a list item through an export/reimport round trip', () => {
      const md = '- Para 1\n\n  Para 2';
      const item = reimport(md).content![0].content![0];
      expect(item.content).toEqual([
        { type: 'paragraph', content: [{ type: 'text', text: 'Para 1' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Para 2' }] },
      ]);
    });

    it('preserves a trailing paragraph after a nested fenced code block in an ordered list item (GH #75 repro)', () => {
      const md =
        '1. First step:\n\n   ```bash\n   echo one\n   ```\n2. Second step:\n\n   ```bash\n   echo two\n   ```\n\n   trailing prose after the fence, still part of item 2.';
      const list = reimport(md).content![0];
      expect(list.type).toBe('orderedList');
      const secondItem = list.content![1];
      expect(secondItem.content).toEqual([
        { type: 'paragraph', content: [{ type: 'text', text: 'Second step:' }] },
        {
          type: 'codeBlock',
          attrs: { language: 'bash' },
          content: [{ type: 'text', text: 'echo two' }],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'trailing prose after the fence, still part of item 2.' },
          ],
        },
      ]);
    });

    it('preserves a heading nested in a list item through an export/reimport round trip', () => {
      const md = '- Item 1\n\n  # Nested Heading';
      const item = reimport(md).content![0].content![0];
      expect(item.content).toEqual([
        { type: 'paragraph', content: [{ type: 'text', text: 'Item 1' }] },
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'Nested Heading' }],
        },
      ]);
    });

    it('preserves a horizontal rule and following paragraph nested in a list item through an export/reimport round trip', () => {
      const md = '- Item 1\n\n  ---\n\n  More text';
      const item = reimport(md).content![0].content![0];
      expect(item.content).toEqual([
        { type: 'paragraph', content: [{ type: 'text', text: 'Item 1' }] },
        { type: 'horizontalRule' },
        { type: 'paragraph', content: [{ type: 'text', text: 'More text' }] },
      ]);
    });

    it('preserves a table nested in a list item through an export/reimport round trip', () => {
      const md = '- Item 1\n\n  | A | B |\n  |---|---|\n  | 1 | 2 |';
      const item = reimport(md).content![0].content![0];
      const table = item.content!.find((n: ProseMirrorNode) => n.type === 'table');
      expect(table).toEqual({
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableHeader',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }],
              },
              {
                type: 'tableHeader',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }],
              },
            ],
          },
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableCell',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: '1' }] }],
              },
              {
                type: 'tableCell',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: '2' }] }],
              },
            ],
          },
        ],
      });
    });

    it('preserves a fenced code block nested in a checkbox task item through an export/reimport round trip', () => {
      const md = '- [ ] Item 1\n  ```bash\n  echo hi\n  ```';
      const item = reimport(md).content![0].content![0];
      expect(item.type).toBe('taskItem');
      const codeBlock = item.content!.find((n: ProseMirrorNode) => n.type === 'codeBlock');
      expect(codeBlock).toEqual({
        type: 'codeBlock',
        attrs: { language: 'bash' },
        content: [{ type: 'text', text: 'echo hi' }],
      });
    });

    it('preserves a blockquote nested in a checkbox task item through an export/reimport round trip', () => {
      const md = '- [ ] Item 1\n\n  > Quoted text';
      const item = reimport(md).content![0].content![0];
      expect(item.type).toBe('taskItem');
      const blockquote = item.content!.find((n: ProseMirrorNode) => n.type === 'blockquote');
      expect(blockquote).toEqual({
        type: 'blockquote',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Quoted text' }] }],
      });
    });

    it('exports and reimports a true taskList node with a nested blockquote', () => {
      const doc = {
        type: 'doc',
        content: [
          {
            type: 'taskList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: 'unchecked' },
                content: [
                  { type: 'paragraph', content: [{ type: 'text', text: 'Item 1' }] },
                  {
                    type: 'blockquote',
                    content: [
                      { type: 'paragraph', content: [{ type: 'text', text: 'Quoted text' }] },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };
      const md = prosemirrorToMarkdown(doc as Parameters<typeof prosemirrorToMarkdown>[0]);
      const reimported = markdownToProsemirror(md);
      const item = reimported.content![0].content![0];
      expect(item.type).toBe('taskItem');
      const blockquote = item.content!.find((n: ProseMirrorNode) => n.type === 'blockquote');
      expect(blockquote).toEqual({
        type: 'blockquote',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Quoted text' }] }],
      });
    });

    it('correctly indents nested content under item 11 of an ordered list (4-char marker width)', () => {
      const items = Array.from({ length: 10 }, (_, i) => ({
        type: 'listItem',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: `Step ${i + 1}` }] }],
      }));
      items.push({
        type: 'listItem',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Step 11' }] },
          {
            type: 'codeBlock',
            attrs: { language: 'bash' },
            content: [{ type: 'text', text: 'echo hi' }],
          },
        ],
      });
      const doc = { type: 'doc', content: [{ type: 'orderedList', content: items }] };

      const md = prosemirrorToMarkdown(doc as Parameters<typeof prosemirrorToMarkdown>[0]);
      const reimported = markdownToProsemirror(md);
      const list = reimported.content![0];
      expect(list.type).toBe('orderedList');
      expect(list.content).toHaveLength(11);
      const lastItem = list.content![10];
      expect(lastItem.content).toEqual([
        { type: 'paragraph', content: [{ type: 'text', text: 'Step 11' }] },
        {
          type: 'codeBlock',
          attrs: { language: 'bash' },
          content: [{ type: 'text', text: 'echo hi' }],
        },
      ]);
    });

    it('preserves a nested code block two levels deep in nested lists', () => {
      const md = '- Outer\n  - Inner\n    ```bash\n    echo hi\n    ```';
      const outer = reimport(md).content![0].content![0];
      const nestedList = outer.content!.find((n: ProseMirrorNode) => n.type === 'bulletList');
      const innerItem = nestedList!.content![0];
      const codeBlock = innerItem.content!.find((n: ProseMirrorNode) => n.type === 'codeBlock');
      expect(codeBlock).toEqual({
        type: 'codeBlock',
        attrs: { language: 'bash' },
        content: [{ type: 'text', text: 'echo hi' }],
      });
    });

    it('preserves a fenced code block that is the only (first) child of a list item, with no leading paragraph', () => {
      const doc = {
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [
                  {
                    type: 'codeBlock',
                    attrs: { language: 'bash' },
                    content: [{ type: 'text', text: 'echo hi' }],
                  },
                ],
              },
            ],
          },
        ],
      };
      const md = prosemirrorToMarkdown(doc as Parameters<typeof prosemirrorToMarkdown>[0]);
      const reimported = markdownToProsemirror(md);
      const item = reimported.content![0].content![0];
      expect(item.content).toEqual([
        {
          type: 'codeBlock',
          attrs: { language: 'bash' },
          content: [{ type: 'text', text: 'echo hi' }],
        },
      ]);
    });
  });

  describe('bold/italic/strike adjacent to code span and link (gh#119)', () => {
    /**
     * Runs doc -> markdown -> doc -> markdown ... for `cycles` full
     * export/import round trips, returning the markdown produced by each
     * cycle. Used to assert both that the first cycle fixes the input and
     * that the output is stable (idempotent) from then on - gh#119's bug was
     * that each cycle grew two more stray `*` characters inside the code
     * span's backticks.
     */
    function roundTripCycles(doc: object, cycles: number): string[] {
      const markdowns: string[] = [];
      let current = doc as Parameters<typeof prosemirrorToMarkdown>[0];
      for (let i = 0; i < cycles; i++) {
        const md = prosemirrorToMarkdown(current);
        markdowns.push(md);
        current = markdownToProsemirror(md) as Parameters<typeof prosemirrorToMarkdown>[0];
      }
      return markdowns;
    }

    it('fixes the exact gh#119 repro and keeps it stable across repeated cycles', () => {
      const doc = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Do NOT set ', marks: [{ type: 'bold' }] },
              { type: 'text', text: 'FOO_BAR', marks: [{ type: 'code' }] },
              { type: 'text', text: '.', marks: [{ type: 'bold' }] },
            ],
          },
        ],
      };

      const markdowns = roundTripCycles(doc, 4);

      // Every cycle's code span must contain exactly "FOO_BAR" - never any
      // stray "*" leaking in from the bold delimiters (the reported bug grew
      // the asterisk count by 2 on every subsequent cycle).
      for (const md of markdowns) {
        expect(md).toContain('`FOO_BAR`');
      }
      // Stable from the very first cycle onward (no growth over time).
      expect(markdowns[1]).toBe(markdowns[0]);
      expect(markdowns[2]).toBe(markdowns[0]);
      expect(markdowns[3]).toBe(markdowns[0]);
    });

    it('is stable for italic adjacent to a code span', () => {
      const doc = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'word ', marks: [{ type: 'italic' }] },
              { type: 'text', text: 'CODE', marks: [{ type: 'code' }] },
              { type: 'text', text: '.', marks: [{ type: 'italic' }] },
            ],
          },
        ],
      };

      const markdowns = roundTripCycles(doc, 3);
      for (const md of markdowns) {
        expect(md).toContain('`CODE`');
      }
      expect(markdowns[1]).toBe(markdowns[0]);
      expect(markdowns[2]).toBe(markdowns[0]);
    });

    it('is stable for strikethrough adjacent to a code span', () => {
      const doc = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'word ', marks: [{ type: 'strike' }] },
              { type: 'text', text: 'CODE', marks: [{ type: 'code' }] },
              { type: 'text', text: '.', marks: [{ type: 'strike' }] },
            ],
          },
        ],
      };

      const markdowns = roundTripCycles(doc, 3);
      for (const md of markdowns) {
        expect(md).toContain('`CODE`');
      }
      expect(markdowns[1]).toBe(markdowns[0]);
      expect(markdowns[2]).toBe(markdowns[0]);
    });

    it('is stable for bold adjacent to a link', () => {
      const doc = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'word ', marks: [{ type: 'bold' }] },
              {
                type: 'text',
                text: 'link',
                marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
              },
              { type: 'text', text: '.', marks: [{ type: 'bold' }] },
            ],
          },
        ],
      };

      const markdowns = roundTripCycles(doc, 3);
      for (const md of markdowns) {
        expect(md).toContain('[link](https://example.com)');
      }
      expect(markdowns[1]).toBe(markdowns[0]);
      expect(markdowns[2]).toBe(markdowns[0]);
    });

    it('is stable when the code span is at the very start of the paragraph', () => {
      const doc = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'CODE', marks: [{ type: 'code' }] },
              { type: 'text', text: ' word', marks: [{ type: 'bold' }] },
            ],
          },
        ],
      };

      const markdowns = roundTripCycles(doc, 3);
      for (const md of markdowns) {
        expect(md).toContain('`CODE`');
      }
      expect(markdowns[1]).toBe(markdowns[0]);
      expect(markdowns[2]).toBe(markdowns[0]);
    });

    it('is stable when the code span is at the very end of the paragraph', () => {
      const doc = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'word ', marks: [{ type: 'bold' }] },
              { type: 'text', text: 'CODE', marks: [{ type: 'code' }] },
            ],
          },
        ],
      };

      const markdowns = roundTripCycles(doc, 3);
      for (const md of markdowns) {
        expect(md).toContain('`CODE`');
      }
      expect(markdowns[1]).toBe(markdowns[0]);
      expect(markdowns[2]).toBe(markdowns[0]);
    });

    it('does not emit empty bold delimiters around a whitespace-only mark between two bold runs', () => {
      const doc = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'before', marks: [{ type: 'bold' }] },
              { type: 'text', text: ' ', marks: [{ type: 'bold' }] },
              { type: 'text', text: 'after', marks: [{ type: 'bold' }] },
            ],
          },
        ],
      };

      const markdowns = roundTripCycles(doc, 3);
      for (const md of markdowns) {
        expect(md).not.toContain('****');
      }
      expect(markdowns[1]).toBe(markdowns[0]);
      expect(markdowns[2]).toBe(markdowns[0]);
    });

    it('is stable for a code span directly nested inside bold, with no forced-reopen involved', () => {
      // Unlike the other cases in this describe block, this starts from
      // hand-authored markdown rather than a ProseMirror doc: ordinary
      // nesting (no forced-reopen token) only shows up when markdown is
      // parsed, since the editor's real schema excludes code from
      // coexisting with bold and so can never produce it directly.
      const doc = markdownToProsemirror('**bold `code`**') as Parameters<
        typeof prosemirrorToMarkdown
      >[0];

      const markdowns = roundTripCycles(doc, 4);
      for (const md of markdowns) {
        expect(md).toContain('`code`');
        expect(md).not.toContain('*code');
        expect(md).not.toContain('code*');
      }
      expect(markdowns[1]).toBe(markdowns[0]);
      expect(markdowns[2]).toBe(markdowns[0]);
      expect(markdowns[3]).toBe(markdowns[0]);
    });
  });
});
