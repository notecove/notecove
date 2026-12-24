/**
 * Line range helper for code blocks.
 *
 * Code block content is a single text node with '\n' between logical lines.
 * Used for triple-click line selection (terminal-style).
 */

export interface LineRange {
  /** Start offset (inclusive) within the text */
  from: number;
  /** End offset (exclusive) within the text; excludes the newline */
  to: number;
}

/**
 * Get the logical line containing `offset` (newline excluded).
 * An offset sitting on a newline belongs to the line that ends there.
 */
export function getCodeBlockLineRange(text: string, offset: number): LineRange {
  const clamped = Math.max(0, Math.min(offset, text.length));
  // lastIndexOf treats a negative fromIndex as 0, so guard offset 0 explicitly
  const from = clamped === 0 ? 0 : text.lastIndexOf('\n', clamped - 1) + 1;
  const nextNewline = text.indexOf('\n', clamped);
  const to = nextNewline === -1 ? text.length : nextNewline;
  return { from, to };
}
