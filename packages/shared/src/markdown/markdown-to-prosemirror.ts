/**
 * Markdown to ProseMirror JSON Conversion
 *
 * Uses the `markdown-it` library to parse markdown into tokens,
 * then converts those tokens to ProseMirror JSON format.
 *
 * This runs in Node.js without DOM dependencies.
 */

import MarkdownIt from 'markdown-it';
import texmath from 'markdown-it-texmath';
import type { Token } from 'markdown-it';
import type { ProseMirrorNode, ProseMirrorMark } from './prosemirror-to-yjs.js';
import { extractFrontmatter, type FrontmatterMetadata } from './frontmatter.js';
import { getEmojiRegistry } from '../emojis/emoji-registry.js';

// Create markdown-it instance with GFM features
const md = new MarkdownIt({
  html: true, // Enable HTML parsing to support <img> tags from export
  linkify: true,
  typographer: false,
})
  .enable(['strikethrough', 'table'])
  .use(texmath, { delimiters: 'dollars', katexOptions: { throwOnError: false } });

// Only auto-link URLs that have an explicit http:// or https:// scheme in the source text.
// linkify-it normalizes bare domains (e.g. notecove.io → http://notecove.io), but we only
// want to linkify text the user explicitly wrote with a scheme.
md.core.ruler.after('linkify', 'filter-md-autolinks', (state) => {
  for (const blockToken of state.tokens) {
    if (blockToken.type !== 'inline' || !blockToken.children) continue;

    const children = blockToken.children;
    for (let i = children.length - 1; i >= 0; i--) {
      const token = children[i];
      // Only filter linkify-generated links (not explicit markdown links)
      if (token.type !== 'link_open' || token.markup !== 'linkify') continue;

      // The text token immediately after link_open holds the original source text.
      // If it doesn't start with http:// or https://, the user wrote a bare domain
      // (e.g. notecove.io) and we should not linkify it.
      const textToken = children[i + 1];
      const sourceText = textToken?.type === 'text' ? textToken.content : '';
      if (!sourceText.startsWith('http://') && !sourceText.startsWith('https://')) {
        // Remove link_open, link_close — leave text token as plain text
        let closeIdx = -1;
        for (let j = i + 1; j < children.length; j++) {
          if (children[j].type === 'link_close') {
            closeIdx = j;
            break;
          }
        }
        if (closeIdx !== -1) {
          children.splice(closeIdx, 1);
          children.splice(i, 1);
        }
      }
    }
  }
});

/**
 * Replace emoji shortcodes (e.g., :smile:, :blobgrin:) with their Unicode characters
 * or leave custom emojis as-is for now (to be rendered as images by the emoji node)
 */
function replaceEmojiShortcodes(markdown: string): string {
  const registry = getEmojiRegistry();

  // Match :shortcode: patterns (any non-whitespace, non-colon characters) — per ADR/architecture/emoji-system.md
  return markdown.replace(/:([^\s:]+):/g, (match, shortcode: string) => {
    const emoji = registry.get(shortcode);

    // If we found the emoji and it has a Unicode character, replace it
    if (emoji?.unicode) {
      return emoji.unicode;
    }

    // For custom emojis (with imageUrl but no unicode), keep the shortcode format for now
    // The editor's emoji extension will render these as images
    return match;
  });
}

/**
 * Options for markdown to ProseMirror conversion
 */
export interface MarkdownToProsemirrorOptions {
  /**
   * When true, strips all chip/unfurl display mode attributes and forces links to plain display.
   * Used for paranoid mode profiles to prevent network requests from previews.
   */
  secureMode?: boolean;
}

/**
 * Result of converting markdown to ProseMirror with metadata extraction
 */
export interface MarkdownToProsemirrorResult {
  /** The ProseMirror JSON document */
  doc: ProseMirrorNode;
  /** The extracted frontmatter metadata (null if none found) */
  metadata: FrontmatterMetadata | null;
}

// Module-level flag for secure mode (set by markdownToProsemirror, read by processLinkDisplayModeAttributes)
let currentSecureMode = false;

/**
 * Convert markdown string to ProseMirror JSON document
 *
 * @param markdown The markdown string to convert
 * @param options Conversion options
 */
export function markdownToProsemirror(
  markdown: string,
  options?: MarkdownToProsemirrorOptions
): ProseMirrorNode {
  if (!markdown || markdown.trim() === '') {
    return { type: 'doc', content: [] };
  }

  // Set secure mode flag for inline processing
  currentSecureMode = options?.secureMode ?? false;

  // Preprocess: Replace emoji shortcodes with Unicode characters
  const preprocessed = replaceEmojiShortcodes(markdown);

  // Preprocess: Escape all | inside task links to prevent markdown-it's table parser
  // from treating them as column delimiters. This covers both the structural separator
  // between ID and title, and any | characters within the title itself
  // (e.g. "Fix bug | details"). GFM \| is restored as a literal | by markdown-it.
  const escapedLinks = preprocessed.replace(
    /\[\[[Tt]:[A-Za-z0-9_-]{1,}\|[^\]]+(?:\][^\]])*\]\]/g,
    (match) => match.replace(/\|/g, '\\|')
  );

  const tokens = md.parse(escapedLinks, {});
  const doc: ProseMirrorNode = {
    type: 'doc',
    content: convertTokens(tokens),
  };

  // Post-process: create oEmbedUnfurl blocks for unfurl links in paragraphs
  // Skip in secure mode to prevent creating nodes that would try to fetch data
  if (!currentSecureMode) {
    insertUnfurlBlocks(doc);
  }

  // Reset secure mode flag
  currentSecureMode = false;

  return doc;
}

