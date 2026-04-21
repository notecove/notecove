/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Apple Notes HTML → Markdown conversion.
 *
 * Handles the specific HTML structure emitted by Apple Notes:
 * - <div> paragraph wrappers
 * - <h1>–<h3> headings (sometimes nested inside bold/div)
 * - <object><table> GFM tables
 * - <a href="applenote://link/{EntityId}"> internal note links
 * - Standard inline formatting: <b>, <i>, <u>, <s>
 * - Unquoted href attributes (pre-parsed by the HTML parser)
 *
 * Inline attachments (hashtags and internal links) are stripped by the
 * AppleScript body property and replaced with bare <br> elements. When
 * `inlineAttachments` is provided, those <br> placeholders are substituted
 * with the correct content (hashtag text or markdown links) in document order.
 */

import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import type { InlineAttachment } from './apple-notes-reader.js';

interface AppleLink {
  uuid: string;
  title: string;
}

interface ConversionResult {
  markdown: string;
  appleLinks: AppleLink[];
}

const APPLENOTE_LINK_RE = /^applenote:\/\/link\/(.+)$/;

/**
 * Return true if this <br> is the sole non-whitespace child of its parent <div>.
 * These represent empty paragraph separators, not inline attachment placeholders.
 */
function isEmptyParagraphBr(node: Node): boolean {
  const parent = node.parentElement;
  if (!parent || parent.nodeName !== 'DIV') return false;
  const nonWs = Array.from(parent.childNodes).filter(
    (n) => n.nodeType !== 3 || (n.textContent ?? '').trim() !== ''
  );
  return nonWs.length === 1 && nonWs[0] === node;
}

/**
 * Return true if this <br> is a trailing rendering artifact that should be
 * skipped (not counted as an attachment placeholder).
 *
 * Apple Notes emits an extra <br> after an attachment when the attachment
 * appears at the end of a block (before a paragraph break). This produces a
 * `<br><br>` pair where the SECOND <br> is the artifact.
 *
 * Detection: the <br> is trailing when:
 *   1. Its immediately preceding sibling is another <br>.
 *   2. There is at least one non-BR, non-whitespace node before the first BR
 *      in the pair — i.e. the BRs come AFTER some text content in the parent
 *      element (e.g. "See <br><br>").
 *
 * This avoids false positives for blocks that contain ONLY BRs (like
 * `<div><br><br><br></div>`) where all BRs are attachment placeholders.
 */
function isTrailingBr(node: Node): boolean {
  if (node.previousSibling?.nodeName !== 'BR') return false;
  // Walk preceding siblings: if any is non-BR non-whitespace content, this
  // is a trailing BR after inline content.
  let sib: ChildNode | null = node.parentElement?.firstChild ?? null;
  while (sib && sib !== node) {
    const isWhitespaceText = sib.nodeType === 3 && !(sib.textContent ?? '').trim();
    if (!isWhitespaceText && sib.nodeName !== 'BR') {
      return true;
    }
    sib = sib.nextSibling;
  }
  return false;
}

/**
 * Convert Apple Notes HTML body to Markdown.
 *
 * Returns the markdown string plus an array of internal Apple note links found
 * in the content (for two-pass EntityId→notecoveId resolution).
 *
 * @param noteTitle - If provided, strips a leading H1 heading that matches this
 *   title from the output. Apple Notes always begins the HTML body with
 *   <h1>Title</h1>; passing the title here avoids duplicating it when the
 *   caller already prepends `# Title` to the content.
 * @param inlineAttachments - Ordered list of inline attachments (links +
 *   hashtags) from the Core Data database, used to replace the <br> placeholder
 *   elements that Apple Notes' AppleScript export inserts.
 */
