import fc from 'fast-check';
import { commentMarkdown, markdownToCommentJson } from '../rich-content.js';

// markdown -> doc -> markdown -> doc must be stable after the first normalisation.
describe('comment markdown round trip (property)', () => {
  const word = fc.stringMatching(/^[A-Za-z0-9]{1,8}$/);
  const inline = fc.oneof(
    word,
    word.map((w) => `**${w}**`),
    word.map((w) => `*${w}*`),
    word.map((w) => `\`${w}\``),
    word.map((w) => `[${w}](https://example.com/${w})`)
  );
  const paragraph = fc.array(inline, { minLength: 1, maxLength: 5 }).map((p) => p.join(' '));
  const list = fc
    .array(paragraph, { minLength: 1, maxLength: 4 })
    .map((items) => items.map((i) => `- ${i}`).join('\n'));
  const markdown = fc
    .array(fc.oneof(paragraph, list), { minLength: 1, maxLength: 4 })
    .map((blocks) => blocks.join('\n\n'));

  it('is idempotent after one normalisation', () => {
    fc.assert(
      fc.property(markdown, (md) => {
        const once = markdownToCommentJson(md);
        const md2 = commentMarkdown({ content: '', contentJson: once });
        const twice = markdownToCommentJson(md2);
        expect(twice).toBe(once);
      }),
      { numRuns: 100 }
    );
  });
});
