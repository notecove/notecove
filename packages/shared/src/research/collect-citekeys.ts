/**
 * collectCitekeys
 *
 * Scans a ProseMirror JSON document for @citekey patterns and returns the
 * unique citekeys found, preserving order of first occurrence.
 *
 * Pattern matches: @[a-zA-Z][a-zA-Z0-9_:-]*
 * Same regex as CitekeyDecoration.ts so behaviour is consistent.
 */

import type { JSONContent } from '@tiptap/core';

const CITEKEY_REGEX = /@([a-zA-Z][a-zA-Z0-9_:-]*)/g;

function collectFromNode(node: JSONContent, seen: Set<string>, ordered: string[]): void {
  // Collect from inline text content
  if (node.type === 'text' && typeof node.text === 'string') {
    const re = new RegExp(CITEKEY_REGEX.source, CITEKEY_REGEX.flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(node.text)) !== null) {
      const key = m[1];
      if (!seen.has(key)) {
        seen.add(key);
        ordered.push(key);
      }
    }
    return;
  }

  // Recurse into child nodes
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      collectFromNode(child, seen, ordered);
    }
  }
}

/**
 * Return unique citekeys from a ProseMirror document in order of first appearance.
 */
export function collectCitekeys(doc: JSONContent): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  collectFromNode(doc, seen, ordered);
  return ordered;
}
