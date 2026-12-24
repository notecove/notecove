/**
 * Tests for markdown-export utilities
 */

import type { JSONContent } from '@tiptap/core';
import {
  prosemirrorToMarkdown,
  sanitizeFilename,
  truncateFilename,
  resolveFilenameCollision,
  extractImageReferences,
  replaceImagePlaceholders,
  type NoteTitleLookup,
} from '../markdown-export';

describe('prosemirrorToMarkdown', () => {
  const noopLookup: NoteTitleLookup = () => undefined;

  describe('basic content', () => {
    it('should return empty string for empty content', () => {
      const result = prosemirrorToMarkdown({ type: 'doc', content: [] }, noopLookup);
      expect(result).toBe('');
    });

    it('should return empty string for undefined content', () => {
      const result = prosemirrorToMarkdown({ type: 'doc' }, noopLookup);
      expect(result).toBe('');
    });
  });

  describe('paragraphs', () => {
    it('should convert simple paragraph', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Hello world' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('Hello world');
    });

    it('should convert multiple paragraphs with double newlines', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'First paragraph' }],
          },
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Second paragraph' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('First paragraph\n\nSecond paragraph');
    });

    it('should handle empty paragraph', () => {
      const content = {
        type: 'doc',
        content: [{ type: 'paragraph', content: [] }],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('');
    });
  });

  describe('headings', () => {
    it('should convert h1 heading', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 1 },
            content: [{ type: 'text', text: 'Main Title' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('# Main Title');
    });

    it('should convert h2 heading', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Sub Title' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('## Sub Title');
    });

    it('should convert h3 heading', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 3 },
            content: [{ type: 'text', text: 'Section' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('### Section');
    });

    it('should handle heading without content', () => {
      const content = {
        type: 'doc',
        content: [{ type: 'heading', attrs: { level: 1 } }],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('# ');
    });

    it('should export collapsed heading content (ignore collapsed attribute)', () => {
      // Collapsed headings should still export all content
      const content = {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 1, collapsed: true },
            content: [{ type: 'text', text: 'Collapsed Heading' }],
          },
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'This content is "hidden" in UI but should export' }],
          },
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Another Heading' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      // All content should be present regardless of collapsed state
      expect(result).toContain('# Collapsed Heading');
      expect(result).toContain('This content is "hidden" in UI but should export');
      expect(result).toContain('## Another Heading');
    });
  });

  describe('text formatting', () => {
    it('should convert bold text', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Bold', marks: [{ type: 'bold' }] }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('**Bold**');
    });

    it('should convert italic text', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Italic', marks: [{ type: 'italic' }] }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('*Italic*');
    });

    it('should convert underline text to HTML', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Underline', marks: [{ type: 'underline' }] }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('<u>Underline</u>');
    });

    it('should convert strikethrough text', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Strike', marks: [{ type: 'strike' }] }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('~~Strike~~');
    });

    it('should convert inline code', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'code', marks: [{ type: 'code' }] }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('`code`');
    });

    it('should convert links', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Click here',
                marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('[Click here](https://example.com)');
    });

    it('should apply multiple marks', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Bold Italic',
                marks: [{ type: 'bold' }, { type: 'italic' }],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('***Bold Italic***');
    });
  });

  describe('bullet lists', () => {
    it('should convert simple bullet list', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Item 1' }],
                  },
                ],
              },
              {
                type: 'listItem',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Item 2' }],
                  },
                ],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('- Item 1\n- Item 2');
    });

    it('should convert nested bullet list', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Parent' }],
                  },
                  {
                    type: 'bulletList',
                    content: [
                      {
                        type: 'listItem',
                        content: [
                          {
                            type: 'paragraph',
                            content: [{ type: 'text', text: 'Child' }],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toContain('- Parent');
      expect(result).toContain('  - Child');
    });
  });

  describe('ordered lists', () => {
    it('should convert simple ordered list', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'orderedList',
            content: [
              {
                type: 'listItem',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'First' }],
                  },
                ],
              },
              {
                type: 'listItem',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Second' }],
                  },
                ],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('1. First\n2. Second');
    });
  });

  describe('task lists', () => {
    it('should convert unchecked task item', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: 'unchecked' },
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Todo item' }],
                  },
                ],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('- [ ] Todo item');
    });

    it('should convert checked task item', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: 'checked' },
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Done item' }],
                  },
                ],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('- [x] Done item');
    });

    it('should convert nope/cancelled task item', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: 'nope' },
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Cancelled item' }],
                  },
                ],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('- [-] Cancelled item');
    });
  });

  describe('blockquotes', () => {
    it('should convert blockquote', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'blockquote',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Quote text' }],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('> Quote text');
    });

    it('should handle multi-line blockquote', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'blockquote',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Line 1' }],
              },
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Line 2' }],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      // Paragraphs in blockquotes are separated by newlines
      expect(result).toBe('> Line 1\n> Line 2');
    });

    it('should handle empty blockquote', () => {
      const content = {
        type: 'doc',
        content: [{ type: 'blockquote' }],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('>');
    });
  });

  describe('code blocks', () => {
    it('should convert code block without language', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            content: [{ type: 'text', text: 'const x = 1;' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('```\nconst x = 1;\n```');
    });

    it('should convert code block with language', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            attrs: { language: 'javascript' },
            content: [{ type: 'text', text: 'const x = 1;' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('```javascript\nconst x = 1;\n```');
    });

    it('should handle empty code block', () => {
      const content = {
        type: 'doc',
        content: [{ type: 'codeBlock', attrs: { language: 'python' } }],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('```python\n\n```');
    });

    it('should ignore showLineNumbers attribute in export (UI-only)', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            attrs: { language: 'typescript', showLineNumbers: true },
            content: [{ type: 'text', text: 'const x = 1;' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      // showLineNumbers should not affect the markdown output
      expect(result).toBe('```typescript\nconst x = 1;\n```');
    });
  });

  describe('horizontal rule', () => {
    it('should convert horizontal rule', () => {
      const content = {
        type: 'doc',
        content: [{ type: 'horizontalRule' }],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('---');
    });
  });

  describe('inter-note links', () => {
    it('should resolve inter-note links to titles', () => {
      const lookup: NoteTitleLookup = (id) => {
        if (id === 'note-123') return 'My Note Title';
        return undefined;
      };
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'See [[note-123]] for more.' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, lookup);
      expect(result).toBe('See [[My Note Title]] for more.');
    });

    it('should preserve original ID when title not found', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'See [[unknown-id]] for more.' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('See [[unknown-id]] for more.');
    });

    it('should handle multiple links in same text', () => {
      const lookup: NoteTitleLookup = (id) => {
        if (id === 'note-1') return 'First Note';
        if (id === 'note-2') return 'Second Note';
        return undefined;
      };
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Link to [[note-1]] and [[note-2]].' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, lookup);
      expect(result).toBe('Link to [[First Note]] and [[Second Note]].');
    });

    it('should be case-insensitive for note ID lookup', () => {
      const lookup: NoteTitleLookup = (id) => {
        if (id === 'note-abc') return 'ABC Note';
        return undefined;
      };
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'See [[Note-ABC]].' }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, lookup);
      expect(result).toBe('See [[ABC Note]].');
    });
  });

  describe('legacy triStateCheckbox', () => {
    it('should convert checked checkbox', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'triStateCheckbox',
            attrs: { checked: 'checked' },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('[x]');
    });

    it('should convert unchecked checkbox', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'triStateCheckbox',
            attrs: { checked: 'unchecked' },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('[ ]');
    });

    it('should convert nope checkbox', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'triStateCheckbox',
            attrs: { checked: 'nope' },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('[-]');
    });
  });

  describe('oembedUnfurl nodes', () => {
    it('should convert unfurl with title to markdown link with {.unfurl} suffix', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'oembedUnfurl',
            attrs: {
              url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
              title: 'Rick Astley - Never Gonna Give You Up',
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe(
        '[Rick Astley - Never Gonna Give You Up](https://www.youtube.com/watch?v=dQw4w9WgXcQ){.unfurl}'
      );
    });

    it('should use URL as title when no title available', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'oembedUnfurl',
            attrs: {
              url: 'https://example.com/article',
              title: null,
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('[https://example.com/article](https://example.com/article){.unfurl}');
    });

    it('should handle empty URL', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'oembedUnfurl',
            attrs: {
              url: '',
              title: 'Some Title',
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('');
    });

    it('should escape brackets in title', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'oembedUnfurl',
            attrs: {
              url: 'https://example.com',
              title: 'Article [Part 1]',
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('[Article \\[Part 1\\]](https://example.com){.unfurl}');
    });

    it('should handle unfurl with other attributes', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'oembedUnfurl',
            attrs: {
              url: 'https://github.com/anthropics/claude-code',
              title: 'Claude Code Repository',
              description: 'CLI for Claude',
              providerName: 'GitHub',
              thumbnailUrl: 'https://example.com/thumb.jpg',
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      // Only URL and title are used in markdown export, plus {.unfurl} suffix
      expect(result).toBe(
        '[Claude Code Repository](https://github.com/anthropics/claude-code){.unfurl}'
      );
    });
  });

  describe('link display mode export', () => {
    it('should export link with displayMode: link as {.link}', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Click here',
                marks: [
                  { type: 'link', attrs: { href: 'https://example.com', displayMode: 'link' } },
                ],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('[Click here](https://example.com){.link}');
    });

    it('should export link with displayMode: chip as {.chip}', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'GitHub',
                marks: [
                  { type: 'link', attrs: { href: 'https://github.com', displayMode: 'chip' } },
                ],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('[GitHub](https://github.com){.chip}');
    });

    it('should export link with displayMode: unfurl as {.unfurl}', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Video',
                marks: [
                  {
                    type: 'link',
                    attrs: { href: 'https://youtube.com/watch?v=abc', displayMode: 'unfurl' },
                  },
                ],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('[Video](https://youtube.com/watch?v=abc){.unfurl}');
    });

    it('should not add suffix for links without displayMode', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Click here',
                marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('[Click here](https://example.com)');
    });

    it('should not add suffix for links with displayMode: auto', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Click here',
                marks: [
                  { type: 'link', attrs: { href: 'https://example.com', displayMode: 'auto' } },
                ],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('[Click here](https://example.com)');
    });

    it('should not add suffix for invalid displayMode values', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Click here',
                marks: [
                  { type: 'link', attrs: { href: 'https://example.com', displayMode: 'invalid' } },
                ],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('[Click here](https://example.com)');
    });

    it('should handle multiple links with different displayModes', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Link A',
                marks: [{ type: 'link', attrs: { href: 'https://a.com', displayMode: 'link' } }],
              },
              { type: 'text', text: ' and ' },
              {
                type: 'text',
                text: 'Link B',
                marks: [{ type: 'link', attrs: { href: 'https://b.com', displayMode: 'chip' } }],
              },
              { type: 'text', text: ' and ' },
              {
                type: 'text',
                text: 'Link C',
                marks: [{ type: 'link', attrs: { href: 'https://c.com' } }],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe(
        '[Link A](https://a.com){.link} and [Link B](https://b.com){.chip} and [Link C](https://c.com)'
      );
    });
  });

  describe('tables', () => {
    const text = (t: string, marks?: { type: string; attrs?: Record<string, unknown> }[]) => ({
      type: 'text',
      text: t,
      ...(marks ? { marks } : {}),
    });
    const cell = (type: string, inline: JSONContent[], attrs?: Record<string, unknown>) => ({
      type,
      ...(attrs ? { attrs } : {}),
      content: [{ type: 'paragraph', content: inline }],
    });
    const doc = (...rows: JSONContent[][]): JSONContent => ({
      type: 'doc',
      content: [{ type: 'table', content: rows.map((r) => ({ type: 'tableRow', content: r })) }],
    });

    it('exports a table with header row, alignment and escaped pipes', () => {
      const content = doc(
        [
          cell('tableHeader', [text('Name')], { textAlign: 'left' }),
          cell('tableHeader', [text('Qty')], { textAlign: 'right' }),
        ],
        [cell('tableCell', [text('a|b')]), cell('tableCell', [text('3')])]
      );
      expect(prosemirrorToMarkdown(content, noopLookup)).toBe(
        '| Name | Qty |\n| --- | ---: |\n| a\\|b | 3 |'
      );
    });

    it('emits an empty header row when the first row has no header cells', () => {
      const content = doc(
        [cell('tableCell', [text('A')]), cell('tableCell', [text('B')])],
        [cell('tableCell', [text('C')]), cell('tableCell', [text('D')])]
      );
      expect(prosemirrorToMarkdown(content, noopLookup)).toBe(
        '|  |  |\n| --- | --- |\n| A | B |\n| C | D |'
      );
    });

    it('keeps marks, links and resolves inter-note links inside cells', () => {
      const lookup: NoteTitleLookup = (id) => (id === 'abc' ? 'My Note' : undefined);
      const content = doc(
        [cell('tableHeader', [text('H')])],
        [
          cell('tableCell', [
            text('bold', [{ type: 'bold' }]),
            text(' '),
            text('site', [{ type: 'link', attrs: { href: 'https://x.test' } }]),
            text(' [[abc]]'),
          ]),
        ]
      );
      expect(prosemirrorToMarkdown(content, lookup)).toBe(
        '| H |\n| --- |\n| **bold** [site](https://x.test) [[My Note]] |'
      );
    });

    it('joins hard breaks and paragraphs in a cell with <br>', () => {
      const content = doc(
        [cell('tableHeader', [text('H')])],
        [
          {
            type: 'tableCell',
            content: [
              { type: 'paragraph', content: [text('one'), { type: 'hardBreak' }, text('two')] },
              { type: 'paragraph', content: [text('three')] },
            ],
          },
        ]
      );
      expect(prosemirrorToMarkdown(content, noopLookup)).toBe(
        '| H |\n| --- |\n| one<br>two<br>three |'
      );
    });

    it('keeps images and task checkbox state inside cells', () => {
      const content = doc(
        [cell('tableHeader', [text('H')])],
        [
          {
            type: 'tableCell',
            content: [
              {
                type: 'notecoveImage',
                attrs: {
                  imageId: 'notes_n1_img1',
                  alt: 'pic',
                  caption: '',
                  alignment: 'left',
                  width: null,
                  linkHref: null,
                },
              },
              {
                type: 'taskList',
                content: [
                  {
                    type: 'taskItem',
                    attrs: { checked: 'checked' },
                    content: [{ type: 'paragraph', content: [text('done')] }],
                  },
                ],
              },
            ],
          },
        ]
      );
      expect(prosemirrorToMarkdown(content, noopLookup)).toBe(
        '| H |\n| --- |\n| ![pic]({ATTACHMENTS}/notes_n1_img1)<br>[x] done |'
      );
    });

    it('puts colspan content in the first cell and pads with empty cells', () => {
      const content = doc(
        [cell('tableHeader', [text('A')]), cell('tableHeader', [text('B')])],
        [cell('tableCell', [text('wide')], { colspan: 2 })]
      );
      expect(prosemirrorToMarkdown(content, noopLookup)).toBe(
        '| A | B |\n| --- | --- |\n| wide |  |'
      );
    });
  });

  describe('unknown node types', () => {
    it('should extract text content from unknown nodes', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'customNode',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Inner text' }],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('Inner text');
    });

    it('should return null for nodes without content', () => {
      const content = {
        type: 'doc',
        content: [{ type: 'emptyUnknownNode' }],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toBe('');
    });
  });
});

