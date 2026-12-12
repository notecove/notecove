/**
 * ProseMirror JSON to Y.XmlFragment Conversion
 *
 * This module converts ProseMirror JSON (the output of TipTap's generateJSON)
 * directly to Y.XmlFragment without needing a DOM or full ProseMirror runtime.
 *
 * This is essential for importing markdown content in the main process where
 * we don't have access to browser APIs.
 *
 * The conversion mirrors the structure used by y-prosemirror's ySyncPlugin,
 * ensuring compatibility with the TipTap editor.
 */

import * as Y from 'yjs';
import { ensureHeadingId } from '../utils/heading-extractor.js';

/**
 * ProseMirror text mark (formatting)
 */
export interface ProseMirrorMark {
  type: string;
  attrs?: Record<string, unknown>;
}

/**
 * ProseMirror node (element or text)
 */
export interface ProseMirrorNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: ProseMirrorNode[];
  text?: string;
  marks?: ProseMirrorMark[];
}

/**
 * Convert ProseMirror JSON to Y.XmlFragment
 *
 * This follows the y-prosemirror approach for creating Y.js types:
 * 1. Create Y.js types (XmlElement or XmlText)
 * 2. Fully populate them with content/children
 * 3. Insert the completed types into the parent fragment
 *
 * This matches y-prosemirror's createTypeFromTextNodes and createTypeFromElementNode
 * pattern, ensuring proper parent references in the CRDT structures.
 *
 * @param json The ProseMirror JSON document (type: 'doc')
 * @param fragment The Y.XmlFragment to populate (existing content is cleared)
 */
export function prosemirrorJsonToYXmlFragment(
  json: ProseMirrorNode,
  fragment: Y.XmlFragment
): void {
  const doc = fragment.doc;
  if (!doc) {
    throw new Error('Y.XmlFragment must be part of a Y.Doc');
  }

  doc.transact(() => {
    // Clear existing content
    while (fragment.length > 0) {
      fragment.delete(0, 1);
    }

    // Convert and insert content nodes using the parent-first approach
    if (json.content) {
      insertNodesIntoParent(fragment, json.content);
    }
  }, 'user');
}

/**
 * Append ProseMirror JSON content to an existing Y.XmlFragment
 *
 * Like prosemirrorJsonToYXmlFragment, but does NOT clear the fragment first.
 * Nodes from the ProseMirror doc are appended after any existing content.
 *
 * @param json The ProseMirror JSON document (type: 'doc')
 * @param fragment The Y.XmlFragment to append to
 */
export function appendProsemirrorJsonToYXmlFragment(
  json: ProseMirrorNode,
  fragment: Y.XmlFragment
): void {
  const doc = fragment.doc;
  if (!doc) {
    throw new Error('Y.XmlFragment must be part of a Y.Doc');
  }

  doc.transact(() => {
    if (json.content) {
      insertNodesIntoParent(fragment, json.content);
    }
  }, 'user');
}

/**
 * Build detached Y.js nodes from ProseMirror nodes without inserting them.
 * The returned nodes are unattached and ready for insertion into a fragment/element.
 * Used by applySurgicalDiff to create replacement nodes.
 */
export function buildDetachedYjsNodes(nodes: ProseMirrorNode[]): Array<Y.XmlElement | Y.XmlText> {
  return createChildTypes(nodes);
}

/**
 * Insert nodes into a parent (fragment or element).
 *
 * This follows the y-prosemirror approach:
 * 1. Create Y.js types (XmlElement or XmlText)
 * 2. Fully populate them with content/children BEFORE insertion
 * 3. Insert the completed types into the parent
 *
 * This matches how y-prosemirror's createTypeFromTextNodes and createTypeFromElementNode
 * work - they create and populate types first, then insert them.
 */
