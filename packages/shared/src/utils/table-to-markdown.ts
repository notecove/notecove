/**
 * Shared GFM pipe-table serialisation for ProseMirror `table` nodes.
 *
 * Both Markdown exporters (shared and desktop) use this so table layout lives in one place; they
 * differ only in how inline content (text, links, checkboxes, ...) is rendered, which is injected
 * via `renderInline`.
 */

import type { JSONContent } from './prosemirror-to-markdown.js';

/** Renders a run of inline nodes (no hard breaks) to markdown. */
export type InlineRenderer = (inline: JSONContent[]) => string;

/** Renders a block without inline content (image, attachment, ...) to markdown; null to drop it. */
export type BlockRenderer = (block: JSONContent) => string | null;

type Alignment = 'left' | 'center' | 'right';

/** Block containers whose children are flattened into the cell's text */
const CONTAINER_TYPES = new Set([
  'bulletList',
  'orderedList',
  'taskList',
  'listItem',
  'taskItem',
  'blockquote',
]);

/** Leaf blocks whose content is inline nodes; everything else goes through the block renderer */
const TEXT_BLOCK_TYPES = new Set(['paragraph', 'heading', 'codeBlock']);

interface LeafBlock {
  node: JSONContent;
  /** Task checkbox prefix, from the enclosing taskItem (applies to its first block only) */
  prefix: string;
}

function taskPrefix(item: JSONContent): string {
  const checked = item.attrs?.['checked'];
  if (checked === true || checked === 'checked') return '[x] ';
  if (checked === 'nope') return '[-] ';
  return '[ ] ';
}

/** Collect leaf blocks of a cell, flattening lists and quotes. */
function collectLeafBlocks(node: JSONContent, out: LeafBlock[], prefix = ''): void {
  if (CONTAINER_TYPES.has(node.type)) {
    let childPrefix = node.type === 'taskItem' ? taskPrefix(node) : prefix;
    for (const child of node.content ?? []) {
      const before = out.length;
      collectLeafBlocks(child, out, childPrefix);
      if (out.length > before) childPrefix = '';
    }
  } else {
    out.push({ node, prefix });
  }
}

/** Split inline nodes into lines at hard breaks. */
function splitAtHardBreaks(inline: JSONContent[]): JSONContent[][] {
  const lines: JSONContent[][] = [[]];
  for (const n of inline) {
    if (n.type === 'hardBreak') {
      lines.push([]);
    } else {
      lines[lines.length - 1]?.push(n);
    }
  }
  return lines;
}

/** Make rendered text safe inside a pipe-table cell. */
function escapeCell(text: string): string {
  return text
    .replace(/\n/g, ' ')
    .replace(/(\\*)\|/g, (_m, backslashes: string) => `${backslashes}${backslashes}\\|`);
}

function renderCell(
  cell: JSONContent,
  renderInline: InlineRenderer,
  renderBlock: BlockRenderer
): string {
  const blocks: LeafBlock[] = [];
  for (const child of cell.content ?? []) collectLeafBlocks(child, blocks);

  const lines: string[] = [];
  for (const { node, prefix } of blocks) {
    const rendered = TEXT_BLOCK_TYPES.has(node.type)
      ? splitAtHardBreaks(node.content ?? []).map((line) => renderInline(line))
      : [renderBlock(node) ?? ''];
    rendered.forEach((text, i) => {
      const escaped = escapeCell(text);
      if (escaped !== '') lines.push(i === 0 ? prefix + escaped : escaped);
      else if (i === 0 && prefix !== '') lines.push(prefix.trimEnd());
    });
  }
  return lines.join('<br>');
}

function alignmentOf(cell: JSONContent): Alignment {
  const align = cell.attrs?.['textAlign'];
  return align === 'center' || align === 'right' ? align : 'left';
}

function spanOf(raw: unknown): number {
  return typeof raw === 'number' && raw > 1 ? raw : 1;
}

function separatorFor(align: Alignment): string {
  if (align === 'center') return ':---:';
  if (align === 'right') return '---:';
  return '---';
}

/**
 * Convert a ProseMirror `table` node to a GFM pipe table.
 *
 * - Header: first row is used as the header if all its cells are `tableHeader`; otherwise an empty
 *   header row is emitted so no data row is promoted (GFM requires a header).
 * - Merged cells: content goes in the first cell, spanned cells are empty (colspan); rows are padded
 *   to the widest row (covers rowspan, where ProseMirror omits the covered cells).
 */
export function convertTableNode(
  node: JSONContent,
  renderInline: InlineRenderer,
  renderBlock: BlockRenderer
): string {
  const rowNodes = node.content ?? [];
  if (rowNodes.length === 0) return '';

  const rows: string[][] = [];
  const alignments: Alignment[] = [];
  // Remaining rows each column is still covered by a rowspan cell from an earlier row.
  // ProseMirror omits those covered cells from later rows, so we re-insert empty cells.
  const covered: number[] = [];

  rowNodes.forEach((rowNode, rowIdx) => {
    const cells: string[] = [];
    const fillCovered = (): void => {
      while ((covered[cells.length] ?? 0) > 0) {
        covered[cells.length] = (covered[cells.length] ?? 0) - 1;
        cells.push('');
      }
    };

    for (const cell of rowNode.content ?? []) {
      fillCovered();
      const colspan = spanOf(cell.attrs?.['colspan']);
      const rowspan = spanOf(cell.attrs?.['rowspan']);
      const start = cells.length;
      cells.push(renderCell(cell, renderInline, renderBlock));
      for (let i = 1; i < colspan; i++) cells.push('');
      for (let i = 0; i < colspan; i++) covered[start + i] = rowspan - 1;
      if (rowIdx === 0) {
        const align = alignmentOf(cell);
        for (let i = 0; i < colspan; i++) alignments.push(align);
      }
    }
    // Trailing columns still covered by a rowspan from above
    while (covered.slice(cells.length).some((n) => n > 0)) {
      if ((covered[cells.length] ?? 0) > 0)
        covered[cells.length] = (covered[cells.length] ?? 0) - 1;
      cells.push('');
    }
    rows.push(cells);
  });

  const width = Math.max(...rows.map((r) => r.length), 1);
  const pad = (cells: string[]): string[] => [
    ...cells,
    ...Array<string>(width - cells.length).fill(''),
  ];
  const line = (cells: string[]): string => `| ${pad(cells).join(' | ')} |`;

  const firstRowCells = rowNodes[0]?.content ?? [];
  const hasHeader =
    firstRowCells.length > 0 && firstRowCells.every((c) => c.type === 'tableHeader');

  const separator = pad(alignments.map(separatorFor)).map((s) => s || '---');
  const lines: string[] = [];
  if (hasHeader) {
    lines.push(line(rows[0] ?? []));
  } else {
    lines.push(line([]));
  }
  lines.push(`| ${separator.join(' | ')} |`);
  for (const r of hasHeader ? rows.slice(1) : rows) lines.push(line(r));
  return lines.join('\n');
}
