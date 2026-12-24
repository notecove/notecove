/**
 * Tests for presentationParser utility
 *
 * Parses TipTap JSONContent into slides for Presentation Mode.
 * H1 headings mark slide breaks; :::speaker ... ::: paragraphs are speaker notes.
 */

import { parsePresentation } from '../presentationParser';
import type { JSONContent } from '@tiptap/core';

// Helpers for building test fixtures
function doc(...nodes: JSONContent[]): JSONContent {
  return { type: 'doc', content: nodes };
}
function h1(text: string): JSONContent {
  return { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] };
}
function h2(text: string): JSONContent {
  return { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] };
}
function p(text: string): JSONContent {
  return { type: 'paragraph', content: [{ type: 'text', text }] };
}
function speaker(text: string): JSONContent {
  return { type: 'paragraph', content: [{ type: 'text', text: `:::speaker ${text} :::` }] };
}
function speakerOpen(): JSONContent {
  return { type: 'paragraph', content: [{ type: 'text', text: ':::speaker' }] };
}
/** ::: speaker (with space) — the natural typing variant */
function speakerOpenSpaced(): JSONContent {
  return { type: 'paragraph', content: [{ type: 'text', text: '::: speaker' }] };
}
function speakerClose(): JSONContent {
  return { type: 'paragraph', content: [{ type: 'text', text: ':::' }] };
}
function emptyP(): JSONContent {
  return { type: 'paragraph' };
}