describe('sanitizeFilename', () => {
  it('should return Untitled for empty string', () => {
    expect(sanitizeFilename('')).toBe('Untitled');
  });

  it('should return Untitled for whitespace-only string', () => {
    expect(sanitizeFilename('   ')).toBe('Untitled');
  });

  it('should replace invalid characters with underscore', () => {
    expect(sanitizeFilename('file/with:invalid*chars?')).toBe('file_with_invalid_chars');
  });

  it('should replace multiple consecutive underscores with single underscore', () => {
    expect(sanitizeFilename('file___name')).toBe('file_name');
  });

  it('should trim underscores from ends', () => {
    expect(sanitizeFilename('__filename__')).toBe('filename');
  });

  it('should return Untitled if result is empty after sanitization', () => {
    expect(sanitizeFilename('***')).toBe('Untitled');
  });

  it('should prefix Windows reserved names', () => {
    expect(sanitizeFilename('CON')).toBe('_CON');
    expect(sanitizeFilename('NUL')).toBe('_NUL');
    expect(sanitizeFilename('PRN')).toBe('_PRN');
    expect(sanitizeFilename('AUX')).toBe('_AUX');
  });

  it('should prefix reserved names case-insensitively', () => {
    expect(sanitizeFilename('con')).toBe('_con');
    expect(sanitizeFilename('Con')).toBe('_Con');
  });

  it('should handle reserved names with extensions', () => {
    expect(sanitizeFilename('CON.txt')).toBe('_CON.txt');
  });

  it('should preserve valid filenames', () => {
    expect(sanitizeFilename('My Note Title')).toBe('My Note Title');
    expect(sanitizeFilename('notes-2024')).toBe('notes-2024');
  });
});

