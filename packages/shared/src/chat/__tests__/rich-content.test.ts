import {
  chatMessagePlainText,
  chatMessageMarkdown,
  markdownToChatMessageJson,
  sanitizeChatMessageDoc,
  chatMessageContentJsonFromInput,
  chatMessageImageIds,
  chatMessageHasContent,
} from '../rich-content.js';

const json = (o: unknown): string => JSON.stringify(o);

describe('chatMessagePlainText', () => {
  it('falls back to legacy content when contentJson is absent', () => {
    expect(chatMessagePlainText({ content: 'hello @bob' })).toBe('hello @bob');
  });

  it('extracts text from contentJson, separating blocks with newlines', () => {
    const contentJson = json({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'one', marks: [{ type: 'bold' }] }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'two' }] },
      ],
    });
    expect(chatMessagePlainText({ content: '', contentJson })).toBe('one\ntwo');
  });

  it('falls back to content when contentJson is malformed', () => {
    expect(chatMessagePlainText({ content: 'legacy', contentJson: '{not json' })).toBe('legacy');
  });
});

describe('markdownToChatMessageJson / chatMessageMarkdown', () => {
  it('converts markdown to a ProseMirror doc string', () => {
    const doc = JSON.parse(markdownToChatMessageJson('**bold** and `code`'));
    expect(doc.type).toBe('doc');
    expect(json(doc)).toContain('"bold"');
    expect(json(doc)).toContain('"code"');
  });

  it('round-trips simple markdown', () => {
    const md = '**bold** text\n\n- one\n- two';
    expect(chatMessageMarkdown({ content: '', contentJson: markdownToChatMessageJson(md) })).toBe(
      md
    );
  });

  it('chatMessageMarkdown returns legacy content unchanged', () => {
    expect(chatMessageMarkdown({ content: 'plain @bob' })).toBe('plain @bob');
  });
});

describe('sanitizeChatMessageDoc', () => {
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
      expect(JSON.stringify(sanitizeChatMessageDoc(linkDoc(href)))).toContain(href);
    }
  );

  it.each(['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x'])(
    'drops unsafe link %s but keeps the text',
    (href) => {
      const out = JSON.stringify(sanitizeChatMessageDoc(linkDoc(href)));
      expect(out).not.toContain(href);
      expect(out).toContain('"text":"x"');
    }
  );

  it('drops images with unsafe sources', () => {
    const doc = {
      type: 'doc',
      content: [{ type: 'image', attrs: { src: 'javascript:alert(1)' } }],
    };
    expect(JSON.stringify(sanitizeChatMessageDoc(doc))).not.toContain('javascript');
  });
});

describe('chatMessageContentJsonFromInput', () => {
  it('converts markdown by default', () => {
    const out = chatMessageContentJsonFromInput('**bold** text');
    expect(chatMessageMarkdown({ content: '', contentJson: out })).toContain('**bold**');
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
    const out = chatMessageContentJsonFromInput(input, 'prosemirror');
    expect(out).not.toContain('javascript');
    expect(chatMessagePlainText({ content: '', contentJson: out })).toBe('x');
  });

  it('rejects invalid ProseMirror JSON', () => {
    expect(() => chatMessageContentJsonFromInput('not json', 'prosemirror')).toThrow(/ProseMirror/);
    expect(() => chatMessageContentJsonFromInput('[1]', 'prosemirror')).toThrow(/ProseMirror/);
    expect(() => chatMessageContentJsonFromInput('{"type":"paragraph"}', 'prosemirror')).toThrow(
      /ProseMirror/
    );
  });
});

describe('chatMessageImageIds', () => {
  it('collects notecoveImage ids, including nested ones', () => {
    const contentJson = json({
      type: 'doc',
      content: [
        { type: 'notecoveImage', attrs: { imageId: 'chat_c_1' } },
        {
          type: 'blockquote',
          content: [{ type: 'notecoveImage', attrs: { imageId: 'chat_c_2' } }],
        },
        { type: 'notecoveImage', attrs: {} },
      ],
    });
    expect(chatMessageImageIds(contentJson)).toEqual(['chat_c_1', 'chat_c_2']);
  });

  it('returns nothing for legacy, null or malformed content', () => {
    expect(chatMessageImageIds(undefined)).toEqual([]);
    expect(chatMessageImageIds(null)).toEqual([]);
    expect(chatMessageImageIds('{nope')).toEqual([]);
  });
});

describe('chatMessageHasContent', () => {
  it('is true for a message with plain text', () => {
    expect(chatMessageHasContent({ content: 'hello' })).toBe(true);
  });

  it('is false for empty legacy content', () => {
    expect(chatMessageHasContent({ content: '' })).toBe(false);
  });

  it('is true for a doc containing only an image (no text)', () => {
    const contentJson = json({
      type: 'doc',
      content: [{ type: 'notecoveImage', attrs: { imageId: 'chat_c_1' } }],
    });
    expect(chatMessageHasContent({ content: '', contentJson })).toBe(true);
  });

  it('is false for an empty doc', () => {
    expect(
      chatMessageHasContent({ content: '', contentJson: json({ type: 'doc', content: [] }) })
    ).toBe(false);
  });
});