/**
 * Convert markdown string to ProseMirror JSON document with frontmatter extraction
 *
 * Extracts YAML frontmatter (if present) and returns both the parsed document
 * and the metadata separately. This is useful for imports where metadata needs
 * to be applied to the note.
 *
 * @param markdown The markdown string to convert (may include frontmatter)
 * @param options Conversion options
 * @returns Object containing the ProseMirror document and extracted metadata
 */
export function markdownToProsemirrorWithMetadata(
  markdown: string,
  options?: MarkdownToProsemirrorOptions
): MarkdownToProsemirrorResult {
  if (!markdown || markdown.trim() === '') {
    return {
      doc: { type: 'doc', content: [] },
      metadata: null,
    };
  }

  // Extract frontmatter first
  const { metadata, content } = extractFrontmatter(markdown);

  // Parse the content (without frontmatter) to ProseMirror JSON
  const doc = markdownToProsemirror(content, options);

  return {
    doc,
    metadata,
  };
}

/**
 * Convert an array of markdown-it tokens to ProseMirror nodes
 */
function convertTokens(tokens: Token[]): ProseMirrorNode[] {
  const result: ProseMirrorNode[] = [];
  let i = 0;

  while (i < tokens.length) {
    const token = tokens[i];
    const { node, skip } = convertToken(token, tokens, i);
    if (node) {
      if (Array.isArray(node)) {
        result.push(...node);
      } else {
        result.push(node);
      }
    }
    i += skip;
  }

  return result;
}

/**
 * Convert a single token (and potentially its children) to ProseMirror node(s)
 * Returns the node and how many tokens to skip
 */
function convertToken(
  token: Token,
  tokens: Token[],
  index: number
): { node: ProseMirrorNode | ProseMirrorNode[] | null; skip: number } {
  switch (token.type) {
    case 'paragraph_open':
      return convertParagraph(tokens, index);

    case 'heading_open':
      return convertHeading(tokens, index);

    case 'fence':
      return { node: convertCodeBlock(token), skip: 1 };

    case 'code_block':
      return { node: convertCodeBlock(token), skip: 1 };

    case 'blockquote_open':
      return convertBlockquote(tokens, index);

    case 'bullet_list_open':
      return convertList(tokens, index, 'bulletList');

    case 'ordered_list_open':
      return convertList(tokens, index, 'orderedList');

    case 'hr':
      return { node: { type: 'horizontalRule' }, skip: 1 };

    case 'table_open':
      return convertTable(tokens, index);

    case 'html_block':
      return { node: convertHtmlBlock(token), skip: 1 };

    case 'math_block':
      return { node: { type: 'blockMath', attrs: { latex: token.content.trim() } }, skip: 1 };

    default:
      // Skip unknown or closing tokens
      return { node: null, skip: 1 };
  }
}

/**
 * Convert a paragraph (paragraph_open ... paragraph_close)
 */
function convertParagraph(tokens: Token[], index: number): { node: ProseMirrorNode; skip: number } {
  let skip = 1;
  const content: ProseMirrorNode[] = [];

  // Find inline content
  for (let i = index + 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'paragraph_close') {
      skip = i - index + 1;
      break;
    }
    if (token.type === 'inline' && token.children) {
      content.push(...convertInlineTokens(token.children));
    }
  }

  return {
    node: { type: 'paragraph', content: content.length > 0 ? content : undefined },
    skip,
  };
}

/**
 * Convert a heading (heading_open ... heading_close)
 */
function convertHeading(tokens: Token[], index: number): { node: ProseMirrorNode; skip: number } {
  const openToken = tokens[index];
  const level = parseInt(openToken.tag.substring(1), 10); // h1 -> 1
  let skip = 1;
  const content: ProseMirrorNode[] = [];

  for (let i = index + 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'heading_close') {
      skip = i - index + 1;
      break;
    }
    if (token.type === 'inline' && token.children) {
      content.push(...convertInlineTokens(token.children));
    }
  }

  return {
    node: {
      type: 'heading',
      attrs: { level },
      content: content.length > 0 ? content : undefined,
    },
    skip,
  };
}

/**
 * Convert a code block (fence or code_block token)
 */
function convertCodeBlock(token: Token): ProseMirrorNode {
  // Remove trailing newline if present
  const text = token.content.endsWith('\n') ? token.content.slice(0, -1) : token.content;

  return {
    type: 'codeBlock',
    attrs: { language: token.info || '' },
    content: text ? [{ type: 'text', text }] : undefined,
  };
}

/**
 * Convert a blockquote (blockquote_open ... blockquote_close)
 */
function convertBlockquote(
  tokens: Token[],
  index: number
): { node: ProseMirrorNode; skip: number } {
  let skip = 1;
  let depth = 1;
  const innerTokens: Token[] = [];

  for (let i = index + 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === 'blockquote_open') {
      depth++;
      innerTokens.push(token);
    } else if (token.type === 'blockquote_close') {
      depth--;
      if (depth === 0) {
        skip = i - index + 1;
        break;
      }
      innerTokens.push(token);
    } else {
      innerTokens.push(token);
    }
  }

  return {
    node: {
      type: 'blockquote',
      content: convertTokens(innerTokens),
    },
    skip,
  };
}

/**
 * Convert a list (bullet_list_open/ordered_list_open ... close)
 */