describe('truncateFilename', () => {
  it('should not truncate filenames shorter than max length', () => {
    expect(truncateFilename('short', 100)).toBe('short');
  });

  it('should truncate at word boundary when possible', () => {
    const longName = 'This is a very long filename that needs truncation';
    const result = truncateFilename(longName, 30);
    expect(result.length).toBeLessThanOrEqual(30);
    expect(result).toBe('This is a very long filename');
  });

  it('should truncate without word boundary if no good boundary found', () => {
    const longName = 'NoSpacesInThisVeryLongFileName';
    const result = truncateFilename(longName, 15);
    expect(result.length).toBeLessThanOrEqual(15);
    expect(result).toBe('NoSpacesInThisV');
  });

  it('should use default max length of 255', () => {
    const name = 'a'.repeat(300);
    const result = truncateFilename(name);
    expect(result.length).toBeLessThanOrEqual(255);
  });
});

describe('resolveFilenameCollision', () => {
  it('should return original filename if no collision', () => {
    const usedNames = new Set<string>();
    const result = resolveFilenameCollision('myfile', usedNames);
    expect(result).toBe('myfile');
    // The set stores lowercase versions
    expect(usedNames.has('myfile')).toBe(true);
  });

  it('should append number (starting at 2) if filename exists', () => {
    const usedNames = new Set(['myfile']); // lowercase in set
    const result = resolveFilenameCollision('myfile', usedNames);
    expect(result).toBe('myfile (2)');
    expect(usedNames.has('myfile (2)')).toBe(true);
  });

  it('should increment number for multiple collisions', () => {
    const usedNames = new Set(['myfile', 'myfile (2)', 'myfile (3)']);
    const result = resolveFilenameCollision('myfile', usedNames);
    expect(result).toBe('myfile (4)');
  });

  it('should handle case-insensitive collisions', () => {
    // The set stores lowercase, so 'myfile' matches lowercase version
    const usedNames = new Set(['myfile']); // lowercase in set - would match MyFile too
    const result = resolveFilenameCollision('MyFile', usedNames);
    expect(result).toBe('MyFile (2)');
  });
});

