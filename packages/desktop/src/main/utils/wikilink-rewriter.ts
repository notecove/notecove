/**
 * Wikilink Rewriter
 *
 * Utilities for rewriting note IDs in wikilinks after a cross-SD move.
 * Handles plain-text contentText (string replacement) and CRDT Y.XmlText
 * nodes (surgical character-level replacement).
 *
 * Supported link formats:
 *   [[noteId|title]]          — standard wikilink
 *   [[noteId#headingId|title]] — heading link
 *   [[N:noteId|title]]        — N: prefix alias
 *   [[n:noteId|title]]        — n: prefix alias (lowercase)
 *
 * Task links ([[T:id|...]] / [[t:id|...]]) are intentionally NOT rewritten.
 */

import * as Y from 'yjs';

/**
 * Replace all wikilink occurrences of fromId with toId in a plain-text string.
 *
 * Rewrites:
 *   [[fromId|...]]   → [[toId|...]]
 *   [[fromId#...|...]] → [[toId#...|...]]
 *   [[N:fromId|...]] → [[N:toId|...]]
 *   [[n:fromId|...]] → [[n:toId|...]]
 *
 * Does NOT rewrite task links [[T:fromId|...]] or [[t:fromId|...]].
 */
export function replaceWikilinkId(text: string, fromId: string, toId: string): string {
  if (!text.includes(fromId)) return text;
  const escaped = fromId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Capture the optional [Nn]: prefix and the trailing separator (| or #)
  // so that T:/t: prefixed task links are NOT matched.
  const pattern = new RegExp(`(\\[\\[(?:[Nn]:)?)${escaped}(\\||#)`, 'g');
  return text.replace(pattern, `$1${toId}$2`);
}

/**
 * Rewrite all wikilinks referencing fromId to use toId in a Y.XmlFragment.
 *
 * Traverses all Y.XmlText nodes in the fragment and performs surgical
 * delete+insert at matched positions. The caller is responsible for wrapping
 * this call in a Y.transact() if atomic semantics are required.
 *
 * Assumes fromId.length === toId.length (both base32 IDs are 26 chars),
 * so replacements are length-neutral and position ordering does not matter.
 * Replacements are still applied end-to-start as a general correctness measure.
 */
export function rewriteWikilinksInFragment(
  fragment: Y.XmlFragment,
  fromId: string,
  toId: string
): void {
  function traverse(element: Y.XmlElement | Y.XmlFragment): void {
    for (let i = 0; i < element.length; i++) {
      const child = element.get(i);
      if (child instanceof Y.XmlText) {
        rewriteTextNode(child, fromId, toId);
      } else if (child instanceof Y.XmlElement) {
        traverse(child);
      }
    }
  }

  traverse(fragment);
}

/**
 * Rewrite a single Y.XmlText node in place.
 * Finds all positions where fromId appears in a wikilink context and
 * replaces the ID characters via delete+insert.
 */
/**
 * Rewrite all task links ([[T:fromId|...]] / [[t:fromId|...]]) in a Y.XmlFragment.
 *
 * This is the task-link counterpart of rewriteWikilinksInFragment (which
 * handles note links but intentionally skips task links).
 */
export function rewriteTaskLinksInFragment(
  fragment: Y.XmlFragment,
  fromId: string,
  toId: string
): void {
  function traverse(element: Y.XmlElement | Y.XmlFragment): void {
    for (let i = 0; i < element.length; i++) {
      const child = element.get(i);
      if (child instanceof Y.XmlText) {
        rewriteTaskLinkTextNode(child, fromId, toId);
      } else if (child instanceof Y.XmlElement) {
        traverse(child);
      }
    }
  }

  traverse(fragment);
}

/**
 * Rewrite task links in a single Y.XmlText node.
 * Matches [[T:fromId|...]] and [[t:fromId|...]] patterns.
 */
function rewriteTaskLinkTextNode(textNode: Y.XmlText, fromId: string, toId: string): void {
  const text = textNode.toString();
  if (!text.includes(fromId)) return;

  const escaped = fromId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Match [[T:fromId| or [[t:fromId| or [[T:fromId# or [[t:fromId#
  const pattern = new RegExp(`\\[\\[[Tt]:${escaped}(?:\\||#)`, 'g');

  const idPositions: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    // idStart = position right after [[T: prefix = match.index + 4
    const idStart = match.index + 4; // [[T: is 4 chars
    idPositions.push(idStart);
  }

  for (let i = idPositions.length - 1; i >= 0; i--) {
    const idStart = idPositions[i]!;
    textNode.delete(idStart, fromId.length);
    textNode.insert(idStart, toId);
  }
}

/**
 * Rewrite a single Y.XmlText node in place (note links only).
 * Finds all positions where fromId appears in a wikilink context and
 * replaces the ID characters via delete+insert.
 */
function rewriteTextNode(textNode: Y.XmlText, fromId: string, toId: string): void {
  const text = textNode.toString();
  if (!text.includes(fromId)) return;

  const escaped = fromId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Match [[fromId| or [[fromId# or [[N:fromId| or [[n:fromId|
  const pattern = new RegExp(`\\[\\[(?:[Nn]:)?${escaped}(?:\\||#)`, 'g');

  // Collect start positions of the ID within each match, end-to-start
  const idPositions: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    // idStart = position right after the prefix ([[  or  [[N:  or  [[n:)
    // = match.index + match[0].length - fromId.length - 1  (subtract trailing | or #)
    const idStart = match.index + match[0].length - fromId.length - 1;
    idPositions.push(idStart);
  }

  for (let i = idPositions.length - 1; i >= 0; i--) {
    const idStart = idPositions[i]!;
    textNode.delete(idStart, fromId.length);
    textNode.insert(idStart, toId);
  }
}