describe('parsePresentation', () => {
  describe('empty and trivial cases', () => {
    it('returns a single empty slide for an empty doc', () => {
      const result = parsePresentation(doc());
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        title: '',
        bodyNodes: [],
        speakerNotes: '',
        speakerNotesNodes: [],
      });
    });

    it('returns a single slide when no H1 headings are present', () => {
      const content = doc(p('Just a paragraph'), h2('Sub-heading'), p('More text'));
      const result = parsePresentation(content);
      expect(result).toHaveLength(1);
      expect(result[0]!.title).toBe('');
      expect(result[0]!.bodyNodes).toHaveLength(3);
      expect(result[0]!.speakerNotes).toBe('');
    });
  });

  describe('slide splitting on H1', () => {
    it('splits on a single H1 into one titled slide', () => {
      const content = doc(h1('My Slide'), p('Some content'));
      const result = parsePresentation(content);
      expect(result).toHaveLength(1);
      expect(result[0]!.title).toBe('My Slide');
      expect(result[0]!.bodyNodes).toHaveLength(1);
      expect(result[0]!.bodyNodes[0]).toMatchObject({ type: 'paragraph' });
    });

    it('splits multiple H1s into multiple slides', () => {
      const content = doc(
        h1('Slide 1'),
        p('Body 1'),
        h1('Slide 2'),
        p('Body 2a'),
        p('Body 2b'),
        h1('Slide 3')
      );
      const result = parsePresentation(content);
      expect(result).toHaveLength(3);
      expect(result[0]!.title).toBe('Slide 1');
      expect(result[0]!.bodyNodes).toHaveLength(1);
      expect(result[1]!.title).toBe('Slide 2');
      expect(result[1]!.bodyNodes).toHaveLength(2);
      expect(result[2]!.title).toBe('Slide 3');
      expect(result[2]!.bodyNodes).toHaveLength(0);
    });

    it('creates an untitled slide for content before the first H1', () => {
      const content = doc(p('Intro'), h1('First Slide'), p('Body'));
      const result = parsePresentation(content);
      expect(result).toHaveLength(2);
      expect(result[0]!.title).toBe('');
      expect(result[0]!.bodyNodes).toHaveLength(1);
      expect(result[1]!.title).toBe('First Slide');
    });

    it('does not split on H2 headings', () => {
      const content = doc(h1('Slide 1'), h2('Section'), p('Body'), h1('Slide 2'));
      const result = parsePresentation(content);
      expect(result).toHaveLength(2);
      expect(result[0]!.bodyNodes).toHaveLength(2); // h2 + paragraph are body nodes
    });

    it('handles empty H1 title', () => {
      const content = doc({ type: 'heading', attrs: { level: 1 }, content: [] }, p('Body'));
      const result = parsePresentation(content);
      expect(result).toHaveLength(1);
      expect(result[0]!.title).toBe('');
    });
  });

  describe('speaker notes extraction', () => {
    it('extracts speaker notes from a :::speaker ::: paragraph', () => {
      const content = doc(h1('My Slide'), p('Body'), speaker('These are my notes'));
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('These are my notes');
      expect(result[0]!.speakerNotesNodes).toHaveLength(1);
      expect(result[0]!.speakerNotesNodes[0]).toMatchObject({ type: 'paragraph' });
    });

    it('removes speaker notes paragraph from bodyNodes', () => {
      const content = doc(h1('My Slide'), p('Body'), speaker('Notes'));
      const result = parsePresentation(content);
      expect(result[0]!.bodyNodes).toHaveLength(1);
      expect(result[0]!.bodyNodes[0]).toMatchObject({
        type: 'paragraph',
        content: [{ type: 'text', text: 'Body' }],
      });
    });

    it('assigns speaker notes to their enclosing slide', () => {
      const content = doc(
        h1('Slide 1'),
        p('Body 1'),
        speaker('Notes for 1'),
        h1('Slide 2'),
        p('Body 2'),
        speaker('Notes for 2')
      );
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('Notes for 1');
      expect(result[1]!.speakerNotes).toBe('Notes for 2');
    });

    it('returns empty string when no speaker notes present', () => {
      const content = doc(h1('Slide'), p('Body'));
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('');
    });

    it('does not treat a plain paragraph starting with ::: as speaker notes', () => {
      const content = doc(h1('Slide'), p(':::not-speaker hello:::'));
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('');
      expect(result[0]!.bodyNodes).toHaveLength(1);
    });

    it('trims whitespace from extracted speaker notes', () => {
      const content = doc(h1('Slide'), {
        type: 'paragraph',
        content: [{ type: 'text', text: ':::speaker   lots of spaces   :::' }],
      });
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('lots of spaces');
    });
  });

  describe('multi-line speaker notes blocks', () => {
    it('collects paragraphs between :::speaker and ::: as speaker notes', () => {
      const content = doc(
        h1('My Slide'),
        p('Body'),
        speakerOpen(),
        p('First note line.'),
        p('Second note line.'),
        speakerClose()
      );
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('First note line.\n\nSecond note line.');
      expect(result[0]!.speakerNotesNodes).toHaveLength(2);
      expect(result[0]!.bodyNodes).toHaveLength(1); // only 'Body'
    });

    it('excludes block open/close paragraphs from bodyNodes', () => {
      const content = doc(h1('Slide'), p('Body'), speakerOpen(), p('Note'), speakerClose());
      const result = parsePresentation(content);
      expect(result[0]!.bodyNodes).toHaveLength(1);
      expect(result[0]!.bodyNodes[0]).toMatchObject({
        type: 'paragraph',
        content: [{ type: 'text', text: 'Body' }],
      });
    });

    it('handles a single paragraph inside a speaker block', () => {
      const content = doc(h1('Slide'), speakerOpen(), p('Solo note.'), speakerClose());
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('Solo note.');
    });

    it('closes an unclosed speaker block at end of slide content', () => {
      const content = doc(h1('Slide'), speakerOpen(), p('Open-ended note.'));
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('Open-ended note.');
    });

    it('closes an open speaker block when a new H1 starts', () => {
      const content = doc(
        h1('Slide 1'),
        speakerOpen(),
        p('Notes for slide 1.'),
        h1('Slide 2'),
        p('Body 2')
      );
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('Notes for slide 1.');
      expect(result[1]!.speakerNotes).toBe('');
      expect(result[1]!.bodyNodes).toHaveLength(1);
    });

    it('supports multi-line block alongside single-line on different slides', () => {
      const content = doc(
        h1('Slide 1'),
        speaker('Short note'),
        h1('Slide 2'),
        speakerOpen(),
        p('Line one.'),
        p('Line two.'),
        speakerClose()
      );
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('Short note');
      expect(result[1]!.speakerNotes).toBe('Line one.\n\nLine two.');
    });

    it('recognises ::: speaker (with space) as a block-start opener', () => {
      const content = doc(h1('Slide'), speakerOpenSpaced(), p('Note text.'), speakerClose());
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('Note text.');
      expect(result[0]!.bodyNodes).toHaveLength(0);
    });

    it('recognises ::: speaker content ::: (with space, single-line) as speaker notes', () => {
      const content = doc(h1('Slide'), {
        type: 'paragraph',
        content: [{ type: 'text', text: '::: speaker Intro note :::' }],
      });
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('Intro note');
    });

    it('treats a standalone ::: paragraph outside a speaker block as a body node', () => {
      const content = doc(h1('Slide'), p('Body'), speakerClose());
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('');
      expect(result[0]!.bodyNodes).toHaveLength(2);
    });
  });

  describe('edge cases', () => {
    it('handles doc with only H1 nodes', () => {
      const content = doc(h1('A'), h1('B'), h1('C'));
      const result = parsePresentation(content);
      expect(result).toHaveLength(3);
      result.forEach((s) => {
        expect(s.bodyNodes).toHaveLength(0);
        expect(s.speakerNotes).toBe('');
      });
    });

    it('handles paragraphs with no content array (empty paragraph)', () => {
      const content = doc(h1('Slide'), emptyP(), p('After empty'));
      const result = parsePresentation(content);
      expect(result[0]!.bodyNodes).toHaveLength(2);
    });

    it('handles multi-text-node paragraphs (bold, italic etc.) without treating as speaker notes', () => {
      const multiTextPara: JSONContent = {
        type: 'paragraph',
        content: [
          { type: 'text', text: ':::speaker ' },
          { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
          { type: 'text', text: ' :::' },
        ],
      };
      const content = doc(h1('Slide'), multiTextPara);
      // Multi-text-node paragraphs: speaker notes are detected by joining text
      const result = parsePresentation(content);
      expect(result[0]!.speakerNotes).toBe('bold');
      expect(result[0]!.bodyNodes).toHaveLength(0);
    });
  });
});
