/**
 * Comment Position Utilities
 *
 * Resolves comment anchor positions (Uint8Array) to line/col coordinates in
 * the plain-text representation of a Yjs document, and renders comment threads
 * as a human/agent-readable markdown block.
 *
 * Anchor formats supported:
 * - Legacy: 4-byte Uint32 (ProseMirror integer position, not resolvable to line/col)
 * - Current: magic byte 0xCA prefix + Y.js RelativePosition payload
 */

import * as Y from 'yjs';
import type { CommentReplyCache } from '@notecove/shared';
import { BLOCK_NODE_NAMES, ATTACHMENT_PLACEHOLDERS } from '@notecove/shared';

/** Magic byte that distinguishes RelativePosition anchors from legacy 4-byte anchors. */
const RELATIVE_POSITION_MAGIC = 0xca;

/** A comment thread with resolved position information. */
export interface ResolvedThread {
  id: string;
  authorName: string;
  content: string;
  originalText: string;
  resolved: boolean;
  /** 1-indexed line number in the rendered plain text, or null if unresolvable. */
  line: number | null;
  /** 1-indexed start column (char position within line), or null. */
  col: number | null;
  /** 1-indexed end column, or null. */
  endCol: number | null;
  replies: CommentReplyCache[];
}

/**
 * Resolve a comment anchor Uint8Array to a character offset in the plain-text
 * representation of the document (as produced by extractTextFromFragment).
 *
 * Returns null for:
 * - Empty anchors
 * - Legacy 4-byte anchors (ProseMirror integer positions, not resolvable)
 * - Anchors whose relative position cannot be resolved in the document
 */
export function resolveAnchorToCharOffset(
  anchor: Uint8Array,
  fragment: Y.XmlFragment,
  ydoc: Y.Doc
): number | null {
  if (!anchor || anchor.length === 0) return null;

  // Check for RelativePosition anchor (magic byte prefix)
  if (anchor.length > 4 && anchor[0] === RELATIVE_POSITION_MAGIC) {
    try {
      const relPosBytes = anchor.slice(1);
      const relPos = Y.decodeRelativePosition(relPosBytes);
      const absPos = Y.createAbsolutePositionFromRelativePosition(relPos, ydoc);
      if (!absPos) return null;
      return resolveYjsPositionToCharOffset(fragment, absPos.type, absPos.index);
    } catch {
      return null;
    }
  }

  // Legacy 4-byte anchor stores a ProseMirror position integer.
  // ProseMirror positions count through node boundaries and can't be mapped
  // reliably to a plain-text char offset without the full ProseMirror state.
  return null;
}

/**
 * Walk the XmlFragment and compute the global character offset of a position
 * at `targetIndex` within `targetType`.
 *
 * Uses the same counting as extractTextFromFragment:
 * - Top-level block elements joined by '\n'
 * - Within elements, text is concatenated without extra separators
 */
function resolveYjsPositionToCharOffset(
  fragment: Y.XmlFragment,
  targetType: Y.AbstractType<unknown>,
  targetIndex: number
): number | null {
  let globalOffset = 0;
  let found = false;

  function getTextLength(xmlText: Y.XmlText): number {
    const delta = xmlText.toDelta() as Array<{ insert?: string | object }>;
    return delta.reduce(
      (sum, op) => sum + (typeof op.insert === 'string' ? op.insert.length : 0),
      0
    );
  }

  function walkElement(el: Y.XmlElement): void {
    if (found) return;

    // Attachment atoms: add placeholder length and return (no XmlText to anchor in)
    const placeholder = ATTACHMENT_PLACEHOLDERS[el.nodeName];
    if (placeholder) {
      globalOffset += placeholder.length;
      return;
    }

    // Mirror extractTextFromElement's block-boundary logic:
    // '\n' is inserted between segments (block elements or inline chunks).
    let hadContent = false;
    let prevWasBlock = false;

    el.forEach((child) => {
      if (found) return;
      if (child instanceof Y.XmlText) {
        if (prevWasBlock) {
          globalOffset += 1; // '\n' separator before inline segment after block
          prevWasBlock = false;
        }
        hadContent = true;
        if ((child as unknown as Y.AbstractType<unknown>) === targetType) {
          globalOffset += targetIndex;
          found = true;
          return;
        }
        globalOffset += getTextLength(child);
      } else if (child instanceof Y.XmlElement) {
        if (BLOCK_NODE_NAMES.has(child.nodeName)) {
          if (hadContent) globalOffset += 1; // '\n' separator before block segment
          hadContent = true;
          prevWasBlock = true;
          walkElement(child);
        } else {
          if (prevWasBlock) {
            globalOffset += 1; // '\n' separator before inline segment after block
            prevWasBlock = false;
          }
          hadContent = true;
          walkElement(child);
        }
      }
    });
  }

  let isFirst = true;
  fragment.forEach((node) => {
    if (found) return;
    if (!isFirst) globalOffset += 1; // '\n' separator between top-level elements
    isFirst = false;

    if (node instanceof Y.XmlText) {
      if ((node as unknown as Y.AbstractType<unknown>) === targetType) {
        globalOffset += targetIndex;
        found = true;
        return;
      }
      globalOffset += getTextLength(node);
    } else if (node instanceof Y.XmlElement) {
      walkElement(node);
    }
  });

  return found ? globalOffset : null;
}

/**
 * Convert a character offset in plain text to a 1-indexed {line, col}.
 *
 * @param text - The full plain text of the document
 * @param offset - Character offset (0-indexed)
 */
export function charOffsetToLineInfo(text: string, offset: number): { line: number; col: number } {
  const before = text.slice(0, offset);
  const lines = before.split('\n');
  return {
    line: lines.length,
    col: (lines[lines.length - 1] ?? '').length + 1,
  };
}