function convertList(
  tokens: Token[],
  index: number,
  listType: 'bulletList' | 'orderedList'
): { node: ProseMirrorNode; skip: number } {
  let skip = 1;
  let depth = 1;
  const items: ProseMirrorNode[] = [];
  let currentItemTokens: Token[] = [];
  let inItem = false;
  let itemDepth = 0;

  const closeType = listType === 'bulletList' ? 'bullet_list_close' : 'ordered_list_close';
  const openType = listType === 'bulletList' ? 'bullet_list_open' : 'ordered_list_open';

  for (let i = index + 1; i < tokens.length; i++) {
    const token = tokens[i];

    if (token.type === openType) {
      depth++;
      if (inItem) {
        currentItemTokens.push(token);
      }
    } else if (token.type === closeType) {
      depth--;
      if (depth === 0) {
        skip = i - index + 1;
        // Flush last item
        if (currentItemTokens.length > 0) {
          items.push(convertListItem(currentItemTokens));
        }
        break;
      }
      if (inItem) {
        currentItemTokens.push(token);
      }
    } else if (token.type === 'list_item_open') {
      if (inItem && itemDepth === 0) {
        // Flush previous item
        items.push(convertListItem(currentItemTokens));
        currentItemTokens = [];
      }
      if (itemDepth === 0) {
        inItem = true;
      } else {
        currentItemTokens.push(token);
      }
      itemDepth++;
    } else if (token.type === 'list_item_close') {
      itemDepth--;
      if (itemDepth === 0) {
        items.push(convertListItem(currentItemTokens));
        currentItemTokens = [];
        inItem = false;
      } else {
        currentItemTokens.push(token);
      }
    } else if (inItem) {
      currentItemTokens.push(token);
    }
  }

  return {
    node: { type: listType, content: items },
    skip,
  };
}

/**
 * Task checkbox at the start of a list item: `[ ]` unchecked, `[x]` checked, `[-]` won't do.
 * Must stay in sync with getTaskPrefix() in utils/prosemirror-to-markdown.ts.
 */
const TASK_CHECKBOX_PATTERN = /^\[([ xX-])\]\s*/;

/**
 * Convert list item tokens to a listItem or taskItem node.
 *
 * Content is delegated to the generic `convertTokens`, so a list item can
 * hold any block type `convertTokens` supports (paragraph, nested list,
 * fenced code, blockquote, heading, hr, table, ...) — not just the few
 * types a dedicated list-item converter would special-case. See GH #75.
 */
function convertListItem(tokens: Token[]): ProseMirrorNode {
  // Check if this is a task item (checkbox at the start)
  const firstInline = tokens.find((t) => t.type === 'inline');
  if (firstInline && firstInline.content) {
    const taskMatch = firstInline.content.match(TASK_CHECKBOX_PATTERN);
    if (taskMatch) {
      const marker = taskMatch[1].toLowerCase();
      const checked = marker === 'x' ? 'checked' : marker === '-' ? 'nope' : 'unchecked';
      // Remove the checkbox from content
      const modifiedTokens = tokens.map((t) => {
        if (t === firstInline && t.children) {
          // Create a shallow copy with modified content using Object.assign to preserve Token prototype
          const newToken = Object.assign(
            Object.create(Object.getPrototypeOf(t) as object | null) as Token,
            t
          );
          newToken.content = t.content.replace(TASK_CHECKBOX_PATTERN, '');
          // Also update children
          if (t.children.length > 0 && t.children[0].type === 'text') {
            const firstChild = t.children[0];
            const newChild = Object.assign(
              Object.create(Object.getPrototypeOf(firstChild) as object | null) as Token,
              firstChild
            );
            newChild.content = firstChild.content.replace(TASK_CHECKBOX_PATTERN, '');
            newToken.children = [newChild, ...t.children.slice(1)];
          }
          return newToken;
        }
        return t;
      });
      return {
        type: 'taskItem',
        attrs: { checked },
        content: convertTokens(modifiedTokens),
      };
    }
  }

  return {
    type: 'listItem',
    content: convertTokens(tokens),
  };
}

/**
 * Extract text alignment from a cell token's style attribute
 * markdown-it sets style="text-align:left|center|right" on th/td tokens
 */
function extractCellAlignment(token: Token): 'left' | 'center' | 'right' | null {
  const style = token.attrGet('style');
  if (typeof style !== 'string') return null;

  const match = style.match(/text-align:\s*(left|center|right)/);
  if (match) {
    return match[1] as 'left' | 'center' | 'right';
  }
  return null;
}

/**
 * Convert a table
 */
function convertTable(tokens: Token[], index: number): { node: ProseMirrorNode; skip: number } {
  let skip = 1;
  const rows: ProseMirrorNode[] = [];
  let currentRow: ProseMirrorNode[] = [];
  let isHeader = false;

  for (let i = index + 1; i < tokens.length; i++) {
    const token = tokens[i];

    if (token.type === 'table_close') {
      skip = i - index + 1;
      break;
    } else if (token.type === 'thead_open') {
      isHeader = true;
    } else if (token.type === 'thead_close') {
      isHeader = false;
    } else if (token.type === 'tr_open') {
      currentRow = [];
    } else if (token.type === 'tr_close') {
      rows.push({ type: 'tableRow', content: currentRow });
    } else if (token.type === 'th_open' || token.type === 'td_open') {
      const cellType = isHeader ? 'tableHeader' : 'tableCell';

      // Extract alignment from cell style attribute
      const textAlign = extractCellAlignment(token);

      // Find inline content
      const content: ProseMirrorNode[] = [];
      for (let j = i + 1; j < tokens.length; j++) {
        const t = tokens[j];
        if (t.type === 'th_close' || t.type === 'td_close') {
          i = j;
          break;
        }
        if (t.type === 'inline' && t.children) {
          content.push(...convertInlineTokens(t.children));
        }
      }

      // Build cell node with optional alignment attribute
      const cellNode: ProseMirrorNode = {
        type: cellType,
        content: [{ type: 'paragraph', content: content.length > 0 ? content : undefined }],
      };

      // Only add textAlign attribute if not the default (left)
      if (textAlign && textAlign !== 'left') {
        cellNode.attrs = { textAlign };
      }

      currentRow.push(cellNode);
    }
  }

  return {
    node: { type: 'table', content: rows },
    skip,
  };
}

