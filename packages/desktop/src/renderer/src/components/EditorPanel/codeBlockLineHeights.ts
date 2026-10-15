/**
 * Code block line-number gutter helpers (GH #39)
 *
 * The gutter has one number per logical line (split on '\n'). Long lines wrap onto several
 * visual rows, so each gutter row must be as tall as its logical line is rendered. These
 * helpers find where each logical line starts on screen and turn that into row heights.
 */

/** Offsets (in characters) of the first character of each logical line. */
export function getLineStartOffsets(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

/**
 * Heights for each gutter row, given the top of every logical line and the bottom of the
 * content. Line i spans from tops[i] to tops[i + 1] (the last line to `contentBottom`).
 */
export function computeLineHeights(tops: number[], contentBottom: number): number[] {
  return tops.map((top, i) => {
    const bottom = i + 1 < tops.length ? tops[i + 1]! : contentBottom;
    const height = bottom - top;
    return Number.isFinite(height) && height > 0 ? height : 0;
  });
}

/**
 * Measure the rendered height of every logical line inside `root` (the element that holds the
 * code text, possibly split into highlight spans). Returns null when layout is unavailable
 * (e.g. jsdom, or the element is not displayed).
 */
export function measureLineHeights(root: HTMLElement): number[] | null {
  const text = root.textContent ?? '';
  const rootRect = root.getBoundingClientRect();
  if (rootRect.height === 0 && rootRect.width === 0) return null;

  const textNodes: { node: Text; start: number }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let acc = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    textNodes.push({ node: n as Text, start: acc });
    acc += (n as Text).length;
  }
  if (textNodes.length === 0) return null;

  // Offsets are queried in increasing order, so one cursor over the text nodes serves all
  // lookups (a linear scan per line would be quadratic for big blocks).
  let cursor = 0;
  /** Top of the visual row holding the character at `offset`, or null if it has no box. */
  const rowTop = (offset: number): number | null => {
    while (cursor + 1 < textNodes.length && textNodes[cursor + 1]!.start <= offset) cursor++;
    const hit = textNodes[cursor]!;
    const local = Math.min(offset - hit.start, hit.node.length - 1);
    if (local < 0) return null;
    const range = document.createRange();
    range.setStart(hit.node, local);
    range.setEnd(hit.node, local + 1);
    const rect = range.getClientRects()[0];
    return rect ? rect.top : null;
  };

  const lineHeightPx = parseFloat(getComputedStyle(root).lineHeight);
  const starts = getLineStartOffsets(text);
  const tops: number[] = [];
  let previousLastRowTop: number | null = null;

  starts.forEach((start, i) => {
    const end = i + 1 < starts.length ? starts[i + 1]! - 1 : text.length; // exclusive of '\n'
    const isEmpty = end === start;
    let top = isEmpty ? null : rowTop(start);
    if (top === null) {
      // Empty line: it sits one line-height below the last visual row of the previous line
      if (previousLastRowTop === null || !Number.isFinite(lineHeightPx)) return;
      top = previousLastRowTop + lineHeightPx;
    }
    tops.push(top);
    previousLastRowTop = isEmpty ? top : (rowTop(end - 1) ?? top);
  });
  if (tops.length !== starts.length) return null;

  // Range rects start at the glyph box, not the line box: shift so line 1 starts at the
  // top of the content and the heights add up to the content height.
  const shift = tops[0]! - rootRect.top;
  const heights = computeLineHeights(
    tops.map((t) => t - shift),
    rootRect.bottom
  );
  // A zero-height row means the measurement is unreliable: let the caller fall back to
  // one-row-per-line rather than stack numbers on top of each other.
  return heights.some((h) => h <= 0) ? null : heights;
}