/**
 * Convert a 1-indexed {line, col} to a 0-indexed character offset.
 * This is the inverse of charOffsetToLineInfo.
 *
 * @param text - The full plain text of the document
 * @param line - 1-indexed line number
 * @param col - 1-indexed column number
 */
export function lineColToCharOffset(text: string, line: number, col: number): number {
  const lines = text.split('\n');
  let offset = 0;
  for (let i = 0; i < line - 1; i++) {
    offset += (lines[i] ?? '').length + 1; // +1 for the '\n'
  }
  offset += col - 1;
  return offset;
}

/**
 * Convert a 0-indexed character offset in the plain-text representation to a
 * RelativePosition anchor Uint8Array (with 0xCA magic prefix).
 *
 * Uses the same character-counting convention as resolveAnchorToCharOffset:
 * top-level block elements are joined by '\n'.
 *
 * Returns an empty Uint8Array if the offset cannot be resolved (out of range
 * or the document has no text content).
 */
export function charOffsetToRelativeAnchor(
  charOffset: number,
  fragment: Y.XmlFragment,
  ydoc: Y.Doc
): Uint8Array {
  // Suppress unused-variable warning — ydoc kept for API symmetry with resolveAnchorToCharOffset
  void ydoc;

  let remaining = charOffset;
  let result: Uint8Array | null = null;

  function getTextLength(xmlText: Y.XmlText): number {
    const delta = xmlText.toDelta() as Array<{ insert?: string | object }>;
    return delta.reduce(
      (sum, op) => sum + (typeof op.insert === 'string' ? op.insert.length : 0),
      0
    );
  }

  function encodeAnchor(relPos: Y.RelativePosition): Uint8Array {
    const encoded = Y.encodeRelativePosition(relPos);
    const anchor = new Uint8Array(1 + encoded.length);
    anchor[0] = RELATIVE_POSITION_MAGIC;
    anchor.set(encoded, 1);
    return anchor;
  }

  function walkElement(el: Y.XmlElement): boolean {
    // Attachment atoms: consume placeholder length (can't anchor inside)
    const placeholder = ATTACHMENT_PLACEHOLDERS[el.nodeName];
    if (placeholder) {
      remaining -= placeholder.length;
      return false;
    }

    // Mirror extractTextFromElement's block-boundary logic:
    // '\n' is inserted between segments (block elements or inline chunks).
    let hadContent = false;
    let prevWasBlock = false;
    let found = false;

    el.forEach((child) => {
      if (found) return;
      if (child instanceof Y.XmlText) {
        if (prevWasBlock) {
          if (remaining > 0) remaining -= 1; // '\n' separator before inline after block
          prevWasBlock = false;
        }
        hadContent = true;
        const len = getTextLength(child);
        if (remaining <= len) {
          result = encodeAnchor(Y.createRelativePositionFromTypeIndex(child, remaining));
          found = true;
        } else {
          remaining -= len;
        }
      } else if (child instanceof Y.XmlElement) {
        if (BLOCK_NODE_NAMES.has(child.nodeName)) {
          if (hadContent) {
            if (remaining > 0) remaining -= 1; // '\n' separator before block segment
          }
          hadContent = true;
          prevWasBlock = true;
          found = walkElement(child);
        } else {
          if (prevWasBlock) {
            if (remaining > 0) remaining -= 1; // '\n' separator before inline after block
            prevWasBlock = false;
          }
          hadContent = true;
          found = walkElement(child);
        }
      }
    });

    return found;
  }

  let isFirst = true;
  fragment.forEach((node) => {
    if (result !== null) return;

    if (!isFirst) {
      // Each top-level element boundary contributes one '\n' in the plain text.
      // If remaining > 0, consume it; if remaining === 0 we are at the boundary
      // and fall through so the anchor lands at the start of this element.
      if (remaining > 0) {
        remaining -= 1;
      }
    }
    isFirst = false;

    if (node instanceof Y.XmlText) {
      const len = getTextLength(node);
      if (remaining <= len) {
        result = encodeAnchor(Y.createRelativePositionFromTypeIndex(node, remaining));
      } else {
        remaining -= len;
      }
    } else if (node instanceof Y.XmlElement) {
      walkElement(node);
    }
  });

  return result ?? new Uint8Array(0);
}

/** Indent every line after the first so multi-line markdown stays inside its list bullet. */
function indentContinuation(text: string, spaces: number): string {
  return text.split('\n').join('\n' + ' '.repeat(spaces));
}

/**
 * Render an array of resolved comment threads as a markdown comment block.
 *
 * Returns an empty string if there are no threads.
 * Appended to note content to form the markdown-with-comments output.
 */
export function buildCommentBlock(threads: ResolvedThread[]): string {
  if (threads.length === 0) return '';

  const lines: string[] = ['---', '## Comments', ''];

  for (const thread of threads) {
    // Thread header: full ID + optional [Resolved] + position/anchor
    let header = `**Thread ${thread.id}**`;

    if (thread.resolved) {
      header += ' [Resolved]';
    }

    if (thread.line !== null) {
      header += ` (line ${thread.line}`;
      if (thread.col !== null && thread.endCol !== null) {
        header += `, chars ${thread.col}–${thread.endCol}`;
      }
      if (thread.originalText) {
        header += `: "${thread.originalText}"`;
      }
      header += ')';
    } else if (thread.originalText) {
      header += ` (on: "${thread.originalText}")`;
    }

    lines.push(header);
    lines.push(`- ${thread.authorName}: ${indentContinuation(thread.content, 2)}`);

    for (const reply of thread.replies) {
      lines.push(`  - ${reply.authorName}: ${indentContinuation(reply.content, 4)}`);
    }

    lines.push('');
  }

  return lines.join('\n');
}
