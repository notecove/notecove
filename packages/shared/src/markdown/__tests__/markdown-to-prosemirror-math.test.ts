/**
 * Tests for LaTeX math markup parsing in the Markdown to ProseMirror converter.
 */

import { markdownToProsemirror } from '../markdown-to-prosemirror.js';

describe('markdownToProsemirror - math', () => {
  describe('inline math ($...$)', () => {
    it('should convert inline math to inlineMath node', () => {
      const result = markdownToProsemirror('Here is $\\frac{1}{2}$ inline.');

      expect(result.type).toBe('doc');
      const para = result.content![0];
      expect(para.type).toBe('paragraph');

      const mathNode = para.content!.find((n) => n.type === 'inlineMath');
      expect(mathNode).toBeDefined();
      expect(mathNode!.attrs).toEqual({ latex: '\\frac{1}{2}' });
    });

    it('should preserve surrounding text around inline math', () => {
      const result = markdownToProsemirror('Before $x^2$ after.');
      const para = result.content![0];
      const types = para.content!.map((n) => n.type);
      expect(types).toContain('text');
      expect(types).toContain('inlineMath');
    });

    it('should handle multiple inline math nodes in one paragraph', () => {
      const result = markdownToProsemirror('$a$ and $b$.');
      const para = result.content![0];
      const mathNodes = para.content!.filter((n) => n.type === 'inlineMath');
      expect(mathNodes).toHaveLength(2);
      expect(mathNodes[0].attrs!.latex).toBe('a');
      expect(mathNodes[1].attrs!.latex).toBe('b');
    });

    it('should not treat $$ as two inline math delimiters', () => {
      // Block math $$...$$ should not produce inlineMath
      const result = markdownToProsemirror('$$x^2$$');
      const para = result.content![0];
      const inlineMathNodes = (para?.content ?? []).filter((n) => n.type === 'inlineMath');
      expect(inlineMathNodes).toHaveLength(0);
    });
  });

  describe('block math ($$...$$)', () => {
    it('should convert block math to blockMath node', () => {
      const result = markdownToProsemirror('$$\\sum_{i=1}^{n} i$$');

      expect(result.type).toBe('doc');
      const mathNode = result.content!.find((n) => n.type === 'blockMath');
      expect(mathNode).toBeDefined();
      expect(mathNode!.attrs).toEqual({ latex: '\\sum_{i=1}^{n} i' });
    });

    it('should produce a top-level blockMath node (not nested in paragraph)', () => {
      const result = markdownToProsemirror('$$E = mc^2$$');
      const topLevelTypes = result.content!.map((n) => n.type);
      expect(topLevelTypes).toContain('blockMath');
    });

    it('should handle block math with newlines', () => {
      const result = markdownToProsemirror('$$\n\\frac{d}{dx} e^x = e^x\n$$');
      const mathNode = result.content!.find((n) => n.type === 'blockMath');
      expect(mathNode).toBeDefined();
      expect(mathNode!.attrs!.latex).toContain('\\frac{d}{dx}');
    });
  });
});
