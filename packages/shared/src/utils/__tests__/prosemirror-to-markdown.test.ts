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

  describe('text marks adjacent to other inline content (gh#119)', () => {
    it('moves trailing whitespace outside a bold mark instead of inside the closer', () => {
      const doc: JSONContent = {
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
      const result = prosemirrorToMarkdown(doc);
      // The space must land outside the "**" closer so the emphasis marker is
      // CommonMark-valid (a closer cannot be preceded by whitespace) and does
      // not get parsed back as a forced-reopen that leaks onto the code span.
      expect(result).toBe('**Do NOT set** `FOO_BAR`**.**');
    });

    it('moves leading whitespace outside a bold mark instead of inside the opener', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'before ', marks: [{ type: 'bold' }] },
              { type: 'text', text: ' after', marks: [{ type: 'bold' }] },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('**before**  **after**');
    });

    it('trims whitespace for italic the same way as bold', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'word ', marks: [{ type: 'italic' }] },
              { type: 'text', text: 'code', marks: [{ type: 'code' }] },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('*word* `code`');
    });

    it('trims whitespace for strikethrough the same way as bold', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'word ', marks: [{ type: 'strike' }] },
              { type: 'text', text: 'code', marks: [{ type: 'code' }] },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('~~word~~ `code`');
    });

    it('does not trim whitespace for code or link marks (no CommonMark flanking rule applies)', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: ' pad ', marks: [{ type: 'code' }] }],
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('` pad `');
    });

    it('does not emit empty bold delimiters around a mark that is entirely whitespace', () => {
      const doc: JSONContent = {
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
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('**before** **after**');
    });

    it('trims whitespace around both marks when a flanking and a non-flanking mark share one node (bold+link)', () => {
      // bold is flanking-sensitive; link is not. A single text node carrying
      // both is a normal, editor-reachable combination (unlike bold+code,
      // which the editor's schema forbids — see gh#119). The flanking check
      // only needs one flanking-sensitive mark present to trigger trimming,
      // so the surrounding whitespace still moves outside both wraps.
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: ' word ',
                marks: [{ type: 'bold' }, { type: 'link', attrs: { href: 'https://example.com' } }],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe(' [**word**](https://example.com) ');
    });

    it('trims whitespace around both marks when a flanking and a non-flanking mark share one node (bold+code)', () => {
      // The real editor's schema excludes code from coexisting with bold on
      // one node (see markdown-to-prosemirror.ts's code_inline fix for
      // gh#119), so this shape can only arise from a directly-crafted
      // contentJson payload (e.g. via the API), not from the editor or from
      // parsing markdown. convertTextNode has no knowledge of that
      // invariant, so it still trims and wraps both marks here. Unlike the
      // original gh#119 bug, this is lossy-but-stable, not growing: the
      // bold delimiters land literally inside the code span's backticks, so
      // re-parsing drops the bold mark (code spans don't parse nested
      // markdown) but produces the same markdown again on a second
      // round-trip rather than accumulating more asterisks.
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: ' word ',
                marks: [{ type: 'bold' }, { type: 'code' }],
              },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe(' `**word**` ');
    });

    it('trims whitespace correctly when both bold and italic marks apply to the same node', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'word ',
                marks: [{ type: 'bold' }, { type: 'italic' }],
              },
              { type: 'text', text: 'code', marks: [{ type: 'code' }] },
            ],
          },
        ],
      };
      const result = prosemirrorToMarkdown(doc);
      expect(result).toBe('***word*** `code`');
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

  it('extracts notecoveImage attachment with a tasks_ prefixed imageId (gh#106)', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'notecoveImage',
          attrs: {
            imageId: 'tasks_taskid123_att456',
            sdId: 'sd1',
          },
        },
      ],
    };
    const result = extractAttachmentsFromProsemirror(doc);
    expect(result).toEqual<ProsemirrorAttachment[]>([{ type: 'image', attachmentId: 'att456' }]);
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

  describe('table', () => {
    const text = (t: string, marks?: { type: string }[]): JSONContent => ({
      type: 'text',
      text: t,
      ...(marks ? { marks } : {}),
    });
    const para = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
    const cell = (
      type: 'tableHeader' | 'tableCell',
      blocks: JSONContent[],
      attrs?: Record<string, unknown>
    ): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: blocks });
    const row = (...cells: JSONContent[]): JSONContent => ({ type: 'tableRow', content: cells });
    const table = (...rows: JSONContent[]): JSONContent => ({
      type: 'doc',
      content: [{ type: 'table', content: rows }],
    });
    const h = (t: string, attrs?: Record<string, unknown>): JSONContent =>
      cell('tableHeader', [para(text(t))], attrs);
    const d = (t: string, attrs?: Record<string, unknown>): JSONContent =>
      cell('tableCell', [para(text(t))], attrs);

    it('exports a simple table with header row as pipe syntax', () => {
      const doc = table(row(h('Name'), h('Age')), row(d('Alice'), d('30')));
      expect(prosemirrorToMarkdown(doc)).toBe('| Name | Age |\n| --- | --- |\n| Alice | 30 |');
    });

    it('emits an empty header row when the first row is not a header', () => {
      const doc = table(row(d('A'), d('B')), row(d('C'), d('D')));
      expect(prosemirrorToMarkdown(doc)).toBe('|  |  |\n| --- | --- |\n| A | B |\n| C | D |');
    });

    it('preserves column alignment from the first row', () => {
      const doc = table(
        row(
          h('L', { textAlign: 'left' }),
          h('C', { textAlign: 'center' }),
          h('R', { textAlign: 'right' })
        ),
        row(d('1'), d('2'), d('3'))
      );
      expect(prosemirrorToMarkdown(doc)).toBe(
        '| L | C | R |\n| --- | :---: | ---: |\n| 1 | 2 | 3 |'
      );
    });

    it('escapes pipe characters in cells', () => {
      const doc = table(row(h('a|b')), row(d('c|d')));
      expect(prosemirrorToMarkdown(doc)).toBe('| a\\|b |\n| --- |\n| c\\|d |');
    });

    it('keeps inline marks inside cells', () => {
      const doc = table(
        row(h('H')),
        row(
          cell('tableCell', [
            para(text('bold', [{ type: 'bold' }]), text(' and '), text('it', [{ type: 'italic' }])),
          ])
        )
      );
      expect(prosemirrorToMarkdown(doc)).toBe('| H |\n| --- |\n| **bold** and *it* |');
    });

    it('joins multiple paragraphs and hard breaks with <br>', () => {
      const doc = table(
        row(h('H')),
        row(
          cell('tableCell', [
            para(text('one'), { type: 'hardBreak' }, text('two')),
            para(text('three')),
          ])
        )
      );
      expect(prosemirrorToMarkdown(doc)).toBe('| H |\n| --- |\n| one<br>two<br>three |');
    });

    it('flattens lists in a cell to <br>-separated text', () => {
      const list: JSONContent = {
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [para(text('x'))] },
          { type: 'listItem', content: [para(text('y'))] },
        ],
      };
      const doc = table(row(h('H')), row(cell('tableCell', [list])));
      expect(prosemirrorToMarkdown(doc)).toBe('| H |\n| --- |\n| x<br>y |');
    });

    it('renders empty cells and pads short rows to the widest row', () => {
      const doc = table(row(h('A'), h('B'), h('C')), row(cell('tableCell', [para()]), d('x')));
      expect(prosemirrorToMarkdown(doc)).toBe('| A | B | C |\n| --- | --- | --- |\n|  | x |  |');
    });

    it('puts a colspan cell content in the first cell and leaves spanned cells empty', () => {
      const doc = table(row(h('A'), h('B'), h('C')), row(d('wide', { colspan: 2 }), d('z')));
      expect(prosemirrorToMarkdown(doc)).toBe(
        '| A | B | C |\n| --- | --- | --- |\n| wide |  | z |'
      );
    });

    it('keeps later rows aligned under a rowspan cell', () => {
      const doc = table(
        row(h('A'), h('B'), h('C')),
        row(d('x', { rowspan: 2 }), d('y'), d('z')),
        row(d('1'), d('2')),
        row(d('p'), d('q'), d('r'))
      );
      expect(prosemirrorToMarkdown(doc)).toBe(
        '| A | B | C |\n| --- | --- | --- |\n| x | y | z |\n|  | 1 | 2 |\n| p | q | r |'
      );
    });

    it('handles a rowspan in a middle column combined with colspan', () => {
      const doc = table(
        row(h('A'), h('B'), h('C'), h('D')),
        row(d('1'), d('m', { rowspan: 2, colspan: 2 }), d('4')),
        row(d('5'), d('8'))
      );
      expect(prosemirrorToMarkdown(doc)).toBe(
        '| A | B | C | D |\n| --- | --- | --- | --- |\n| 1 | m |  | 4 |\n| 5 |  |  | 8 |'
      );
    });

    it('treats a first row with only some header cells as having no header row', () => {
      const doc = table(row(h('A'), d('B')), row(d('C'), d('D')));
      expect(prosemirrorToMarkdown(doc)).toBe('|  |  |\n| --- | --- |\n| A | B |\n| C | D |');
    });

    it('flattens blockquotes and nested lists in a cell', () => {
      const nested: JSONContent = {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              para(text('outer')),
              {
                type: 'bulletList',
                content: [{ type: 'listItem', content: [para(text('inner'))] }],
              },
            ],
          },
        ],
      };
      const quote: JSONContent = { type: 'blockquote', content: [para(text('quoted'))] };
      const doc = table(row(h('H')), row(cell('tableCell', [nested, quote])));
      expect(prosemirrorToMarkdown(doc)).toBe('| H |\n| --- |\n| outer<br>inner<br>quoted |');
    });

    it('keeps attachment blocks (images) that live inside a cell', () => {
      const image: JSONContent = {
        type: 'notecoveImage',
        attrs: { imageId: 'notes_n1_att1', sdId: 'sd', alt: '', caption: '' },
      };
      const doc = table(row(h('H')), row(cell('tableCell', [para(text('pic')), image])));
      expect(prosemirrorToMarkdown(doc)).toBe('| H |\n| --- |\n| pic<br>![](att1) |');
    });

    it('keeps task checkbox state for task items in a cell', () => {
      const item = (checked: boolean | string, label: string): JSONContent => ({
        type: 'taskItem',
        attrs: { checked },
        content: [para(text(label))],
      });
      const list: JSONContent = {
        type: 'taskList',
        content: [item(true, 'done'), item(false, 'todo'), item('nope', 'skip')],
      };
      const doc = table(row(h('H')), row(cell('tableCell', [list])));
      expect(prosemirrorToMarkdown(doc)).toBe(
        '| H |\n| --- |\n| [x] done<br>[ ] todo<br>[-] skip |'
      );
    });

    it('keeps a literal backslash before a pipe from escaping the delimiter', () => {
      const doc = table(row(h('H')), row(d('a\\|b')));
      expect(prosemirrorToMarkdown(doc)).toBe('| H |\n| --- |\n| a\\\\\\|b |');
    });

    it('separates a table from surrounding blocks with blank lines', () => {
      const doc: JSONContent = {
        type: 'doc',
        content: [
          para(text('before')),
          ...(table(row(h('H')), row(d('v'))).content ?? []),
          para(text('after')),
        ],
      };
      expect(prosemirrorToMarkdown(doc)).toBe('before\n\n| H |\n| --- |\n| v |\n\nafter');
    });
  });
});
