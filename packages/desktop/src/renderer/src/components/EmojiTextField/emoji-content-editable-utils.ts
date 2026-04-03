/**
 * Utilities for contenteditable-based emoji input.
 *
 * These are pure (or near-pure) functions that can be unit-tested without React.
 */

import type { Emoji } from '@notecove/shared';

/** Shortcode pattern: `:word:` at end of string (for completed-shortcode detection) */
export const COMPLETED_SHORTCODE_RE = /:([^\s:]+):$/;

/** Trigger pattern: `:word` at end of string (open trigger, at least 1 char) */
export const EMOJI_TRIGGER_RE = /:([^\s:]*)$/;

/**
 * Create an atomic emoji span for a custom emoji (imageUrl-based).
 * The span is contenteditable="false" so it acts as a single character.
 */
export function createCustomEmojiSpan(emoji: Emoji, shortcode: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.contentEditable = 'false';
  span.dataset['shortcode'] = shortcode;
  span.dataset['emojiSpan'] = '1';
  span.style.display = 'inline-block';
  span.style.userSelect = 'none';
  span.style.verticalAlign = 'middle';

  const img = document.createElement('img');
  img.src = emoji.imageUrl!;
  img.alt = `:${shortcode}:`;
  img.setAttribute('aria-label', emoji.name ?? shortcode);
  img.style.height = '1.2em';
  img.style.width = '1.2em';
  img.style.objectFit = 'contain';
  img.style.verticalAlign = 'middle';
  img.style.margin = '0 0.05em';

  span.appendChild(img);
  return span;
}

/**
 * Serialize a contenteditable container's content to a plain-text value.
 *
 * - Text nodes → their text content
 * - Custom emoji spans (data-shortcode) → `:shortcode:`
 * - Other elements → their textContent (fallback)
 */
export function serializeContent(container: HTMLElement): string {
  let result = '';
  for (let i = 0; i < container.childNodes.length; i++) {
    const node = container.childNodes[i]!;
    if (node.nodeType === Node.TEXT_NODE) {
      result += (node as Text).textContent ?? '';
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const tag = el.tagName;
      if (el.dataset['shortcode']) {
        result += `:${el.dataset['shortcode']}:`;
      } else if (tag === 'BR') {
        result += '\n';
      } else if (tag === 'DIV' || tag === 'P') {
        // Block elements represent line breaks in contenteditable.
        // Add a newline before each block (except the first child).
        if (i > 0) {
          result += '\n';
        }
        // A <div> containing only a <br> is Chromium's empty line placeholder —
        // the <br> doesn't represent an additional newline.
        const firstChild = el.childNodes[0];
        const isEmptyLine =
          el.childNodes.length === 1 &&
          firstChild !== undefined &&
          firstChild.nodeType === Node.ELEMENT_NODE &&
          (firstChild as HTMLElement).tagName === 'BR';
        if (!isEmptyLine) {
          result += serializeContent(el);
        }
      } else {
        result += serializeContent(el);
      }
    }
  }
  return result;
}

/**
 * Append a text string to a container, converting `\n` characters to `<br>` elements.
 */
function appendTextWithNewlines(container: HTMLElement, text: string): void {
  const parts = text.split('\n');
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) {
      container.appendChild(document.createElement('br'));
    }
    if (parts[i]!.length > 0) {
      container.appendChild(document.createTextNode(parts[i]!));
    }
  }
}

/**
 * Render a serialized value into a contenteditable container.
 *
 * Parses `:shortcode:` patterns:
 * - Custom emoji (imageUrl) → atomic emoji span
 * - Unicode emoji (unicode) → text node with the unicode character (or just pass through
 *   since unicode emojis are stored as actual chars, not shortcodes, in modern data)
 *
 * Newline characters (`\n`) are rendered as `<br>` elements.
 *
 * Plain text (including stored unicode emoji chars like 🚀) passes through as text nodes.
 */