/**
 * Convert HTML block (best effort - preserve as text)
 */
function convertHtmlBlock(token: Token): ProseMirrorNode | null {
  if (!token.content || token.content.trim() === '') {
    return null;
  }

  // Check if this is an <img> tag (from export with alignment/width/caption)
  const imgMatch = token.content.match(/<img\s+([^>]+)>/i);
  if (imgMatch) {
    // Extract src and alt attributes from the img tag
    const attrs = imgMatch[1] ?? '';
    const srcMatch = attrs.match(/src=["']([^"']+)["']/i);
    const altMatch = attrs.match(/alt=["']([^"']*)["']/i);

    if (srcMatch) {
      const src = srcMatch[1] ?? '';
      const alt = altMatch ? (altMatch[1] ?? '') : '';

      // Return an importImage node (will be converted to notecoveImage during import)
      return {
        type: 'importImage',
        attrs: {
          src,
          alt,
        },
      };
    }
  }

  // For other HTML blocks, return as text
  return {
    type: 'paragraph',
    content: [{ type: 'text', text: token.content }],
  };
}

/**
 * Valid display modes for links
 */
const VALID_DISPLAY_MODES = ['link', 'chip', 'unfurl'] as const;
type LinkDisplayMode = (typeof VALID_DISPLAY_MODES)[number];

/**
 * Insert oEmbedUnfurl blocks after paragraphs containing unfurl links
 *
 * When a link has displayMode: 'unfurl', the editor expects an oEmbedUnfurl
 * block node after the paragraph to display the rich preview. This function
 * scans the document for such links and inserts the blocks.
 *
 * Only processes top-level paragraphs (not paragraphs in lists, blockquotes, etc.)
 * because unfurls only work in standalone paragraphs.
 *
 * @param doc The ProseMirror JSON document (modified in place)
 */
function insertUnfurlBlocks(doc: ProseMirrorNode): void {
  if (!doc.content) return;

  const newContent: ProseMirrorNode[] = [];

  for (const block of doc.content) {
    newContent.push(block);

    // Only process paragraphs at the top level
    if (block.type === 'paragraph' && block.content) {
      // Find unfurl links in this paragraph
      const unfurlUrls: string[] = [];

      for (const node of block.content) {
        if (node.type === 'text' && node.marks) {
          const linkMark = node.marks.find((m) => m.type === 'link');
          if (linkMark?.attrs) {
            const attrs = linkMark.attrs as { href?: string; displayMode?: string };
            if (attrs.displayMode === 'unfurl' && attrs.href) {
              unfurlUrls.push(attrs.href);
            }
          }
        }
      }

      // Create oEmbedUnfurl blocks for each unfurl link
      for (const url of unfurlUrls) {
        newContent.push({
          type: 'oembedUnfurl',
          attrs: {
            url,
            oembedType: null,
            title: null,
            description: null,
            thumbnailUrl: null,
            providerName: null,
            providerUrl: null,
            authorName: null,
            html: null,
            width: null,
            height: null,
            fetchedAt: null,
            isLoading: true,
            error: null,
            errorType: null,
          },
        });
      }
    }
  }

  doc.content = newContent;
}

/**
 * Regex to match display mode attributes at the start of text
 * Captures optional leading whitespace and the display mode
 * Examples: "{.link}", " {.chip}", "  {.unfurl}"
 */
const DISPLAY_MODE_REGEX = /^(\s*)\{\.(\w+)\}/;

/**
 * Process link display mode attributes in inline content
 *
 * Looks for patterns like `{.link}`, `{.chip}`, `{.unfurl}` after links
 * and moves the display mode to the preceding link mark's attrs.
 *
 * In secure mode, chip and unfurl modes are stripped (links stay as plain links).
 *
 * @param nodes Array of inline ProseMirror nodes
 * @returns Processed array with display modes applied to links
 */