export function convertAppleNotesHtml(
  html: string,
  noteTitle?: string,
  inlineAttachments?: InlineAttachment[]
): ConversionResult {
  if (!html || !html.trim()) {
    return { markdown: '', appleLinks: [] };
  }

  const appleLinks: AppleLink[] = [];

  const td = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
  });

  // Apply GFM plugin (strikethrough, task list items; table rule is overridden below)
  td.use(gfm);

  // Custom table rule: handles tables WITHOUT <th> header rows (Apple Notes style).
  // The gfm plugin's table rule only converts tables with <th> cells. Apple Notes uses
  // <td> for all cells, so we need our own rule that promotes the first row to headers.
  td.addRule('apple-notes-table', {
    filter: 'table',
    replacement: (_content, node) => {
      const table = node as HTMLTableElement;
      const rows = Array.from(table.querySelectorAll('tr'));
      if (rows.length === 0) return _content;

      const getCells = (row: Element) =>
        Array.from(row.querySelectorAll('td, th')).map((cell) => cell.textContent?.trim() ?? '');

      const headerCells = getCells(rows[0]);
      const dataRows = rows.slice(1).map(getCells);

      const colCount = headerCells.length;
      if (colCount === 0) return _content;

      const headerRow = `| ${headerCells.join(' | ')} |`;
      const separatorRow = `| ${Array(colCount).fill('---').join(' | ')} |`;
      const dataRowLines = dataRows.map((cells) => {
        const padded = Array.from({ length: colCount }, (_, i) => cells[i] ?? '');
        return `| ${padded.join(' | ')} |`;
      });

      return '\n\n' + [headerRow, separatorRow, ...dataRowLines].join('\n') + '\n\n';
    },
  });

  // Unwrap <object> elements — Apple Notes wraps tables in <object>.
  // Returning _content passes through the already-converted inner nodes (e.g. the GFM table).
  td.addRule('unwrap-object', {
    filter: 'object',
    replacement: (_content) => _content,
  });

  // Handle Apple Notes internal links: applenote://link/{EntityId}
  // Convert to standard markdown link AND collect EntityId for pass-2 resolution
  td.addRule('apple-note-link', {
    filter: (node) => {
      return (
        node.nodeName === 'A' &&
        APPLENOTE_LINK_RE.test((node as HTMLAnchorElement).getAttribute('href') ?? '')
      );
    },
    replacement: (_content, node) => {
      const anchor = node as HTMLAnchorElement;
      const href = anchor.getAttribute('href') ?? '';
      const match = APPLENOTE_LINK_RE.exec(href);
      if (!match) return _content;
      const uuid = match[1];
      const title = anchor.textContent ?? '';
      appleLinks.push({ uuid, title });
      return `[${title}](${href})`;
    },
  });

  // For <div><br></div> (empty paragraph), emit a blank line separator.
  td.addRule('empty-div-br', {
    filter: (node) =>
      node.nodeName === 'DIV' && node.childNodes.length === 1 && node.firstChild?.nodeName === 'BR',
    replacement: () => '\n\n',
  });

  // Apple Notes exports checked checklist items as <li><strike>text</strike></li>.
  // Convert them to GFM task list items: - [x] text
  td.addRule('checked-list-item', {
    filter: (node) => {
      if (node.nodeName !== 'LI') return false;
      const children = Array.from(node.childNodes).filter(
        (n) => n.nodeType !== 3 || (n.textContent ?? '').trim() !== ''
      );
      return children.length === 1 && children[0].nodeName === 'STRIKE';
    },
    replacement: (_content, node) => {
      const text = (node as Element).querySelector('strike')?.textContent?.trim() ?? '';
      return `\n- [x] ${text}`;
    },
  });

  // Replace inline attachment <br> placeholders with hashtag text or markdown links.
  //
  // The AppleScript body property replaces each inline attachment (hashtag or
  // link) with a bare <br>. We use the ordered `inlineAttachments` array (from
  // the Core Data DB) to substitute them back in text order.
  //
  // Two special cases are skipped:
  //   1. <br> that is the sole non-whitespace child of its parent <div> — these
  //      are empty-paragraph separators, handled by the empty-div-br rule.
  //   2. A <br> whose immediately-preceding non-whitespace sibling is also a
  //      <br> — Apple Notes inserts a trailing <br> after an attachment when it
  //      appears at the end of a block (before a paragraph break). This second
  //      <br> is a rendering artifact and should be skipped.
  if (inlineAttachments && inlineAttachments.length > 0) {
    let attIndex = 0;
    td.addRule('inline-attachment-br', {
      filter: (node) => {
        if (node.nodeName !== 'BR') return false;
        if (isEmptyParagraphBr(node)) return false;
        return true;
      },
      replacement: (_content, node) => {
        // Skip trailing <br> that is directly adjacent to another <br> with no
        // text between them (Apple Notes rendering artifact: a <br><br> pair
        // appears when an attachment is at the end of a block before a paragraph
        // break). If there is intervening text (e.g. spaces), the <br> elements
        // are separate attachment placeholders and should each be replaced.
        if (isTrailingBr(node)) return '';

        if (attIndex >= inlineAttachments.length) return '';
        const att = inlineAttachments[attIndex++];

        let text: string;
        if (att.type === 'hashtag') {
          text = `#${att.tagText}`;
        } else {
          // link
          const url = `applenote://link/${att.targetUuid}`;
          appleLinks.push({ uuid: att.targetUuid, title: att.displayText });
          text = `[${att.displayText}](${url})`;
        }

        // Pad with spaces where adjacent content doesn't already provide them.
        // Two cases need a space:
        //   1. Adjacent text node that doesn't end/start with whitespace
        //   2. Adjacent attachment <br> — its textContent is empty so the text
        //      check alone would miss it, but it will emit non-empty content
        //      (e.g. "#travel" followed by "#eu" must become "#travel #eu")
        const isAttachmentBr = (n: Node | null): boolean =>
          n?.nodeName === 'BR' && !isEmptyParagraphBr(n) && !isTrailingBr(n);

        const prev = node.previousSibling;
        const next = node.nextSibling;
        const prevText = prev?.textContent ?? '';
        const nextText = next?.textContent ?? '';
        // For attachment-BR → attachment-BR adjacency, only add the prefix on
        // the RIGHT side (each BR claims its own leading space) so they don't
        // each emit a space and double up. For text adjacency, add as needed.
        const prefix =
          isAttachmentBr(prev) || (prevText !== '' && !/\s$/.test(prevText)) ? ' ' : '';
        const suffix = !isAttachmentBr(next) && nextText !== '' && !/^\s/.test(nextText) ? ' ' : '';
        return prefix + text + suffix;
      },
    });
  }

  let markdown = td.turndown(html);

  // Strip leading H1 that matches the note title (Apple Notes always starts the
  // body with <h1>Title</h1>; we strip it to avoid a duplicate heading when the
  // caller prepends # Title itself).
  if (noteTitle) {
    const expectedHeading = `# ${noteTitle}`;
    if (markdown.startsWith(expectedHeading)) {
      markdown = markdown.slice(expectedHeading.length).replace(/^\n+/, '');
    }
  }

  return { markdown, appleLinks };
}
