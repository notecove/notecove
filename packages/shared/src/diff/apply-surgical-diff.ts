/**
 * Surgical CRDT diff for Y.XmlFragment
 *
 * Applies a unified diff to a note's Yjs fragment by making targeted mutations
 * only to blocks that changed, leaving unchanged blocks (and their comment
 * anchors) intact.
 *
 * Comment anchors use Y.RelativePosition which references specific Y.XmlText
 * CRDT items. Full replacement (prosemirrorJsonToYXmlFragment) destroys all
 * CRDT identities. This function preserves identities for unchanged nodes.
 */

import * as Y from 'yjs';
import { diffArrays } from 'diff';
import { applyUnifiedDiff } from './apply-unified-diff.js';
import { markdownToProsemirror } from '../markdown/markdown-to-prosemirror.js';
import { buildDetachedYjsNodes, type ProseMirrorNode } from '../markdown/prosemirror-to-yjs.js';
import { prosemirrorToMarkdown } from '../utils/prosemirror-to-markdown.js';
import { xmlFragmentToJson } from '../utils/xml-fragment-to-json.js';

const LIST_NODE_TYPES = new Set(['bulletList', 'orderedList', 'taskList']);

/**
 * Render a single ProseMirror node to a markdown string for comparison.
 * Wrapping it in a doc gives the serializer its expected input shape.
 */
function nodeToKey(node: ProseMirrorNode): string {
  return prosemirrorToMarkdown({ type: 'doc', content: [node] });
}

/**
 * Render a list-item ProseMirror node to a markdown string by wrapping it in
 * its parent list type. This ensures the serializer produces valid output.
 */
function listItemToKey(node: ProseMirrorNode, listType: string): string {
  return prosemirrorToMarkdown({ type: 'doc', content: [{ type: listType, content: [node] }] });
}

/**
 * Apply a surgical diff to the children of a Y.XmlFragment or Y.XmlElement.
 *
 * Uses LCS (via diffArrays) to find unchanged nodes, keeps them in place,
 * and only deletes/inserts nodes that changed.
 *
 * When a single-node replace is detected for same-type list nodes, recurses
 * into the list's children for finer-grained surgical mutations.
 *
 * @param parent      The Yjs parent to mutate (must already be in a transaction)
 * @param oldNodes    ProseMirror nodes representing the current state of parent
 * @param newNodes    ProseMirror nodes representing the desired new state
 * @param parentType  Parent node type (used to generate list-item keys)
 */
function applyChildrenDiff(
  parent: Y.XmlFragment | Y.XmlElement,
  oldNodes: ProseMirrorNode[],
  newNodes: ProseMirrorNode[],
  parentType?: string
): void {
  const keyFn: (n: ProseMirrorNode) => string =
    parentType && LIST_NODE_TYPES.has(parentType) ? (n) => listItemToKey(n, parentType) : nodeToKey;

  const oldKeys = oldNodes.map(keyFn);
  const newKeys = newNodes.map(keyFn);
  const changes = diffArrays(oldKeys, newKeys);

  let oldIdx = 0;
  let newIdx = 0;
  let pos = 0; // current position in the live Yjs parent

  for (let ci = 0; ci < changes.length; ci++) {
    const change = changes[ci];
    const count = change.count ?? 1;

    if (!change.added && !change.removed) {
      // Unchanged: keep existing Yjs nodes as-is, advance all cursors
      oldIdx += count;
      newIdx += count;
      pos += count;
    } else if (change.removed) {
      const nextChange = changes[ci + 1];
      const nextCount = nextChange?.count ?? 1;

      if (nextChange?.added && count === 1 && nextCount === 1) {
        // Single-node replace: check if both sides are same-type list nodes
        const oldNode = oldNodes[oldIdx];
        const newNode = newNodes[newIdx];

        if (
          LIST_NODE_TYPES.has(oldNode.type) &&
          LIST_NODE_TYPES.has(newNode.type) &&
          oldNode.type === newNode.type
        ) {
          // Recurse into list children instead of replacing the whole list
          const yjsListNode = parent.get(pos) as Y.XmlElement;
          applyChildrenDiff(
            yjsListNode,
            oldNode.content ?? [],
            newNode.content ?? [],
            oldNode.type
          );
          oldIdx += 1;
          newIdx += 1;
          pos += 1;
          ci++; // skip the paired 'added' change
          continue;
        }
      }

      // Regular removal: delete nodes from Yjs parent
      parent.delete(pos, count);
      oldIdx += count;
      // do NOT advance pos — next inserted nodes go in the same position
    } else if (change.added) {
      // Insertion: build new Yjs nodes and insert them
      const toInsert = buildDetachedYjsNodes(newNodes.slice(newIdx, newIdx + count));
      if (toInsert.length > 0) {
        parent.insert(pos, toInsert);
      }
      newIdx += count;
      pos += toInsert.length;
    }
  }
}

/**
 * Apply a set of new ProseMirror nodes to a Y.XmlFragment surgically.
 *
 * Only mutates the Yjs nodes corresponding to changed content blocks. Unchanged
 * nodes (and their Y.XmlText children) retain their CRDT identities, so
 * Y.RelativePosition comment anchors on unchanged content continue to resolve.
 *
 * Use this when you already have the desired new content as ProseMirrorNode[].
 * Prefer this over applySurgicalDiff when replacing via --content/--content-file,
 * as it skips the unified diff round-trip.
 *
 * @param fragment The Y.XmlFragment to mutate (must be part of a Y.Doc)
 * @param newNodes The desired new top-level ProseMirror nodes
 */
export function applySurgicalContentUpdate(
  fragment: Y.XmlFragment,
  newNodes: ProseMirrorNode[]
): void {
  const doc = fragment.doc;
  if (!doc) {
    throw new Error('Y.XmlFragment must be part of a Y.Doc');
  }

  const currentJson = xmlFragmentToJson(fragment);
  const oldNodes = currentJson.content ?? [];

  doc.transact(() => {
    applyChildrenDiff(fragment, oldNodes, newNodes);
  }, 'user');
}

/**
 * Apply a unified diff to a Y.XmlFragment surgically.
 *
 * Only mutates the Yjs nodes corresponding to changed content blocks. Unchanged
 * nodes (and their Y.XmlText children) retain their CRDT identities, so
 * Y.RelativePosition comment anchors on unchanged content continue to resolve.
 *
 * Recurses into list nodes (bulletList, orderedList, taskList) to preserve
 * comment anchors on unchanged list items within a modified list.
 *
 * Throws DiffApplyError (re-exported from apply-unified-diff) if the diff does
 * not apply cleanly — callers should handle this as a 400 error.
 *
 * @param fragment The Y.XmlFragment to mutate (must be part of a Y.Doc)
 * @param diffText A unified diff string generated against the note's markdown
 */
export function applySurgicalDiff(fragment: Y.XmlFragment, diffText: string): void {
  const doc = fragment.doc;
  if (!doc) {
    throw new Error('Y.XmlFragment must be part of a Y.Doc');
  }

  // Compute current markdown from the live Yjs state
  const currentJson = xmlFragmentToJson(fragment);
  const currentMarkdown = prosemirrorToMarkdown(currentJson);

  // Apply the diff to get new markdown (throws DiffApplyError on failure)
  const newMarkdown = applyUnifiedDiff(currentMarkdown, diffText);

  const oldNodes = currentJson.content ?? [];
  const newNodes = markdownToProsemirror(newMarkdown).content ?? [];

  doc.transact(() => {
    applyChildrenDiff(fragment, oldNodes, newNodes);
  }, 'user');
}
