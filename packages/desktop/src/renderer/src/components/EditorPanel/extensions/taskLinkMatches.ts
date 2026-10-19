/**
 * Find task links in a ProseMirror document, including ones whose titles contain
 * inline code (the code mark splits the link across several text nodes).
 */

import type { Node as PMNode } from '@tiptap/pm/model';
import { findTaskLinksInSegments } from '@notecove/shared';
import type { TaskLinkMatch, TextSegment } from '@notecove/shared';

export function findTaskLinkMatchesInDoc(doc: PMNode): TaskLinkMatch[] {
  const matches: TaskLinkMatch[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) {
      return;
    }
    let run: TextSegment[] = [];
    const flush = (): void => {
      matches.push(...findTaskLinksInSegments(run));
      run = [];
    };
    node.forEach((child, offset) => {
      if (child.isText && child.text) {
        run.push({
          text: child.text,
          pos: pos + 1 + offset,
          code: child.marks.some((m) => m.type.name === 'code'),
        });
      } else {
        // A non-text inline node (e.g. hard break) ends the run
        flush();
      }
    });
    flush();
    return false;
  });
  return matches;
}
