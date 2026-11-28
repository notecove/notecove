import {
  commentPlainText,
  commentMarkdown,
  markdownToCommentJson,
  sanitizeCommentDoc,
  commentContentJsonFromInput,
  commentImageIds,
  commentHasContent,
} from '../rich-content.js';

const json = (o: unknown): string => JSON.stringify(o);

describe('commentPlainText', () => {
  it('falls back to legacy content when contentJson is absent', () => {
    expect(commentPlainText({ content: 'hello @bob' })).toBe('hello @bob');
  });

  it('extracts text from contentJson, separating blocks with newlines', () => {
    const contentJson = json({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'one', marks: [{ type: 'bold' }] }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'two' }] },
      ],
    });
    expect(commentPlainText({ content: '', contentJson })).toBe('one\ntwo');
  });

  it('flattens lists and code blocks', () => {
    const contentJson = json({
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }],
            },
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'b' }] }],
            },
          ],
        },
        { type: 'codeBlock', content: [{ type: 'text', text: 'x = 1' }] },
      ],
    });
    expect(commentPlainText({ content: '', contentJson })).toBe('a\nb\nx = 1');
  });

  it('keeps mention-like text intact', () => {
    const contentJson = json({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ping @alice please' }] }],
    });
    expect(commentPlainText({ content: '', contentJson })).toContain('@alice');
  });

  it('falls back to content when contentJson is malformed', () => {
    expect(commentPlainText({ content: 'legacy', contentJson: '{not json' })).toBe('legacy');
  });

  it('returns empty string for an empty doc', () => {
    expect(commentPlainText({ content: '', contentJson: json({ type: 'doc', content: [] }) })).toBe(
      ''
    );
  });
});

describe('markdownToCommentJson / commentMarkdown', () => {
  it('converts markdown to a ProseMirror doc string', () => {
    const doc = JSON.parse(markdownToCommentJson('**bold** and `code`'));
    expect(doc.type).toBe('doc');
    expect(json(doc)).toContain('"bold"');
    expect(json(doc)).toContain('"code"');
  });

  it('round-trips simple markdown', () => {
    const md = '**bold** text\n\n- one\n- two';
    expect(commentMarkdown({ content: '', contentJson: markdownToCommentJson(md) })).toBe(md);
  });

  it('commentMarkdown returns legacy content unchanged', () => {
    expect(commentMarkdown({ content: 'plain @bob' })).toBe('plain @bob');
  });

  it('treats raw HTML as literal text (no HTML nodes)', () => {
    const text = commentPlainText({
      content: '',
      contentJson: markdownToCommentJson('<script>alert(1)</script>'),
    });
    expect(text).toContain('<script>');
    expect(markdownToCommentJson('<b>x</b>')).not.toContain('"html');
  });
});

describe('sanitizeCommentDoc', () => {
  const linkDoc = (href: string) => ({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href } }] }],
      },
    ],
  });

  it.each(['https://a.com', 'http://a.com', 'mailto:a@b.c', 'notecove://note/1'])(
    'keeps safe link %s',
    (href) => {
      expect(JSON.stringify(sanitizeCommentDoc(linkDoc(href)))).toContain(href);
    }
  );

  it.each(['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x'])(
    'drops unsafe link %s but keeps the text',
    (href) => {
      const out = JSON.stringify(sanitizeCommentDoc(linkDoc(href)));
      expect(out).not.toContain(href);
      expect(out).toContain('"text":"x"');
    }
  );

  it('drops images with unsafe sources', () => {
    const doc = {
      type: 'doc',
      content: [{ type: 'image', attrs: { src: 'javascript:alert(1)' } }],
    };
    expect(JSON.stringify(sanitizeCommentDoc(doc))).not.toContain('javascript');
  });
});

describe('commentContentJsonFromInput', () => {
  it('converts markdown by default', () => {
    const out = commentContentJsonFromInput('**bold** text');
    expect(commentMarkdown({ content: '', contentJson: out })).toContain('**bold**');
  });

  it('accepts and sanitizes ProseMirror JSON', () => {
    const input = json({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'x',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
          ],
        },
      ],
    });
    const out = commentContentJsonFromInput(input, 'prosemirror');
    expect(out).not.toContain('javascript');
    expect(commentPlainText({ content: '', contentJson: out })).toBe('x');
  });

  it('rejects invalid ProseMirror JSON', () => {
    expect(() => commentContentJsonFromInput('not json', 'prosemirror')).toThrow(/ProseMirror/);
    expect(() => commentContentJsonFromInput('[1]', 'prosemirror')).toThrow(/ProseMirror/);
    expect(() => commentContentJsonFromInput('{"type":"paragraph"}', 'prosemirror')).toThrow(
      /ProseMirror/
    );
  });
});

describe('commentImageIds', () => {
  it('collects notecoveImage ids, including nested ones', () => {
    const contentJson = json({
      type: 'doc',
      content: [
        { type: 'notecoveImage', attrs: { imageId: 'notes_n_1' } },
        {
          type: 'blockquote',
          content: [{ type: 'notecoveImage', attrs: { imageId: 'notes_n_2' } }],
        },
        { type: 'notecoveImage', attrs: {} },
      ],
    });
    expect(commentImageIds(contentJson)).toEqual(['notes_n_1', 'notes_n_2']);
  });

  it('returns nothing for legacy, null or malformed content', () => {
    expect(commentImageIds(undefined)).toEqual([]);
    expect(commentImageIds(null)).toEqual([]);
    expect(commentImageIds('{nope')).toEqual([]);
  });
});

describe('commentHasContent', () => {
  it('is true for a comment with plain text', () => {
    expect(commentHasContent({ content: 'hello' })).toBe(true);
  });

  it('is false for empty legacy content', () => {
    expect(commentHasContent({ content: '' })).toBe(false);
  });

  it('is false for a doc with only an empty paragraph', () => {
    const contentJson = json({ type: 'doc', content: [{ type: 'paragraph' }] });
    expect(commentHasContent({ content: '', contentJson })).toBe(false);
  });

  it('is true for a doc containing only an image (no text) — gh#106', () => {
    const contentJson = json({
      type: 'doc',
      content: [{ type: 'notecoveImage', attrs: { imageId: 'notes_n_1' } }],
    });
    expect(commentHasContent({ content: '', contentJson })).toBe(true);
  });

  it('is true for a doc with text', () => {
    const contentJson = json({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }],
    });
    expect(commentHasContent({ content: '', contentJson })).toBe(true);
  });

  it('is false for an empty doc', () => {
    expect(
      commentHasContent({ content: '', contentJson: json({ type: 'doc', content: [] }) })
    ).toBe(false);
  });

  it('falls back to legacy content when contentJson is malformed', () => {
    expect(commentHasContent({ content: 'legacy', contentJson: '{nope' })).toBe(true);
    expect(commentHasContent({ content: '', contentJson: '{nope' })).toBe(false);
  });
});