describe('image export', () => {
  const noopLookup: NoteTitleLookup = () => undefined;

  describe('notecoveImage nodes', () => {
    it('should export simple left-aligned image as markdown', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'abc123',
              sdId: 'sd-1',
              alt: 'Screenshot of dashboard',
              caption: '',
              alignment: 'left',
              width: null,
              linkHref: null,
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      // Simple left-aligned images use pure markdown syntax
      expect(result).toBe('![Screenshot of dashboard]({ATTACHMENTS}/abc123)');
    });

    it('should export image with width as HTML (markdown has no width support)', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'abc123',
              sdId: 'sd-1',
              alt: 'Screenshot of dashboard',
              caption: '',
              alignment: 'center',
              width: '50%',
              linkHref: null,
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      // Images with width use HTML because markdown doesn't support width
      expect(result).toContain('alt="Screenshot of dashboard"');
      expect(result).toContain('abc123');
      expect(result).toContain('width="50%"');
    });

    it('should export image with caption using HTML figure/figcaption', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'img-456',
              sdId: 'sd-1',
              alt: 'My photo',
              caption: 'A beautiful sunset',
              alignment: 'center',
              width: null,
              linkHref: null,
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toContain('<figure');
      expect(result).toContain('<figcaption>A beautiful sunset</figcaption>');
      expect(result).toContain('alt="My photo"');
    });

    it('should export centered image with center alignment style', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'img-center',
              sdId: 'sd-1',
              alt: 'Centered image',
              caption: '',
              alignment: 'center',
              width: null,
              linkHref: null,
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toContain('margin-left: auto');
      expect(result).toContain('margin-right: auto');
    });

    it('should export left-aligned image with float:left style', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'img-left',
              sdId: 'sd-1',
              alt: 'Left image',
              caption: '',
              alignment: 'left',
              width: null,
              linkHref: null,
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      // Left aligned images should have no special style (natural flow)
      expect(result).not.toContain('margin-left: auto');
    });

    it('should export right-aligned image with float:right style', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'img-right',
              sdId: 'sd-1',
              alt: 'Right image',
              caption: '',
              alignment: 'right',
              width: null,
              linkHref: null,
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toContain('margin-left: auto');
    });

    it('should export image with link wrapper', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'img-link',
              sdId: 'sd-1',
              alt: 'Linked image',
              caption: '',
              alignment: 'center',
              width: null,
              linkHref: 'https://example.com',
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toContain('<a href="https://example.com"');
      expect(result).toContain('</a>');
    });

    it('should include width attribute when specified', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'img-width',
              sdId: 'sd-1',
              alt: 'Sized image',
              caption: '',
              alignment: 'center',
              width: '300px',
              linkHref: null,
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toContain('width="300px"');
    });

    it('should handle image without sdId (missing image)', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'missing-img',
              sdId: null,
              alt: 'Missing image',
              caption: '',
              alignment: 'center',
              width: null,
              linkHref: null,
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      // Should still export a placeholder reference
      expect(result).toContain('missing-img');
    });

    it('should extract all image references for export', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Some text' }],
          },
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'img-1',
              sdId: 'sd-1',
              alt: 'First image',
              caption: '',
              alignment: 'center',
              width: null,
              linkHref: null,
            },
          },
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'More text' }],
          },
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'img-2',
              sdId: 'sd-1',
              alt: 'Second image',
              caption: '',
              alignment: 'left',
              width: null,
              linkHref: null,
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(content, noopLookup);
      expect(result).toContain('img-1');
      expect(result).toContain('img-2');
      expect(result).toContain('First image');
      expect(result).toContain('Second image');
    });
  });

  describe('extractImageReferences', () => {
    it('should extract single image reference', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'img-123',
              sdId: 'sd-1',
              alt: 'My image',
            },
          },
        ],
      };
      const refs = extractImageReferences(content);
      expect(refs).toHaveLength(1);
      expect(refs[0]).toEqual({
        imageId: 'img-123',
        sdId: 'sd-1',
        alt: 'My image',
      });
    });

    it('should extract multiple image references', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: { imageId: 'img-1', sdId: 'sd-1', alt: 'First' },
          },
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Some text' }],
          },
          {
            type: 'notecoveImage',
            attrs: { imageId: 'img-2', sdId: 'sd-1', alt: 'Second' },
          },
        ],
      };
      const refs = extractImageReferences(content);
      expect(refs).toHaveLength(2);
      expect(refs[0]?.imageId).toBe('img-1');
      expect(refs[1]?.imageId).toBe('img-2');
    });

    it('should return empty array for content without images', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'No images here' }],
          },
        ],
      };
      const refs = extractImageReferences(content);
      expect(refs).toHaveLength(0);
    });

    it('should skip images without imageId', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: { imageId: null, sdId: 'sd-1', alt: 'Broken' },
          },
        ],
      };
      const refs = extractImageReferences(content);
      expect(refs).toHaveLength(0);
    });

    it('should handle nested content', () => {
      const content = {
        type: 'doc',
        content: [
          {
            type: 'blockquote',
            content: [
              {
                type: 'notecoveImage',
                attrs: { imageId: 'nested-img', sdId: 'sd-1', alt: 'Nested' },
              },
            ],
          },
        ],
      };
      const refs = extractImageReferences(content);
      expect(refs).toHaveLength(1);
      expect(refs[0]?.imageId).toBe('nested-img');
    });
  });

  describe('replaceImagePlaceholders', () => {
    it('should replace single placeholder', () => {
      const markdown = '![Alt]({ATTACHMENTS}/img-123)';
      const extensions = new Map([['img-123', '.png']]);
      const result = replaceImagePlaceholders(markdown, 'Note_attachments', extensions);
      expect(result).toBe('![Alt](Note_attachments/img-123.png)');
    });

    it('should replace multiple placeholders', () => {
      const markdown = '![One]({ATTACHMENTS}/img-1)\n\n![Two]({ATTACHMENTS}/img-2)';
      const extensions = new Map([
        ['img-1', '.png'],
        ['img-2', '.jpg'],
      ]);
      const result = replaceImagePlaceholders(markdown, 'My Note_attachments', extensions);
      expect(result).toContain('My%20Note_attachments/img-1.png');
      expect(result).toContain('My%20Note_attachments/img-2.jpg');
    });

    it('should URL-encode folder names with spaces', () => {
      const markdown = '![Alt]({ATTACHMENTS}/img-1)';
      const extensions = new Map([['img-1', '.png']]);
      const result = replaceImagePlaceholders(markdown, 'My Note Title_attachments', extensions);
      expect(result).toBe('![Alt](My%20Note%20Title_attachments/img-1.png)');
    });

    it('should handle missing extension gracefully', () => {
      const markdown = '![Alt]({ATTACHMENTS}/unknown-img)';
      const extensions = new Map<string, string>();
      const result = replaceImagePlaceholders(markdown, 'Note_attachments', extensions);
      expect(result).toBe('![Alt](Note_attachments/unknown-img)');
    });

    it('should handle HTML img tags', () => {
      const markdown = '<img src="{ATTACHMENTS}/img-1" alt="Test" />';
      const extensions = new Map([['img-1', '.png']]);
      const result = replaceImagePlaceholders(markdown, 'Attachments', extensions);
      expect(result).toBe('<img src="Attachments/img-1.png" alt="Test" />');
    });
  });

  describe('ordinal-based media references (Phase 15)', () => {
    describe('extractImageReferences with ordinal format', () => {
      it('should extract ordinal-based note media reference', () => {
        const content = {
          type: 'doc',
          content: [
            {
              type: 'notecoveImage',
              attrs: { imageId: 'notes_abc123def456_0', sdId: 'sd-1', alt: 'Photo' },
            },
          ],
        };
        const refs = extractImageReferences(content);
        expect(refs).toHaveLength(1);
        expect(refs[0]).toEqual({
          itemType: 'note',
          itemId: 'abc123def456',
          attachmentId: '0',
          ordinal: 0,
          sdId: 'sd-1',
          alt: 'Photo',
        });
      });

      it('should extract ordinal-based task media reference', () => {
        const content = {
          type: 'doc',
          content: [
            {
              type: 'notecoveImage',
              attrs: { imageId: 'tasks_xyz789abc123_2', sdId: 'sd-1', alt: 'Task image' },
            },
          ],
        };
        const refs = extractImageReferences(content);
        expect(refs).toHaveLength(1);
        expect(refs[0]).toEqual({
          itemType: 'task',
          itemId: 'xyz789abc123',
          attachmentId: '2',
          ordinal: 2,
          sdId: 'sd-1',
          alt: 'Task image',
        });
      });

      it('should handle Base32 note IDs (26 chars)', () => {
        const content = {
          type: 'doc',
          content: [
            {
              type: 'notecoveImage',
              attrs: {
                imageId: 'notes_abcdefghijklmnopqrstuvwxyz_0',
                sdId: 'sd-1',
                alt: 'Photo',
              },
            },
          ],
        };
        const refs = extractImageReferences(content);
        expect(refs).toHaveLength(1);
        expect(refs[0]).toEqual({
          itemType: 'note',
          itemId: 'abcdefghijklmnopqrstuvwxyz',
          attachmentId: '0',
          ordinal: 0,
          sdId: 'sd-1',
          alt: 'Photo',
        });
      });

      it('should extract multiple ordinal-based references', () => {
        const content = {
          type: 'doc',
          content: [
            {
              type: 'notecoveImage',
              attrs: { imageId: 'notes_note123_0', sdId: 'sd-1', alt: 'First' },
            },
            {
              type: 'notecoveImage',
              attrs: { imageId: 'notes_note123_1', sdId: 'sd-1', alt: 'Second' },
            },
            {
              type: 'notecoveImage',
              attrs: { imageId: 'tasks_task456_0', sdId: 'sd-1', alt: 'Task' },
            },
          ],
        };
        const refs = extractImageReferences(content);
        expect(refs).toHaveLength(3);
        expect(refs[0]?.attachmentId).toBe('0');
        expect(refs[1]?.attachmentId).toBe('1');
        expect(refs[2]?.itemType).toBe('task');
      });

      it('should handle high ordinal numbers', () => {
        const content = {
          type: 'doc',
          content: [
            {
              type: 'notecoveImage',
              attrs: { imageId: 'notes_noteid_42', sdId: 'sd-1', alt: 'Image 42' },
            },
          ],
        };
        const refs = extractImageReferences(content);
        expect(refs).toHaveLength(1);
        expect(refs[0]?.attachmentId).toBe('42');
      });

      it('should handle base32 attachment IDs', () => {
        const content = {
          type: 'doc',
          content: [
            {
              type: 'notecoveImage',
              attrs: {
                imageId: 'notes_my-note-id_jjcpg6gw1hab7gr31ae1n74y24',
                sdId: 'sd-1',
                alt: 'Dropped image',
              },
            },
          ],
        };
        const refs = extractImageReferences(content);
        expect(refs).toHaveLength(1);
        expect(refs[0]).toEqual({
          itemType: 'note',
          itemId: 'my-note-id',
          attachmentId: 'jjcpg6gw1hab7gr31ae1n74y24',
          ordinal: -1,
          sdId: 'sd-1',
          alt: 'Dropped image',
        });
      });
    });

    describe('extractImageReferences with legacy hash format', () => {
      it('should extract legacy hash-based reference', () => {
        const content = {
          type: 'doc',
          content: [
            {
              type: 'notecoveImage',
              attrs: { imageId: 'abc123def456', sdId: 'sd-1', alt: 'Old photo' },
            },
          ],
        };
        const refs = extractImageReferences(content);
        expect(refs).toHaveLength(1);
        expect(refs[0]).toEqual({
          imageId: 'abc123def456',
          sdId: 'sd-1',
          alt: 'Old photo',
        });
      });

      it('should handle mixed ordinal and legacy references', () => {
        const content = {
          type: 'doc',
          content: [
            {
              type: 'notecoveImage',
              attrs: { imageId: 'notes_note123_0', sdId: 'sd-1', alt: 'New' },
            },
            {
              type: 'notecoveImage',
              attrs: { imageId: 'abc123def456', sdId: 'sd-1', alt: 'Old' },
            },
          ],
        };
        const refs = extractImageReferences(content);
        expect(refs).toHaveLength(2);

        // First should be new format
        expect(refs[0]?.itemType).toBe('note');
        expect(refs[0]?.attachmentId).toBe('0');

        // Second should be legacy
        expect(refs[1]?.imageId).toBe('abc123def456');
        expect(refs[1]?.itemType).toBeUndefined();
      });
    });

    describe('replaceImagePlaceholders with ordinal format', () => {
      it('should replace ordinal-based placeholder', () => {
        const markdown = '![Photo]({ATTACHMENTS}/notes_note123_0)';
        const extensions = new Map([['notes_note123_0', '.jpg']]);
        const result = replaceImagePlaceholders(markdown, 'Note_attachments', extensions);
        expect(result).toBe('![Photo](Note_attachments/notes_note123_0.jpg)');
      });

      it('should replace multiple ordinal-based placeholders', () => {
        const markdown =
          '![First]({ATTACHMENTS}/notes_note123_0)\n\n![Second]({ATTACHMENTS}/notes_note123_1)';
        const extensions = new Map([
          ['notes_note123_0', '.jpg'],
          ['notes_note123_1', '.png'],
        ]);
        const result = replaceImagePlaceholders(markdown, 'Note_attachments', extensions);
        expect(result).toContain('Note_attachments/notes_note123_0.jpg');
        expect(result).toContain('Note_attachments/notes_note123_1.png');
      });

      it('should handle task media placeholders', () => {
        const markdown = '![Task image]({ATTACHMENTS}/tasks_task456_0)';
        const extensions = new Map([['tasks_task456_0', '.png']]);
        const result = replaceImagePlaceholders(markdown, 'Task_attachments', extensions);
        expect(result).toBe('![Task image](Task_attachments/tasks_task456_0.png)');
      });

      it('should handle mixed ordinal and legacy placeholders', () => {
        const markdown =
          '![New]({ATTACHMENTS}/notes_note123_0)\n\n![Old]({ATTACHMENTS}/abc123def456)';
        const extensions = new Map([
          ['notes_note123_0', '.jpg'],
          ['abc123def456', '.png'],
        ]);
        const result = replaceImagePlaceholders(markdown, 'Attachments', extensions);
        expect(result).toContain('Attachments/notes_note123_0.jpg');
        expect(result).toContain('Attachments/abc123def456.png');
      });
    });
  });
});
