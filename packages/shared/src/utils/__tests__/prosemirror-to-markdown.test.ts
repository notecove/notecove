/**
 * Tests for prosemirrorToMarkdown and extractAttachmentsFromProsemirror
 */

import {
  prosemirrorToMarkdown,
  extractAttachmentsFromProsemirror,
} from '../prosemirror-to-markdown.js';
import type { JSONContent, ProsemirrorAttachment } from '../prosemirror-to-markdown.js';

describe('prosemirrorToMarkdown', () => {
  describe('notecoveImage', () => {
    it('renders bare placeholder when no alt or caption', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'notes_bxyjgzy6dgswnc2xpkznctj6cp_rwy837xjb50hn6x0v5v0kggz1j',
              sdId: 'L7F4A7OsT_OAxmYzuHZZhg',
              alt: '',
              caption: '',
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('![](rwy837xjb50hn6x0v5v0kggz1j)');
    });

    it('renders with alt text when present', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'notes_bxyjgzy6dgswnc2xpkznctj6cp_rwy837xjb50hn6x0v5v0kggz1j',
              sdId: 'L7F4A7OsT_OAxmYzuHZZhg',
              alt: 'A screenshot',
              caption: '',
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('![A screenshot](rwy837xjb50hn6x0v5v0kggz1j)');
    });

    it('renders with alt and caption when both present', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'notes_bxyjgzy6dgswnc2xpkznctj6cp_rwy837xjb50hn6x0v5v0kggz1j',
              sdId: 'L7F4A7OsT_OAxmYzuHZZhg',
              alt: 'A screenshot',
              caption: 'Figure 1',
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('![A screenshot](rwy837xjb50hn6x0v5v0kggz1j "Figure 1")');
    });

    it('strips notes_<noteId>_ prefix from imageId', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'notes_abc123_myattachmentid',
              sdId: 'some-sd',
              alt: '',
              caption: '',
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('![](myattachmentid)');
    });

    it('handles numeric ordinal attachmentId (legacy format)', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: {
              imageId: 'notes_noteid_0',
              sdId: 'some-sd',
              alt: 'photo',
              caption: '',
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('![photo](0)');
    });

    it('renders gracefully when imageId has unexpected format', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveImage',
            attrs: { imageId: 'bare-id', sdId: 'some-sd', alt: '', caption: '' },
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('![](bare-id)');
    });
  });

  describe('notecovePdf', () => {
    it('renders with filename when present', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecovePdf',
            attrs: {
              attachmentId: 'abc123def456',
              filename: 'report.pdf',
              pageCount: 10,
            },
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('[report.pdf](abc123def456)');
    });

    it('renders with fallback label when no filename', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecovePdf',
            attrs: { attachmentId: 'abc123def456', filename: null, pageCount: null },
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('[attachment](abc123def456)');
    });
  });

  describe('notecoveVideo', () => {
    it('renders with filename when present', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveVideo',
            attrs: { attachmentId: 'vid123', filename: 'demo.mp4' },
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('[demo.mp4](vid123)');
    });

    it('renders with fallback label when no filename', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveVideo',
            attrs: { attachmentId: 'vid123', filename: null },
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('[attachment](vid123)');
    });
  });

  describe('notecoveFile', () => {
    it('renders with filename when present', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveFile',
            attrs: { attachmentId: 'file123', filename: 'data.csv', mimeType: 'text/csv' },
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('[data.csv](file123)');
    });

    it('renders with fallback label when no filename', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'notecoveFile',
            attrs: { attachmentId: 'file123', filename: null, mimeType: null },
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('[attachment](file123)');
    });
  });

  describe('attachment nodes mixed with text', () => {
    it('renders image between paragraphs', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Before' }] },
          {
            type: 'notecoveImage',
            attrs: { imageId: 'notes_n_img1', sdId: 's', alt: 'photo', caption: '' },
          },
          { type: 'paragraph', content: [{ type: 'text', text: 'After' }] },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('Before\n\n![photo](img1)\n\nAfter');
    });
  });
});

describe('extractAttachmentsFromProsemirror', () => {
  it('returns empty array for doc with no attachments', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }],
    };
    expect(extractAttachmentsFromProsemirror(doc)).toEqual([]);
  });

  it('extracts notecoveImage attachment', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'notecoveImage',
          attrs: {
            imageId: 'notes_noteid123_att456',
            sdId: 'sd1',
            alt: 'My photo',
            caption: 'Fig 1',
          },
        },
      ],
    };
    const result = extractAttachmentsFromProsemirror(doc);
    expect(result).toEqual<ProsemirrorAttachment[]>([
      { type: 'image', attachmentId: 'att456', alt: 'My photo', caption: 'Fig 1' },
    ]);
  });

  it('extracts notecovePdf attachment', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'notecovePdf',
          attrs: { attachmentId: 'pdf123', filename: 'report.pdf', pageCount: 5 },
        },
      ],
    };
    const result = extractAttachmentsFromProsemirror(doc);
    expect(result).toEqual<ProsemirrorAttachment[]>([
      { type: 'pdf', attachmentId: 'pdf123', filename: 'report.pdf' },
    ]);
  });

  it('extracts notecoveVideo attachment', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'notecoveVideo',
          attrs: { attachmentId: 'vid789', filename: 'demo.mp4' },
        },
      ],
    };
    const result = extractAttachmentsFromProsemirror(doc);
    expect(result).toEqual<ProsemirrorAttachment[]>([
      { type: 'video', attachmentId: 'vid789', filename: 'demo.mp4' },
    ]);
  });

  it('extracts notecoveFile attachment', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'notecoveFile',
          attrs: { attachmentId: 'fil321', filename: 'data.csv', mimeType: 'text/csv' },
        },
      ],
    };
    const result = extractAttachmentsFromProsemirror(doc);
    expect(result).toEqual<ProsemirrorAttachment[]>([
      { type: 'file', attachmentId: 'fil321', filename: 'data.csv', mimeType: 'text/csv' },
    ]);
  });

  it('extracts all attachment types from a mixed doc', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'intro' }] },
        {
          type: 'notecoveImage',
          attrs: { imageId: 'notes_n_img1', sdId: 's', alt: '', caption: '' },
        },
        {
          type: 'notecovePdf',
          attrs: { attachmentId: 'pdf1', filename: 'doc.pdf', pageCount: null },
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'end' }] },
      ],
    };
    const result = extractAttachmentsFromProsemirror(doc);
    expect(result).toHaveLength(2);
    expect(result[0].type).toBe('image');
    expect(result[1].type).toBe('pdf');
  });

  it('extracts attachments nested inside list items', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'notecoveImage',
                  attrs: { imageId: 'notes_n_nested1', sdId: 's', alt: 'nested', caption: '' },
                },
              ],
            },
          ],
        },
      ],
    };
    const result = extractAttachmentsFromProsemirror(doc);
    expect(result).toEqual<ProsemirrorAttachment[]>([
      { type: 'image', attachmentId: 'nested1', alt: 'nested' },
    ]);
  });
});