function processLinkDisplayModeAttributes(nodes: ProseMirrorNode[]): ProseMirrorNode[] {
  if (nodes.length === 0) return nodes;

  const result: ProseMirrorNode[] = [];

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];

    // Check if this is a text node that might contain a display mode attribute
    if (node.type === 'text' && node.text) {
      const match = DISPLAY_MODE_REGEX.exec(node.text);

      if (match) {
        const [fullMatch, whitespace, mode] = match;

        // Check if this is a valid display mode
        if (VALID_DISPLAY_MODES.includes(mode as LinkDisplayMode)) {
          // In secure mode, strip chip and unfurl modes (don't apply them to links)
          // This prevents network requests for previews/favicons
          const shouldApplyMode = !currentSecureMode || mode === 'link';

          // Look for a preceding node with a link mark
          const prevNode = result[result.length - 1];

          if (prevNode?.marks?.some((m) => m.type === 'link')) {
            // Found a link - update its displayMode (unless secure mode strips it)
            if (shouldApplyMode) {
              const updatedMarks = prevNode.marks.map((m) => {
                if (m.type === 'link') {
                  return {
                    ...m,
                    attrs: {
                      ...m.attrs,
                      displayMode: mode,
                    },
                  };
                }
                return m;
              });

              // Update the previous node in result
              result[result.length - 1] = {
                ...prevNode,
                marks: updatedMarks,
              };
            }
            // In secure mode, we still remove the attribute but don't apply the mode

            // Remove the attribute from this text node
            const remainingText = node.text.slice(fullMatch.length);

            // If there's remaining text, add it as a new node
            if (remainingText) {
              result.push(createTextNode(remainingText, node.marks ? [...node.marks] : []));
            }

            // Also need to handle if whitespace was consumed from end of previous node
            // But since the whitespace is in THIS node, we've already handled it
            continue;
          } else if (
            prevNode?.type === 'text' &&
            prevNode.text &&
            whitespace === '' &&
            result.length >= 2
          ) {
            // The whitespace might be at the end of the previous text node
            // Check if there's a link node before that
            const prevPrevNode = result[result.length - 2];

            if (
              prevPrevNode?.marks?.some((m) => m.type === 'link') &&
              prevNode.text.match(/^\s+$/)
            ) {
              // Previous node is whitespace, and before that is a link
              // We know marks exists from the check above
              if (shouldApplyMode) {
                const updatedMarks = prevPrevNode.marks.map((m) => {
                  if (m.type === 'link') {
                    return {
                      ...m,
                      attrs: {
                        ...m.attrs,
                        displayMode: mode,
                      },
                    };
                  }
                  return m;
                });

                result[result.length - 2] = {
                  ...prevPrevNode,
                  marks: updatedMarks,
                };
              }
              // In secure mode, we still strip the attribute but don't apply the mode

              // Remove the whitespace node
              result.pop();

              // Remove the attribute from this text node
              const remainingText = node.text.slice(fullMatch.length);
              if (remainingText) {
                result.push(createTextNode(remainingText, node.marks ? [...node.marks] : []));
              }
              continue;
            }
          }
        }
        // Invalid mode or no preceding link - fall through to add node as-is
      }
    }

    result.push(node);
  }

  return result;
}

/**
 * Strip protocol (http:// or https://) from a URL for comparison
 */
