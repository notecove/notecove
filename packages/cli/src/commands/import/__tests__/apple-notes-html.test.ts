/**
 * Tests for Apple Notes HTML → Markdown conversion.
 *
 * Covers the actual HTML structure emitted by Apple Notes:
 * - <div> paragraph wrappers
 * - <h1>–<h3> headings (sometimes nested inside <div>)
 * - <b>, <i> inline formatting
 * - <a href=url> links (unquoted hrefs are valid in the Apple Notes output)
 * - <a href="applenote://link/{EntityId}"> internal note links → external link + appleLinks entry
 * - <object><table> GFM tables
 * - Empty / null input → empty string
 * - Hashtags remain as plain text
 */

import { convertAppleNotesHtml } from '../apple-notes-html.js';

describe('convertAppleNotesHtml', () => {
  describe('basic paragraph handling', () => {
    it('converts a <div> to a paragraph', () => {
      const { markdown } = convertAppleNotesHtml('<div>Hello world</div>');
      expect(markdown.trim()).toBe('Hello world');
    });

    it('converts multiple <div>s to separate paragraphs', () => {
      const html = '<div>First paragraph</div><div>Second paragraph</div>';
      const { markdown } = convertAppleNotesHtml(html);
      expect(markdown).toContain('First paragraph');
      expect(markdown).toContain('Second paragraph');
    });

    it('treats <div><br></div> as an empty line', () => {
      const html = '<div>Before</div><div><br></div><div>After</div>';
      const { markdown } = convertAppleNotesHtml(html);
      expect(markdown).toContain('Before');
      expect(markdown).toContain('After');
    });

    it('returns empty string for empty input', () => {
      const { markdown } = convertAppleNotesHtml('');
      expect(markdown.trim()).toBe('');
    });

    it('returns empty string for whitespace-only HTML', () => {
      const { markdown } = convertAppleNotesHtml('<div><br></div>');
      expect(markdown.trim()).toBe('');
    });
  });

  describe('headings', () => {
    it('converts <h1> to # heading', () => {
      const { markdown } = convertAppleNotesHtml('<div><h1>My Note Title</h1></div>');
      expect(markdown.trim()).toBe('# My Note Title');
    });

    it('converts <h2> to ## heading', () => {
      const { markdown } = convertAppleNotesHtml('<div><h2>Section</h2></div>');
      expect(markdown.trim()).toBe('## Section');
    });

    it('converts <h3> to ### heading', () => {
      const { markdown } = convertAppleNotesHtml('<div><h3>Subsection</h3></div>');
      expect(markdown.trim()).toBe('### Subsection');
    });

    it('handles <b><h1>title</h1></b> (bold-wrapped heading from Apple Notes)', () => {
      const { markdown } = convertAppleNotesHtml('<div><b><h1>Title</h1></b></div>');
      // Should contain the heading text — exact format may vary
      expect(markdown).toContain('Title');
      expect(markdown).toMatch(/#+ Title/);
    });
  });

  describe('inline formatting', () => {
    it('converts <b> to **bold**', () => {
      const { markdown } = convertAppleNotesHtml('<div><b>bold text</b></div>');
      expect(markdown).toContain('**bold text**');
    });

    it('converts <i> to _italic_', () => {
      const { markdown } = convertAppleNotesHtml('<div><i>italic text</i></div>');
      expect(markdown).toMatch(/_italic text_/);
    });
  });

  describe('lists', () => {
    it('converts <ul><li> to markdown list', () => {
      const html = '<ul><li>Item A</li><li>Item B</li></ul>';
      const { markdown } = convertAppleNotesHtml(html);
      expect(markdown).toContain('Item A');
      expect(markdown).toContain('Item B');
      // Turndown may add extra spaces after the bullet marker
      expect(markdown).toMatch(/^[-*]\s+Item A/m);
    });

    it('converts <ol><li> to numbered list', () => {
      const html = '<ol><li>First</li><li>Second</li></ol>';
      const { markdown } = convertAppleNotesHtml(html);
      // Turndown may add extra spaces after the period
      expect(markdown).toMatch(/1\.\s+First/);
      expect(markdown).toMatch(/2\.\s+Second/);
    });
  });

  describe('links', () => {
    it('converts a regular <a href> to a markdown link', () => {
      const html = '<div><a href="https://example.com">Example</a></div>';
      const { markdown } = convertAppleNotesHtml(html);
      expect(markdown).toContain('[Example](https://example.com)');
    });

    it('handles unquoted href attributes (Apple Notes style)', () => {
      const html = '<div><a href=https://example.com>Example</a></div>';
      const { markdown } = convertAppleNotesHtml(html);
      expect(markdown).toContain('[Example](https://example.com)');
    });

    it('preserves hashtag text as plain text (no special treatment)', () => {
      const { markdown } = convertAppleNotesHtml('<div>Use #cooking for recipes</div>');
      expect(markdown).toContain('#cooking');
      // Should NOT be wrapped in a link or markdown element
      expect(markdown).not.toMatch(/\[#cooking\]/);
    });
  });

  describe('apple note links', () => {
    it('converts applenote://link/EntityId to external link markdown', () => {
      const html =
        '<div><a href="applenote://link/12345678-1234-1234-1234-123456789ABC">My Note</a></div>';
      const { markdown } = convertAppleNotesHtml(html);
      expect(markdown).toContain(
        '[My Note](applenote://link/12345678-1234-1234-1234-123456789ABC)'
      );
    });

    it('extracts apple links into the appleLinks array', () => {
      const html =
        '<div><a href="applenote://link/12345678-1234-1234-1234-123456789ABC">My Note</a></div>';
      const { appleLinks } = convertAppleNotesHtml(html);
      expect(appleLinks).toHaveLength(1);
      expect(appleLinks[0]).toEqual({
        uuid: '12345678-1234-1234-1234-123456789ABC',
        title: 'My Note',
      });
    });

    it('extracts multiple apple links', () => {
      const html =
        '<div><a href="applenote://link/EntityId-1">Note A</a> and <a href="applenote://link/EntityId-2">Note B</a></div>';
      const { appleLinks } = convertAppleNotesHtml(html);
      expect(appleLinks).toHaveLength(2);
      expect(appleLinks.map((l) => l.uuid)).toEqual(['EntityId-1', 'EntityId-2']);
    });

    it('returns empty appleLinks when no apple note links present', () => {
      const { appleLinks } = convertAppleNotesHtml('<div>No links here</div>');
      expect(appleLinks).toHaveLength(0);
    });
  });

  describe('tables', () => {
    it('converts a simple HTML table to GFM markdown table', () => {
      const html = `
        <table>
          <tbody>
            <tr><td>A</td><td>B</td></tr>
            <tr><td>1</td><td>2</td></tr>
          </tbody>
        </table>`;
      const { markdown } = convertAppleNotesHtml(html);
      expect(markdown).toContain('|');
      expect(markdown).toContain('A');
      expect(markdown).toContain('B');
    });

    it('converts Apple Notes table wrapped in <object> to GFM table', () => {
      const html = `
        <object>
          <table>
            <tbody>
              <tr><td><div>Day</div></td><td><div>Value</div></td></tr>
              <tr><td><div>Mon</div></td><td><div>100</div></td></tr>
            </tbody>
          </table>
        </object>`;
      const { markdown } = convertAppleNotesHtml(html);
      expect(markdown).toContain('|');
      expect(markdown).toContain('Day');
      expect(markdown).toContain('Value');
    });
  });

  describe('title stripping', () => {
    it('strips a leading H1 that matches the noteTitle param', () => {
      const html = '<div><h1>My Note</h1></div><div>body content</div>';
      const { markdown } = convertAppleNotesHtml(html, 'My Note');
      expect(markdown).not.toMatch(/^# My Note/);
      expect(markdown).toContain('body content');
    });

    it('does not strip H1 when noteTitle is not provided', () => {
      const html = '<div><h1>My Note</h1></div><div>body content</div>';
      const { markdown } = convertAppleNotesHtml(html);
      expect(markdown).toMatch(/^# My Note/);
    });

    it('does not strip H1 when title does not match', () => {
      const html = '<div><h1>Different Title</h1></div><div>body</div>';
      const { markdown } = convertAppleNotesHtml(html, 'My Note');
      expect(markdown).toMatch(/^# Different Title/);
    });
  });

  describe('checked list items', () => {
    it('converts <li><strike>text</strike></li> to a checked task item', () => {
      const html = '<ul><li><strike>Done item</strike></li><li>Todo item</li></ul>';
      const { markdown } = convertAppleNotesHtml(html);
      expect(markdown).toContain('- [x] Done item');
      expect(markdown).toMatch(/[-*]\s+Todo item/);
    });
  });

  describe('inline attachment <br> substitution', () => {
    it('replaces a <br> with a hashtag when attachment type is hashtag', () => {
      // Apple Notes puts a bare <br> where each hashtag/link was
      const html = '<div>Note about <br> stuff.</div>';
      const { markdown } = convertAppleNotesHtml(html, undefined, [
        { type: 'hashtag', tagText: 'cooking' },
      ]);
      expect(markdown).toContain('#cooking');
      // Whitespace must be preserved on both sides
      expect(markdown).toContain('about #cooking stuff');
    });

    it('adds spaces when adjacent text has none (no whitespace eaten)', () => {
      // <br> directly adjacent to text with no surrounding spaces
      const html = '<div>Tag:<br>done.</div>';
      const { markdown } = convertAppleNotesHtml(html, undefined, [
        { type: 'hashtag', tagText: 'done' },
      ]);
      expect(markdown).toContain('Tag: #done done.');
    });

    it('replaces a <br> with a markdown link when attachment type is link', () => {
      const html = '<div>See <br> for details.</div>';
      const { markdown, appleLinks } = convertAppleNotesHtml(html, undefined, [
        { type: 'link', displayText: 'My Other Note', targetUuid: 'AAAA-BBBB-CCCC' },
      ]);
      expect(markdown).toContain('[My Other Note](applenote://link/AAAA-BBBB-CCCC)');
      expect(appleLinks).toHaveLength(1);
      expect(appleLinks[0]).toEqual({ uuid: 'AAAA-BBBB-CCCC', title: 'My Other Note' });
    });

    it('handles multiple attachments in order', () => {
      const html = '<div><br>  <br></div>';
      const { markdown } = convertAppleNotesHtml(html, undefined, [
        { type: 'hashtag', tagText: 'eu' },
        { type: 'hashtag', tagText: 'travel' },
      ]);
      expect(markdown).toContain('#eu');
      expect(markdown).toContain('#travel');
    });

    it('inserts spaces between consecutive attachment BRs (no text between them)', () => {
      // <br><br><br> with no surrounding text — each is a separate attachment
      const html = '<div><br><br><br></div>';
      const { markdown } = convertAppleNotesHtml(html, undefined, [
        { type: 'hashtag', tagText: 'travel' },
        { type: 'hashtag', tagText: 'eu' },
        { type: 'hashtag', tagText: 'paris' },
      ]);
      // All three tags must be present and separated by spaces
      expect(markdown).toContain('#travel #eu #paris');
    });

    it('skips trailing <br> after an attachment <br> (Apple Notes rendering artifact)', () => {
      // Apple Notes emits <br><br> when a link/hashtag is at end of block
      const html = '<li>See <br><br></li>';
      const { markdown } = convertAppleNotesHtml(html, undefined, [
        { type: 'link', displayText: 'Target Note', targetUuid: 'EntityId-1' },
      ]);
      expect(markdown).toContain('[Target Note](applenote://link/EntityId-1)');
      // Should only consume 1 attachment, not 2
    });

    it('does not consume an attachment for empty-paragraph <div><br></div>', () => {
      const html = '<div>Before</div><div><br></div><div>After</div>';
      const { markdown } = convertAppleNotesHtml(html, undefined, [
        { type: 'hashtag', tagText: 'mytag' },
      ]);
      // The hashtag should NOT appear between Before and After (no content BR to replace)
      // The empty-paragraph BR is not an attachment placeholder
      expect(markdown).toContain('Before');
      expect(markdown).toContain('After');
      // mytag should be placed if there was an inline attachment BR, but here there isn't one
      expect(markdown).not.toContain('#mytag');
    });

    it('does nothing when inlineAttachments is not provided', () => {
      const html = '<div>Text <br> more</div>';
      const { markdown } = convertAppleNotesHtml(html);
      // Without attachments, the <br> is handled by default Turndown behavior
      expect(markdown).toContain('Text');
      expect(markdown).toContain('more');
    });
  });

  describe('HTML entities', () => {
    it('decodes &quot; entity', () => {
      const { markdown } = convertAppleNotesHtml('<div>&quot;quoted&quot;</div>');
      expect(markdown).toContain('"quoted"');
    });

    it('decodes &amp; entity', () => {
      const { markdown } = convertAppleNotesHtml('<div>A &amp; B</div>');
      expect(markdown).toContain('A & B');
    });
  });
});