export function renderValueToDom(
  container: HTMLElement,
  value: string,
  getEmoji: (shortcode: string) => Emoji | undefined
): void {
  container.innerHTML = '';

  const SHORTCODE_RE = /:([^\s:]+):/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = SHORTCODE_RE.exec(value)) !== null) {
    const shortcode = match[1];
    if (!shortcode) continue;
    const emoji = getEmoji(shortcode);

    if (!emoji) {
      // Unknown shortcode — leave as text (don't split here, will be added in trailing text)
      continue;
    }

    // Add text before this match
    if (match.index > lastIndex) {
      appendTextWithNewlines(container, value.slice(lastIndex, match.index));
    }

    if (emoji.imageUrl) {
      // Custom emoji → img span
      container.appendChild(createCustomEmojiSpan(emoji, shortcode));
    } else if (emoji.unicode) {
      // Unicode emoji shortcode (old stored format) → render as unicode char
      container.appendChild(document.createTextNode(emoji.unicode));
    }

    lastIndex = match.index + match[0].length;
  }

  // Remaining text (including any unknown `:shortcode:` patterns left in-place)
  if (lastIndex < value.length) {
    appendTextWithNewlines(container, value.slice(lastIndex));
  }

  // Ensure container has at least an empty text node so cursor can be placed
  if (container.childNodes.length === 0) {
    container.appendChild(document.createTextNode(''));
  }
}

/**
 * Get the text content before the cursor within the cursor's current text node.
 *
 * Returns null if the cursor is not in a text node (e.g. between block elements).
 */
interface CursorContext {
  /** Text in the current text node, up to cursor */
  textBeforeCursor: string;
  /** The text node where the cursor is */
  textNode: Text;
  /** Offset of cursor within that text node */
  offsetInNode: number;
}

export function getCursorContext(): CursorContext | null {
  const selection = window.getSelection();
  if (!selection || !selection.rangeCount) return null;

  const range = selection.getRangeAt(0);
  const { startContainer, startOffset } = range;

  if (startContainer.nodeType !== Node.TEXT_NODE) return null;

  const textNode = startContainer as Text;
  return {
    textBeforeCursor: textNode.textContent.slice(0, startOffset),
    textNode,
    offsetInNode: startOffset,
  };
}

/**
 * Replace a range within a text node with new DOM content.
 * Leaves the cursor after the inserted content.
 *
 * @param textNode  The text node containing the text to replace
 * @param start     Start offset in the text node
 * @param end       End offset in the text node
 * @param content   String or element(s) to insert
 */
export function replaceTextRangeWithContent(
  textNode: Text,
  start: number,
  end: number,
  content: string | Node,
  appendTrailingSpace = true
): void {
  const parent = textNode.parentNode;
  if (!parent) return;

  // Split text node at the range boundaries
  const beforeText = textNode.textContent.slice(0, start);
  const afterText = textNode.textContent.slice(end);

  // Replace the original text node
  const fragment = document.createDocumentFragment();

  if (beforeText) {
    fragment.appendChild(document.createTextNode(beforeText));
  }

  let lastInserted: Node;
  if (typeof content === 'string') {
    const node = document.createTextNode(content);
    fragment.appendChild(node);
    lastInserted = node;
  } else {
    fragment.appendChild(content);
    lastInserted = content;
    if (appendTrailingSpace) {
      const spaceNode = document.createTextNode(' ');
      fragment.appendChild(spaceNode);
      lastInserted = spaceNode;
    }
  }

  if (afterText) {
    fragment.appendChild(document.createTextNode(afterText));
  }

  parent.replaceChild(fragment, textNode);

  // Move cursor after the inserted content
  const selection = window.getSelection();
  if (selection) {
    const range = document.createRange();
    if (lastInserted.nodeType === Node.TEXT_NODE) {
      range.setStart(lastInserted, (lastInserted as Text).length);
    } else {
      range.setStartAfter(lastInserted);
    }
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }
}