function stripProtocol(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

/**
 * Check whether link text "matches" the href, meaning the link is eligible
 * for automatic chipping. A match means the user didn't write custom anchor text.
 */
function linkTextMatchesHref(text: string, href: string): boolean {
  return text === href || text === stripProtocol(href);
}

/**
 * Preserve custom link text by setting displayMode: 'link' on links where
 * the displayed text differs from the URL. This prevents the editor's
 * displayModeBakeInPlugin from auto-chipping links with meaningful anchor text.
 *
 * Rules:
 * - Skip links that already have an explicit displayMode (chip/link/unfurl)
 * - If a link spans multiple nodes (formatted text), always force 'link'
 * - If a single-node link's text matches the href (or href without protocol), leave it alone
 * - Otherwise, set displayMode: 'link'
 */
function preserveCustomLinkText(nodes: ProseMirrorNode[]): ProseMirrorNode[] {
  if (nodes.length === 0) return nodes;

  // Group consecutive nodes by their link mark href to detect multi-node links
  const result = [...nodes];

  // First pass: identify link spans (consecutive nodes sharing the same link href)
  type LinkSpan = { indices: number[]; href: string; hasExplicitMode: boolean };
  const linkSpans: LinkSpan[] = [];
  let currentSpan: LinkSpan | null = null;

  for (let i = 0; i < result.length; i++) {
    const node = result[i];
    const linkMark = node.marks?.find((m) => m.type === 'link');

    if (linkMark) {
      const href = (linkMark.attrs as { href?: string })?.href || '';
      const displayMode = (linkMark.attrs as { displayMode?: string })?.displayMode;
      const hasExplicit =
        displayMode === 'link' || displayMode === 'chip' || displayMode === 'unfurl';

      if (currentSpan && currentSpan.href === href) {
        currentSpan.indices.push(i);
        if (hasExplicit) currentSpan.hasExplicitMode = true;
      } else {
        if (currentSpan) linkSpans.push(currentSpan);
        currentSpan = { indices: [i], href, hasExplicitMode: hasExplicit };
      }
    } else {
      if (currentSpan) {
        linkSpans.push(currentSpan);
        currentSpan = null;
      }
    }
  }
  if (currentSpan) linkSpans.push(currentSpan);

  // Second pass: apply displayMode: 'link' where needed
  for (const span of linkSpans) {
    if (span.hasExplicitMode) continue;

    const isMultiNode = span.indices.length > 1;

    if (isMultiNode) {
      // Formatted link text — always force 'link'
      for (const idx of span.indices) {
        result[idx] = setLinkDisplayMode(result[idx], 'link');
      }
    } else {
      // Single node — check if text matches href
      const node = result[span.indices[0]];
      const text = node.text || '';
      if (!linkTextMatchesHref(text, span.href)) {
        result[span.indices[0]] = setLinkDisplayMode(node, 'link');
      }
    }
  }

  return result;
}

/**
 * Create a copy of a node with displayMode set on its link mark
 */
function setLinkDisplayMode(node: ProseMirrorNode, displayMode: string): ProseMirrorNode {
  return {
    ...node,
    marks: node.marks?.map((m) =>
      m.type === 'link' ? { ...m, attrs: { ...m.attrs, displayMode } } : m
    ),
  };
}

/**
 * Convert inline tokens to text nodes with marks
 */
/**
 * Tracks emphasis-like marks (bold/italic/strike/link) by nesting depth
 * rather than a simple push/pop stack.
 *
 * markdown-it emits a "forced reopen" - two consecutive *_open tokens of the
 * same type with no close between them - when a closer is immediately
 * preceded by whitespace and therefore flanking-rule-ineligible to close the
 * mark that's already open (e.g. the "**" right before the backtick in
 * `**Do NOT set **\`FOO_BAR\`**.**`). A plain push/pop stack would leak that
 * outer mark onto whatever sits inside the forced-reopen region (here, the
 * code span) and onto the markdown-it `*_close` token.
 *
 * Only depth === 1 is genuinely active; a same-type mark reaching depth >= 2
 * is a forced-reopen artifact, not real author intent (CommonMark has no
 * other way to produce it), so it's suppressed until it closes back down to
 * depth 1. See gh#119.
 *
 * Exported (but not re-exported from the package index, so it stays out of
 * `@notecove/shared`'s public API) solely so its edge cases — like closing a
 * mark type that was never opened — can be unit tested directly, without
 * having to coax markdown-it into emitting a specific token sequence.
 */
export class MarkDepthTracker {
  // depth and mark travel together per type, so one Map holds both instead
  // of two Maps that always have to be read/written in lockstep.
  private readonly state = new Map<string, { depth: number; mark: ProseMirrorMark }>();

  open(mark: ProseMirrorMark): void {
    const existing = this.state.get(mark.type);
    if (existing) {
      this.state.set(mark.type, { depth: existing.depth + 1, mark: existing.mark });
    } else {
      this.state.set(mark.type, { depth: 1, mark });
    }
  }

  /**
   * Closes one level of nesting for `type`. Closing a type that isn't open
   * floors at depth 0 rather than throwing: markdown-it's own tokenizer
   * always balances `*_open`/`*_close` pairs for the mark types this tracks,
   * so in practice every `close()` call here has a matching `open()` — this
   * guard only protects against a hypothetical future caller that doesn't
   * hold that invariant.
   */
  close(type: string): void {
    const existing = this.state.get(type);
    if (!existing) return;
    const depth = existing.depth - 1;
    if (depth <= 0) {
      this.state.delete(type);
    } else {
      this.state.set(type, { depth, mark: existing.mark });
    }
  }

  active(): ProseMirrorMark[] {
    const marks: ProseMirrorMark[] = [];
    for (const entry of this.state.values()) {
      if (entry.depth === 1) {
        marks.push(entry.mark);
      }
    }
    return marks;
  }
}

function convertInlineTokens(tokens: Token[]): ProseMirrorNode[] {
  const result: ProseMirrorNode[] = [];
  const marks = new MarkDepthTracker();

  for (const token of tokens) {
    switch (token.type) {
      case 'text':
        if (token.content) {
          result.push(createTextNode(token.content, marks.active()));
        }
        break;

      case 'code_inline':
        // The real editor schema declares the Code mark `excludes: '_'`, so
        // code can never coexist with any other mark there. Don't inherit
        // active marks here, so hand-authored/pasted markdown can't produce a
        // [bold, code]-style node the editor could never create — which
        // would corrupt on round-trip (see gh#119).
        result.push(createTextNode(token.content, [{ type: 'code' }]));
        break;

      case 'strong_open':
        marks.open({ type: 'bold' });
        break;

      case 'strong_close':
        marks.close('bold');
        break;

      case 'em_open':
        marks.open({ type: 'italic' });
        break;

      case 'em_close':
        marks.close('italic');
        break;

      case 's_open':
        marks.open({ type: 'strike' });
        break;

      case 's_close':
        marks.close('strike');
        break;

      case 'link_open': {
        const href = token.attrGet('href') || '';
        marks.open({ type: 'link', attrs: { href } });
        break;
      }

      case 'link_close':
        marks.close('link');
        break;

      case 'image': {
        // Create a notecoveImage node with the source path (to be resolved later)
        // Note: Images in markdown are inline, but notecoveImage is a block node.
        // We create a special inline marker that will be lifted to block level later.
        const alt = token.content || token.attrGet('alt') || '';
        const src = token.attrGet('src') || '';
        // Use a special node type that signals an image to be imported
        // The import service will replace this with a proper notecoveImage block
        result.push({
          type: 'importImage',
          attrs: {
            src,
            alt,
          },
        });
        break;
      }

      case 'math_inline':
        result.push({ type: 'inlineMath', attrs: { latex: token.content } });
        break;

      case 'softbreak':
        result.push(createTextNode('\n', marks.active()));
        break;

      case 'hardbreak':
        result.push(createTextNode('\n', marks.active()));
        break;

      default:
        // Handle any remaining content
        if (token.content) {
          result.push(createTextNode(token.content, marks.active()));
        }
    }
  }

  // Process link display mode attributes (e.g., {.link}, {.chip}, {.unfurl})
  const withDisplayModes = processLinkDisplayModeAttributes(result);

  // Preserve custom link text by forcing displayMode: 'link' when text differs from URL
  return preserveCustomLinkText(withDisplayModes);
}

/**
 * Create a text node with optional marks
 */
function createTextNode(text: string, marks: ProseMirrorMark[]): ProseMirrorNode {
  if (marks.length === 0) {
    return { type: 'text', text };
  }
  return { type: 'text', text, marks };
}

/**
 * Image reference found in markdown
 */
export interface ImageReference {
  /** Original src path from markdown */
  src: string;
  /** Alt text */
  alt: string;
  /** Path to the node in the JSON tree (for updating) */
  path: number[];
}

/**
 * Extract all image references from a ProseMirror JSON document
 * Returns paths to importImage nodes that can be used to update them
 */
export function extractImageReferences(doc: ProseMirrorNode): ImageReference[] {
  const refs: ImageReference[] = [];

  function walk(node: ProseMirrorNode, path: number[]): void {
    if (node.type === 'importImage' && node.attrs) {
      refs.push({
        src: (node.attrs as { src?: string }).src ?? '',
        alt: (node.attrs as { alt?: string }).alt ?? '',
        path: [...path],
      });
    }

    if (node.content) {
      for (let i = 0; i < node.content.length; i++) {
        walk(node.content[i], [...path, i]);
      }
    }
  }

  walk(doc, []);
  return refs;
}

/**
 * Update a node in the ProseMirror JSON tree at the given path
 */
function updateNodeAtPath(doc: ProseMirrorNode, path: number[], newNode: ProseMirrorNode): void {
  if (path.length === 0) return;

  let current: ProseMirrorNode = doc;
  for (let i = 0; i < path.length - 1; i++) {
    if (!current.content) return;
    current = current.content[path[i]];
  }

  if (current.content) {
    current.content[path[path.length - 1]] = newNode;
  }
}

/**
 * Convert importImage nodes to either notecoveImage (with imageId) or text placeholders
 * This modifies the document in place
 *
 * @param doc The ProseMirror JSON document
 * @param imageMap Map from src to { imageId, sdId } for successfully imported images
 */
export function resolveImportImages(
  doc: ProseMirrorNode,
  imageMap: Map<string, { imageId: string; sdId: string }>
): void {
  const refs = extractImageReferences(doc);

  for (const ref of refs) {
    const imported = imageMap.get(ref.src);
    let newNode: ProseMirrorNode;

    if (imported) {
      // Successfully imported - create notecoveImage node
      newNode = {
        type: 'notecoveImage',
        attrs: {
          imageId: imported.imageId,
          sdId: imported.sdId,
          alt: ref.alt,
          caption: '',
          width: null,
          linkHref: null,
        },
      };
    } else {
      // Image not found - create text placeholder
      newNode = {
        type: 'text',
        text: `[Image: ${ref.alt || ref.src}]`,
      };
    }

    updateNodeAtPath(doc, ref.path, newNode);
  }
}

/**
 * Process wikilinks in text nodes
 *
 * Converts `[[Note Title]]` and `[[Note Title#Heading Text]]` to intermediate markers
 * that can be resolved to actual note IDs during import.
 *
 * Format: [[__import_title__:Note Title]] or [[__import_title__:Note Title#Heading Text]]
 *
 * This modifies the document in place.
 *
 * @param doc The ProseMirror JSON document
 */
export function processWikilinks(doc: ProseMirrorNode): void {
  // Pattern to match [[Note Title]] or [[Note Title#Heading Text]]
  // Excludes task links [[T:...]] and note link aliases [[N:...]] via negative lookahead
  // Captures: note title, optional heading text
  const wikilinkPattern = /\[\[(?![Tt]:)(?![Nn]:)([^\]#]+)(?:#([^\]]+))?\]\]/g;

  function processNode(node: ProseMirrorNode): void {
    if (node.type === 'text' && node.text) {
      // Replace wikilinks with import title markers
      node.text = node.text.replace(wikilinkPattern, (_match, title: string, heading?: string) => {
        const trimmedTitle = title.trim();
        if (heading) {
          const trimmedHeading = heading.trim();
          return `[[__import_title__:${trimmedTitle}#${trimmedHeading}]]`;
        }
        return `[[__import_title__:${trimmedTitle}]]`;
      });
    }

    if (node.content) {
      for (const child of node.content) {
        processNode(child);
      }
    }
  }

  processNode(doc);
}

/**
 * Link reference found in markdown pointing to another .md file
 */
export interface LinkReference {
  /** Original href path from markdown (e.g., "./other-note.md") */
  href: string;
  /** Display text of the link */
  text: string;
  /** Path to the node in the JSON tree */
  path: number[];
}

/**
 * Extract all inter-note link references from a ProseMirror JSON document
 * These are links where href ends with .md (pointing to other markdown files)
 */
export function extractLinkReferences(doc: ProseMirrorNode): LinkReference[] {
  const refs: LinkReference[] = [];

  function walk(node: ProseMirrorNode, path: number[]): void {
    // Check text nodes with link marks
    if (node.type === 'text' && node.text && node.marks) {
      const linkMark = node.marks.find((m) => m.type === 'link');
      if (linkMark && linkMark.attrs) {
        const href = (linkMark.attrs as { href?: string }).href ?? '';
        // Check if this is a link to a .md file (not external)
        if (href.endsWith('.md') && !href.startsWith('http://') && !href.startsWith('https://')) {
          refs.push({
            href,
            text: node.text,
            path: [...path],
          });
        }
      }
    }

    if (node.content) {
      for (let i = 0; i < node.content.length; i++) {
        walk(node.content[i], [...path, i]);
      }
    }
  }

  walk(doc, []);
  return refs;
}

/**
 * Convert inter-note markdown links to [[import:path|text]] markers
 * This modifies the document in place
 *
 * Links to .md files are converted from linked text to [[import:path.md|Display Text]] plain text
 * This allows the import service to resolve them to actual note IDs later
 */
export function convertLinksToImportMarkers(doc: ProseMirrorNode): void {
  const refs = extractLinkReferences(doc);

  for (const ref of refs) {
    // Replace the linked text node with plain text containing the import marker
    // Format: [[import:relative/path.md|Display Text]]
    const markerText = `[[import:${ref.href}|${ref.text}]]`;
    const newNode: ProseMirrorNode = {
      type: 'text',
      text: markerText,
      // Remove the link mark - this is now plain text with a marker
    };

    updateNodeAtPath(doc, ref.path, newNode);
  }
}

/**
 * Resolve [[import:path|text]] markers to actual [[noteId]] inter-note links
 * This should be called after all notes have been imported
 *
 * @param doc The ProseMirror JSON document
 * @param pathToNoteId Map from relative file paths to note IDs
 */
export function resolveImportLinkMarkers(
  doc: ProseMirrorNode,
  pathToNoteId: Map<string, string>
): void {
  // Pattern to match [[import:path|text]] markers
  const importLinkPattern = /\[\[import:([^|]+)\|([^\]]+)\]\]/g;

  function processNode(node: ProseMirrorNode): void {
    if (node.type === 'text' && node.text) {
      // Replace import markers with actual note links
      node.text = node.text.replace(importLinkPattern, (_match, path: string, text: string) => {
        // Normalize the path (remove leading ./)
        const normalizedPath = path.replace(/^\.\//, '');

        // Look up the note ID
        const noteId = pathToNoteId.get(normalizedPath) ?? pathToNoteId.get(path);

        if (noteId) {
          // Found the note - create inter-note link with embedded title for fallback
          return `[[${noteId}|${text}]]`;
        } else {
          // Note not found - keep as regular text with link indicator
          return `[${text}]`;
        }
      });
    }

    if (node.content) {
      for (const child of node.content) {
        processNode(child);
      }
    }
  }

  processNode(doc);
}

/**
 * Resolve [[__import_title__:Note Title]] and [[__import_title__:Note Title#Heading Text]] markers
 * to actual [[noteId]] or [[noteId#headingId]] inter-note links
 *
 * @param doc The ProseMirror JSON document
 * @param titleToNoteId Map from note titles (lowercase) to note IDs
 * @param getNoteContent Function to load note content by ID (for heading resolution)
 */
export function resolveWikilinkMarkers(
  doc: ProseMirrorNode,
  titleToNoteId: Map<string, string>,
  getNoteContent?: (noteId: string) => ProseMirrorNode | null
): void {
  // Pattern to match [[__import_title__:Title]] or [[__import_title__:Title#Heading]]
  const titleMarkerPattern = /\[\[__import_title__:([^\]#]+)(?:#([^\]]+))?\]\]/g;

  function processNode(node: ProseMirrorNode): void {
    if (node.type === 'text' && node.text) {
      // Replace title markers with actual note links
      node.text = node.text.replace(
        titleMarkerPattern,
        (_match, title: string, heading?: string) => {
          const normalizedTitle = title.trim().toLowerCase();

          // Look up the note ID by title
          const noteId = titleToNoteId.get(normalizedTitle);

          if (!noteId) {
            // Note not found - create unresolved placeholder
            if (heading) {
              return `[[__unresolved__:${title.trim()}#${heading.trim()}]]`;
            }
            return `[[__unresolved__:${title.trim()}]]`;
          }

          // Note found - handle heading if present
          if (heading && getNoteContent) {
            const targetContent = getNoteContent(noteId);
            if (targetContent) {
              // Find heading in target note
              const headingId = findHeadingIdByText(targetContent, heading.trim());
              if (headingId) {
                return `[[${noteId}#${headingId}|${title.trim()}]]`;
              }
            }
            // Heading not found - link to note only (with embedded title as fallback)
            return `[[${noteId}|${title.trim()}]]`;
          }

          // Simple link without heading (with embedded title as fallback)
          return `[[${noteId}|${title.trim()}]]`;
        }
      );
    }

    if (node.content) {
      for (const child of node.content) {
        processNode(child);
      }
    }
  }

  processNode(doc);
}

/**
 * Find a heading ID by text in a ProseMirror document
 * Searches case-insensitively
 *
 * @param doc The ProseMirror JSON document to search
 * @param headingText The heading text to find
 * @returns The heading ID if found, null otherwise
 */
function findHeadingIdByText(doc: ProseMirrorNode, headingText: string): string | null {
  const normalizedText = headingText.toLowerCase().trim();

  function search(node: ProseMirrorNode): string | null {
    if (node.type === 'heading') {
      // Extract text from heading content
      const text = extractTextFromNode(node).toLowerCase().trim();
      if (text === normalizedText) {
        // Found matching heading - return its ID
        return (node.attrs as { id?: string })?.id ?? null;
      }
    }

    if (node.content) {
      for (const child of node.content) {
        const result = search(child);
        if (result) return result;
      }
    }

    return null;
  }

  return search(doc);
}

/**
 * Extract all text content from a ProseMirror node
 */
function extractTextFromNode(node: ProseMirrorNode): string {
  if (node.type === 'text') {
    return node.text ?? '';
  }

  if (node.content) {
    return node.content.map(extractTextFromNode).join('');
  }

  return '';
}

/**
 * Lift inline importImage nodes to block level (as separate paragraphs with notecoveImage)
 * This handles the case where images appear inline in paragraphs
 *
 * Call this AFTER resolveImportImages, as it expects notecoveImage nodes
 */
export function liftImagesToBlockLevel(doc: ProseMirrorNode): void {
  if (!doc.content) return;

  const newContent: ProseMirrorNode[] = [];

  for (const block of doc.content) {
    if (block.type === 'paragraph' && block.content) {
      // Check if this paragraph contains any notecoveImage nodes
      const hasImages = block.content.some((n) => n.type === 'notecoveImage');

      if (hasImages) {
        // Split paragraph: text before, image, text after
        let currentParagraphContent: ProseMirrorNode[] = [];

        for (const node of block.content) {
          if (node.type === 'notecoveImage') {
            // Flush any accumulated text as a paragraph
            if (currentParagraphContent.length > 0) {
              newContent.push({
                type: 'paragraph',
                content: currentParagraphContent,
              });
              currentParagraphContent = [];
            }
            // Add the image as its own block
            newContent.push(node);
          } else {
            currentParagraphContent.push(node);
          }
        }

        // Flush remaining text
        if (currentParagraphContent.length > 0) {
          newContent.push({
            type: 'paragraph',
            content: currentParagraphContent,
          });
        }
      } else {
        newContent.push(block);
      }
    } else {
      newContent.push(block);
    }
  }

  doc.content = newContent;
}
