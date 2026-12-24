/**
 * Tests for DOCX export converter
 *
 * Converts TipTap JSONContent to DOCX Document using the `docx` package.
 * Tests are structured by node type, matching the markdown-export.ts pattern.
 */

import { Packer } from 'docx';
import type { JSONContent } from '@tiptap/core';
import { convertToDocx, type DocxExportOptions } from '../../services/docx-export';

// Helper to convert JSONContent to DOCX buffer and parse basic structure
async function exportToBuffer(content: JSONContent, options?: DocxExportOptions): Promise<Buffer> {
  const doc = await convertToDocx(content, options);
  return Buffer.from(await Packer.toBuffer(doc));
}

// Helper: verify the buffer is a valid ZIP (DOCX is a ZIP)
function isValidZip(buffer: Buffer): boolean {
  // ZIP files start with PK\x03\x04
  return buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
}

describe('docx-export', () => {
  describe('convertToDocx', () => {
    it('should return a valid DOCX document for empty content', async () => {
      const content: JSONContent = { type: 'doc', content: [] };
      const buffer = await exportToBuffer(content);
      expect(buffer.length).toBeGreaterThan(0);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should handle content with no content array', async () => {
      const content: JSONContent = { type: 'doc' };
      const buffer = await exportToBuffer(content);
      expect(buffer.length).toBeGreaterThan(0);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('paragraphs', () => {
    it('should convert a simple paragraph', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Hello, World!' }],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should convert an empty paragraph', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [{ type: 'paragraph' }],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should convert multiple paragraphs', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'First' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Second' }] },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('headings', () => {
    it('should convert heading levels 1-6', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [1, 2, 3, 4, 5, 6].map((level) => ({
          type: 'heading',
          attrs: { level },
          content: [{ type: 'text', text: `Heading ${level}` }],
        })),
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should convert empty heading', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [{ type: 'heading', attrs: { level: 1 } }],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('text formatting (marks)', () => {
    it('should convert bold text', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'bold text',
                marks: [{ type: 'bold' }],
              },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should convert italic text', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'italic text',
                marks: [{ type: 'italic' }],
              },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should convert underline text', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'underlined',
                marks: [{ type: 'underline' }],
              },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should convert strikethrough text', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'struck',
                marks: [{ type: 'strike' }],
              },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should convert inline code', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'const x = 1',
                marks: [{ type: 'code' }],
              },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should convert combined marks (bold + italic)', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'bold italic',
                marks: [{ type: 'bold' }, { type: 'italic' }],
              },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('links', () => {
    it('should convert a hyperlink', async () => {
      const content: JSONContent = {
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
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('bullet lists', () => {
    it('should convert a simple bullet list', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item 1' }] }],
              },
              {
                type: 'listItem',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item 2' }] }],
              },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should convert nested bullet lists', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [
                  { type: 'paragraph', content: [{ type: 'text', text: 'Parent' }] },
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
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('ordered lists', () => {
    it('should convert an ordered list', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'orderedList',
            content: [
              {
                type: 'listItem',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First' }] }],
              },
              {
                type: 'listItem',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Second' }] }],
              },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('task items', () => {
    it('should convert unchecked task item', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: 'unchecked' },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Todo' }] }],
              },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should convert checked task item', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: 'checked' },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Done' }] }],
              },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should convert nope task item', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'bulletList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: 'nope' },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nope' }] }],
              },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('blockquotes', () => {
    it('should convert a blockquote', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'blockquote',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Quoted text' }] }],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('code blocks', () => {
    it('should convert a code block', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            attrs: { language: 'typescript' },
            content: [{ type: 'text', text: 'const x = 42;' }],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should convert a code block without language', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            content: [{ type: 'text', text: 'plain code' }],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('horizontal rule', () => {
    it('should convert a horizontal rule', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Before' }] },
          { type: 'horizontalRule' },
          { type: 'paragraph', content: [{ type: 'text', text: 'After' }] },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('tables', () => {
    it('should convert a simple table', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  {
                    type: 'tableHeader',
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Header 1' }] }],
                  },
                  {
                    type: 'tableHeader',
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Header 2' }] }],
                  },
                ],
              },
              {
                type: 'tableRow',
                content: [
                  {
                    type: 'tableCell',
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cell 1' }] }],
                  },
                  {
                    type: 'tableCell',
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cell 2' }] }],
                  },
                ],
              },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('images', () => {
    it('should convert an image with provided bytes', async () => {
      // 1x1 transparent PNG
      const pngBytes = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64'
      );

      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'notes_abc123_0',
              alt: 'Test image',
              sdId: 'sd1',
            },
          },
        ],
      };

      const imageResolver = async (_sdId: string, _mediaRef: string) => ({
        data: pngBytes,
        mimeType: 'image/png',
        width: 1,
        height: 1,
      });

      const buffer = await exportToBuffer(content, { resolveImage: imageResolver });
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should handle missing images gracefully', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'notes_missing_0',
              alt: 'Missing image',
              sdId: 'sd1',
            },
          },
        ],
      };

      // Resolver returns null for missing images
      const imageResolver = async () => null;

      const buffer = await exportToBuffer(content, { resolveImage: imageResolver });
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should skip images when no resolver is provided', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'notes_abc123_0',
              alt: 'No resolver',
              sdId: 'sd1',
            },
          },
        ],
      };

      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('inter-note links', () => {
    it('should convert inter-note link text to plain text with note title lookup', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: '[[note-abc123]]',
              },
            ],
          },
        ],
      };

      const noteTitleLookup = (noteId: string) =>
        noteId === 'note-abc123' ? 'My Note Title' : undefined;

      const buffer = await exportToBuffer(content, { noteTitleLookup });
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('oEmbed unfurl', () => {
    it('should convert oEmbed unfurl to hyperlink', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'oembedUnfurl',
            attrs: {
              url: 'https://example.com/article',
              title: 'Example Article',
            },
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });

    it('should handle oEmbed unfurl without title', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'oembedUnfurl',
            attrs: {
              url: 'https://example.com',
            },
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('tri-state checkbox (legacy)', () => {
    it('should convert legacy checkboxes', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'triStateCheckbox', attrs: { checked: 'unchecked' } },
              { type: 'text', text: ' Item' },
            ],
          },
        ],
      };
      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
    });
  });

  describe('complex document', () => {
    it('should handle a realistic note with mixed content', async () => {
      const content: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 1 },
            content: [{ type: 'text', text: 'Meeting Notes' }],
          },
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Discussion about ' },
              {
                type: 'text',
                text: 'important topics',
                marks: [{ type: 'bold' }],
              },
              { type: 'text', text: ' and ' },
              {
                type: 'text',
                text: 'action items',
                marks: [{ type: 'italic' }],
              },
              { type: 'text', text: '.' },
            ],
          },
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Action Items' }],
          },
          {
            type: 'bulletList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: 'unchecked' },
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Review PR' }] }],
              },
              {
                type: 'taskItem',
                attrs: { checked: 'checked' },
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Update documentation' }],
                  },
                ],
              },
            ],
          },
          { type: 'horizontalRule' },
          {
            type: 'blockquote',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Important quote from the meeting' }],
              },
            ],
          },
          {
            type: 'codeBlock',
            attrs: { language: 'typescript' },
            content: [{ type: 'text', text: 'const result = await doSomething();' }],
          },
        ],
      };

      const buffer = await exportToBuffer(content);
      expect(isValidZip(buffer)).toBe(true);
      // A realistic document should produce a non-trivially sized DOCX
      expect(buffer.length).toBeGreaterThan(1000);
    });
  });
});