function insertNodesIntoParent(
  parent: Y.XmlFragment | Y.XmlElement,
  nodes: ProseMirrorNode[]
): void {
  // Collect consecutive text nodes to merge into a single Y.XmlText
  let textBuffer: ProseMirrorNode[] = [];
  const typesToInsert: (Y.XmlElement | Y.XmlText)[] = [];

  const flushTextBuffer = () => {
    if (textBuffer.length > 0) {
      // Create Y.XmlText and populate it BEFORE insertion (y-prosemirror approach)
      const xmlText = createPopulatedXmlText(textBuffer);
      typesToInsert.push(xmlText);
      textBuffer = [];
    }
  };

  for (const node of nodes) {
    if (node.type === 'text') {
      textBuffer.push(node);
    } else {
      // Flush any pending text nodes first
      flushTextBuffer();

      // Create the element and populate it recursively BEFORE insertion
      const element = createPopulatedXmlElement(node);
      typesToInsert.push(element);
    }
  }

  // Flush remaining text nodes
  flushTextBuffer();

  // Insert all types at once (they're already fully populated)
  if (typesToInsert.length > 0) {
    parent.insert(parent.length, typesToInsert);
  }
}

/**
 * Create a fully populated Y.XmlElement from a ProseMirror node.
 * The element and all its children are created BEFORE being inserted into the document.
 * This matches y-prosemirror's createTypeFromElementNode approach.
 */
function createPopulatedXmlElement(node: ProseMirrorNode): Y.XmlElement {
  // Headings must always carry a stable id so in-note anchor links
  // ([[noteId#h_...]]) work as soon as the note is created, including
  // for notes created headlessly (CLI) that never pass through an editor.
  if (node.type === 'heading') {
    ensureHeadingId(node);
  }

  const element = new Y.XmlElement(node.type);

  // Set attributes
  if (node.attrs) {
    for (const [key, value] of Object.entries(node.attrs)) {
      if (value !== undefined && value !== null) {
        element.setAttribute(key, value as string);
      }
    }
  }

  // Recursively create and insert children
  if (node.content && node.content.length > 0) {
    const children = createChildTypes(node.content);
    if (children.length > 0) {
      element.insert(0, children);
    }
  }

  return element;
}

/**
 * Create child types from an array of ProseMirror nodes.
 * Consecutive text nodes are merged into a single Y.XmlText.
 */
function createChildTypes(nodes: ProseMirrorNode[]): (Y.XmlElement | Y.XmlText)[] {
  const types: (Y.XmlElement | Y.XmlText)[] = [];
  let textBuffer: ProseMirrorNode[] = [];

  const flushTextBuffer = () => {
    if (textBuffer.length > 0) {
      types.push(createPopulatedXmlText(textBuffer));
      textBuffer = [];
    }
  };

  for (const node of nodes) {
    if (node.type === 'text') {
      textBuffer.push(node);
    } else {
      flushTextBuffer();
      types.push(createPopulatedXmlElement(node));
    }
  }

  flushTextBuffer();
  return types;
}

/**
 * Create a fully populated Y.XmlText from an array of ProseMirror text nodes.
 * This matches y-prosemirror's createTypeFromTextNodes approach.
 */
function createPopulatedXmlText(textNodes: ProseMirrorNode[]): Y.XmlText {
  const xmlText = new Y.XmlText();

  // Build delta and apply it (same as y-prosemirror)
  const delta: Array<{ insert: string; attributes?: Record<string, unknown> }> = [];

  for (const node of textNodes) {
    if (!node.text) continue;

    const nodeAttributes = marksToAttributes(node.marks || []);

    if (Object.keys(nodeAttributes).length > 0) {
      delta.push({ insert: node.text, attributes: nodeAttributes });
    } else {
      delta.push({ insert: node.text });
    }
  }

  if (delta.length > 0) {
    xmlText.applyDelta(delta);
  }

  return xmlText;
}

/**
 * Convert ProseMirror marks to Y.XmlText attributes
 *
 * y-prosemirror uses a specific format for marks:
 * - Simple marks (bold, italic): { markType: {} }
 * - Marks with attrs (link): { markType: { href: '...' } }
 */
function marksToAttributes(marks: ProseMirrorMark[]): Record<string, unknown> {
  const attributes: Record<string, unknown> = {};

  for (const mark of marks) {
    // If the mark has attributes, use them; otherwise use empty object
    attributes[mark.type] = mark.attrs && Object.keys(mark.attrs).length > 0 ? mark.attrs : {};
  }

  return attributes;
}
