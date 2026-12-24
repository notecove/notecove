/**
 * iOS Hashtag Extension
 *
 * Styles #hashtag patterns in the editor with a distinctive appearance.
 * Uses ProseMirror decorations to style without modifying document structure.
 */

import { Extension } from '@tiptap/core';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// Hashtag pattern: # followed by a letter, then letters/numbers/underscores/hyphens
const HASHTAG_PATTERN = /#[a-zA-Z][a-zA-Z0-9_-]*/g;
const MAX_TAG_LENGTH = 50;

// Heading ID pattern (h_XXXXXXXX format) to exclude from hashtags
const HEADING_ID_PATTERN = /^h_[A-Za-z0-9_-]{8}$/;

/**
 * Check if a tag looks like a heading ID
 */
function isValidHeadingId(tag: string): boolean {
  return HEADING_ID_PATTERN.test(tag);
}

/**
 * Check if a position in the text falls inside wikilink brackets [[...]].
 * Used to prevent decorating heading references (e.g., #heading in [[noteId#heading|Title]])
 * as hashtags.
 */
function isInsideWikilink(text: string, index: number): boolean {
  const before = text.substring(0, index);
  const lastOpen = before.lastIndexOf('[[');
  if (lastOpen === -1) return false;
  const lastClose = before.lastIndexOf(']]');
  return lastOpen > lastClose;
}

/**
 * Find all hashtags in the document and create decorations
 */
export function findHashtags(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  const regex = new RegExp(HASHTAG_PATTERN.source, HASHTAG_PATTERN.flags);

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) {
      return;
    }

    // Skip text nodes inside links (URL fragments should not be hashtags)
    const hasLinkMark = node.marks.some((mark) => mark.type.name === 'link');
    if (hasLinkMark) {
      return;
    }

    const text = node.text;
    let match;

    while ((match = regex.exec(text)) !== null) {
      const from = pos + match.index;
      const to = from + match[0].length;

      // Get the tag without the # prefix
      const tagWithoutHash = match[0].slice(1);

      // Skip if this looks like a heading ID
      if (isValidHeadingId(tagWithoutHash)) {
        continue;
      }

      // Skip hashtags inside wikilink brackets [[...]]
      if (isInsideWikilink(text, match.index)) {
        continue;
      }

      let tag = tagWithoutHash.toLowerCase();
      if (tag.length > MAX_TAG_LENGTH) {
        tag = tag.slice(0, MAX_TAG_LENGTH);
      }

      decorations.push(
        Decoration.inline(from, to, {
          class: 'hashtag',
          'data-tag': tag,
        })
      );
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * iOS Hashtag Extension
 */
export const iOSHashtag = Extension.create({
  name: 'iOSHashtag',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('iOSHashtag'),
        state: {
          init(_, { doc }) {
            return findHashtags(doc);
          },
          apply(transaction, oldState) {
            if (transaction.docChanged) {
              return findHashtags(transaction.doc);
            }
            return oldState.map(transaction.mapping, transaction.doc);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});
